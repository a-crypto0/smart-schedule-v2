// src/services/holiday.service.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => ({
  getIdToken: vi.fn(async () => "holiday-token"),
}));

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { getIdToken: authMock.getIdToken } },
}));
vi.mock("@/lib/firestore", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  deleteDoc: vi.fn(),
  doc: vi.fn((_dbOrCollection, collectionName: string, id: string) => ({ collectionName, id })),
  documentId: vi.fn(() => "__name__"),
  getDoc: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn((ref) => ref),
  setDoc: vi.fn(),
  where: vi.fn(),
}));

vi.mock("./directory.service", () => ({
  requestDerivedDocRebuild: (options?: { holidayYears?: number[] }) => {
    rebuild.count += 1;
    rebuild.years.push(options?.holidayYears);
  },
}));

const rebuild = vi.hoisted(() => ({ count: 0, years: [] as Array<number[] | undefined> }));

import { onSnapshot } from "firebase/firestore";
import { fetchAndSaveHolidays, HolidayImportError, subscribeCalendarHolidays } from "./holiday.service";

describe("fetchAndSaveHolidays", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("does not send the holiday API key in query strings", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      void _init;
      if (String(input).startsWith("/api/holidays?")) {
        return {
          ok: true,
          json: async () => [{ date: "2026-01-01", name: "신정" }],
        };
      }
      return {
        ok: true,
        json: async () => ({ success: true }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const { count } = await fetchAndSaveHolidays(2026);

    // 12개월 응답 12건 + 자동 추가된 근로자의날(5/1) 1건
    expect(count).toBe(13);
    expect(authMock.getIdToken).toHaveBeenCalledOnce();
    const getCalls = fetchMock.mock.calls.filter(([input]) => String(input).startsWith("/api/holidays?"));
    const saveCalls = fetchMock.mock.calls.filter(([input]) => String(input) === "/api/holidays");
    expect(getCalls).toHaveLength(12);
    expect(saveCalls).toHaveLength(1);
    for (const [input, init] of getCalls) {
      expect(String(input)).toMatch(/^\/api\/holidays\?year=2026&month=\d+$/);
      expect(String(input)).not.toContain("apiKey=");
      expect(init).toMatchObject({
        headers: { Authorization: "Bearer holiday-token" },
      });
    }
    expect(saveCalls[0][1]).toMatchObject({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer holiday-token",
      },
    });
    expect(JSON.parse(String(saveCalls[0][1]?.body))).toEqual({
      items: [
        ...Array.from({ length: 12 }, () => ({ date: "2026-01-01", name: "신정" })),
        { date: "2026-05-01", name: "근로자의날", isAutoAdded: true },
      ],
    });
  });

  // ── 월별 실패 (A4-002) ── 예전에는 실패한 달을 건너뛰고 받은 것만 저장한 뒤 성공 건수를 돌려줬다.
  /** 달마다 응답을 정한다. `save`는 POST 응답(서버가 실제로 쓴 날짜). */
  function stubMonths(
    month: (m: number) => { ok: boolean; items?: Array<{ date: string; name: string }> } | Error,
    save: { changedDates?: string[]; createdDates?: string[]; keptManualDates?: string[] } = {},
  ) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const match = url.match(/month=(\d+)$/);
      if (!match) return { ok: true, json: async () => ({ success: true, ...save }) };
      const result = month(Number(match[1]));
      if (result instanceof Error) throw result;
      return { ok: result.ok, json: async () => (result.ok ? result.items ?? [] : { error: "API fetch failed" }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    const saveCalls = () => fetchMock.mock.calls.filter(([input]) => String(input) === "/api/holidays");
    return { fetchMock, saveCalls };
  }

  it("몇 달이 실패하면 실패한 달을 알리고 아무것도 저장하지 않는다", async () => {
    const { saveCalls } = stubMonths((m) => (m === 3 || m === 9
      ? { ok: false }
      : { ok: true, items: [{ date: `2026-${String(m).padStart(2, "0")}-01`, name: "공휴일" }] }));

    const error = await fetchAndSaveHolidays(2026).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HolidayImportError);
    expect((error as HolidayImportError).failedMonths).toEqual([3, 9]);
    expect((error as HolidayImportError).year).toBe(2026);
    expect(saveCalls()).toHaveLength(0);
  });

  it("API 키가 틀려 12개월이 모두 실패하면 '0건 성공'이 아니라 오류다", async () => {
    const { fetchMock, saveCalls } = stubMonths(() => ({ ok: false }));

    const error = await fetchAndSaveHolidays(2026).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HolidayImportError);
    expect((error as HolidayImportError).failedMonths).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    // 어느 달이 실패했는지 모두 알리려고 끝까지 묻는다.
    expect(fetchMock).toHaveBeenCalledTimes(12);
    expect(saveCalls()).toHaveLength(0);
  });

  it("한 달의 네트워크 오류도 그 달의 실패로 세고 나머지 달을 계속 묻는다", async () => {
    const { fetchMock, saveCalls } = stubMonths((m) => (m === 5 ? new TypeError("Failed to fetch") : { ok: true }));

    const error = await fetchAndSaveHolidays(2026).catch((e: unknown) => e);
    expect((error as HolidayImportError).failedMonths).toEqual([5]);
    expect(fetchMock).toHaveBeenCalledTimes(12);
    expect(saveCalls()).toHaveLength(0);
  });

  it("12개월이 모두 성공하면 저장하고 서버가 실제로 쓴 날짜를 돌려준다", async () => {
    const { saveCalls } = stubMonths(
      (m) => ({ ok: true, items: m === 10 ? [{ date: "2026-10-03", name: "개천절" }] : [] }),
      { changedDates: ["2026-10-03"] },
    );

    const result = await fetchAndSaveHolidays(2026);
    expect(result).toEqual({ count: 2, changedDates: ["2026-10-03"], created: [], keptManual: [] });
    expect(saveCalls()).toHaveLength(1);
  });

  it("값이 모두 같아 서버가 아무것도 쓰지 않았으면 바뀐 날짜가 비어 있다", async () => {
    stubMonths(
      (m) => ({ ok: true, items: m === 10 ? [{ date: "2026-10-03", name: "개천절" }] : [] }),
      { changedDates: [] },
    );
    expect(await fetchAndSaveHolidays(2026)).toEqual({ count: 2, changedDates: [], created: [], keptManual: [] });
  });

  it("새로 생긴 날·수동이라 둔 날을 불러온 이름과 함께 돌려준다(설계 D4-06)", async () => {
    stubMonths(
      (m) => ({ ok: true, items: m === 6 ? [{ date: "2026-06-03", name: "전국동시지방선거" }] : m === 10 ? [{ date: "2026-10-03", name: "개천절" }] : [] }),
      { changedDates: ["2026-10-03", "2026-05-01"], createdDates: ["2026-10-03", "2026-05-01"], keptManualDates: ["2026-06-03"] },
    );

    expect(await fetchAndSaveHolidays(2026)).toEqual({
      count: 3,
      changedDates: ["2026-10-03", "2026-05-01"],
      created: [{ date: "2026-10-03", name: "개천절" }, { date: "2026-05-01", name: "근로자의날" }],
      keptManual: [{ date: "2026-06-03", name: "전국동시지방선거" }],
    });
  });

  it("12개월이 모두 성공했는데 0건이면 근로자의날만 저장하지 않는다", async () => {
    const { saveCalls } = stubMonths(() => ({ ok: true, items: [] }));
    expect(await fetchAndSaveHolidays(2026)).toEqual({ count: 0, changedDates: [], created: [], keptManual: [] });
    expect(saveCalls()).toHaveLength(0);
  });
});

