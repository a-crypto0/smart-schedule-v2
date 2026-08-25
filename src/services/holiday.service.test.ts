import { afterEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => ({
  getIdToken: vi.fn(async () => "holiday-token"),
}));

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { getIdToken: authMock.getIdToken } },
  db: {},
}));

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
  requestDerivedDocRebuild: () => { rebuild.count += 1; },
}));

const rebuild = vi.hoisted(() => ({ count: 0 }));

import { onSnapshot } from "firebase/firestore";
import { fetchAndSaveHolidays, subscribeCalendarHolidays } from "./holiday.service";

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

    const count = await fetchAndSaveHolidays(2026);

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
        { date: "2026-05-01", name: "근로자의날", isManual: true },
      ],
    });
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

  afterEach(() => { vi.clearAllMocks(); rebuild.count = 0; });

  it("한 해만 완전해도 폴백한다 — 나머지 해의 공휴일이 통째로 빠지기 때문", () => {
    const { emit, fallbackCount } = setup();
    emit([doc("2026", { dates: { "2026-01-01": "신정" }, complete: true })]);
    expect(fallbackCount()).toBe(1);
    expect(rebuild.count).toBe(1);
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