describe("subscribeCalendarHolidays — 색인 채택 조건", () => {
  type QuerySnap = { docs: Array<{ id: string; data: () => Record<string, unknown> }> };

  /** 색인 범위 쿼리 구독을 잡아 스냅샷을 흘려보낸다. 두 번째 구독은 원본 폴백이다. */
  function setup() {
    const subscriptions: Array<{ ref: { name?: string }; next: (snap: QuerySnap) => void }> = [];
    vi.mocked(onSnapshot).mockImplementation(((ref: { name?: string }, next: (snap: QuerySnap) => void) => {
      subscriptions.push({ ref, next });
      return () => {};
    }) as unknown as typeof onSnapshot);
    const received: string[] = [];
    subscribeCalendarHolidays(2025, 2026, (holidays) => {
      received.length = 0;
      received.push(...holidays.map((h) => h.date));
    });
    const emit = (docs: QuerySnap["docs"]) => subscriptions[0].next({ docs });
    const fallbackCount = () => subscriptions.filter((s) => s.ref.name === "holidays").length;
    return { emit, fallbackCount, received };
  }

  const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data });

  afterEach(() => { vi.clearAllMocks(); rebuild.count = 0; rebuild.years = []; });

  it("한 해만 완전해도 폴백한다 — 나머지 해의 공휴일이 통째로 빠지기 때문", () => {
    const { emit, fallbackCount } = setup();
    emit([doc("2026", { dates: { "2026-01-01": "신정" }, complete: true })]);
    expect(fallbackCount()).toBe(1);
    expect(rebuild.count).toBe(1);
    // 빠진 해를 실어 보낸다 — 서버가 올해만 보면 이 해의 폴백이 멈추지 않는다(설계 D2-03).
    expect(rebuild.years).toEqual([[2025]]);
  });

  it("조각(표시 없음)은 채택하지 않는다", () => {
    const { emit, fallbackCount } = setup();
    emit([
      doc("2025", { dates: { "2025-01-01": "신정" } }),
      doc("2026", { dates: { "2026-01-01": "신정" } }),
    ]);
    expect(fallbackCount()).toBe(1);
    expect(rebuild.count).toBe(1);
  });

  it("두 해 모두 완전하면 색인을 쓰고 폴백·재생성 요청을 하지 않는다", () => {
    const { emit, fallbackCount, received } = setup();
    emit([
      doc("2025", { dates: { "2025-12-25": "성탄절" }, complete: true }),
      // 공휴일이 없는 해도 완전할 수 있다 — 그래야 "미생성"과 구분된다.
      doc("2026", { dates: {}, complete: true }),
    ]);
    expect(fallbackCount()).toBe(0);
    expect(rebuild.count).toBe(0);
    expect(received).toEqual(["2025-12-25"]);
  });
});
