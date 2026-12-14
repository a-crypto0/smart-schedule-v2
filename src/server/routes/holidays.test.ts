// src/server/routes/holidays.test.ts
// 공휴일 저장 경로 — 값이 같은 재동기화는 아무것도 쓰지 않는지(B4-004), 불러오기가 수동 날짜를 덮지 않고 새로 생긴 날을
// 따로 알리는지(설계 D4-06), 월별 외부 API 실패가
// 빈 목록이 아니라 오류로 돌아가는지(A4-002), 월별 조회가 인증 거부를 표준 코드로 돌려주는지(A3-033), API 키 저장이
// 감사 로그에 키를 싣지 않는지(A3-008). 역할 행렬은 `editRoutes.access.test.ts`.
//
// 재동기화가 값이 같아도 `holidays` 게이트를 올리면 현황 이월 캐시가 창 전 달을 다시 계산한다
// (≈18,000~25,000읽기, A3-004). 그래서 "쓰기 0"뿐 아니라 "bump 0"을 함께 고정한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FieldValue } from "@/server/firebase/firestore";

interface Ref { path: string; id: string }
type Stored = Record<string, Record<string, unknown>>;

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  apiConfig: vi.fn(),
  getAll: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  commit: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireAdmin: mocks.admin,
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id?: string) => ({
        id: id ?? "(auto)",
        path: `${name}/${id ?? "(auto)"}`,
        get: mocks.apiConfig,
      }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
      getAll: mocks.getAll,
      set: mocks.set,
      delete: mocks.del,
    }),
    batch: () => ({ set: mocks.set, commit: mocks.commit }),
  }),
}));

import { DELETE, GET, POST, PUT } from "./holidays";

function request(method: "POST" | "PUT" | "DELETE", body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/holidays", {
    method,
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** `getAll`이 받은 ref마다 저장된 문서를 돌려준다 — 없는 날짜는 `exists: false`. */
function useStored(stored: Stored) {
  mocks.getAll.mockImplementation(async (...refs: Ref[]) => refs.map((ref) => ({
    id: ref.id,
    exists: ref.path in stored,
    data: () => stored[ref.path],
  })));
}

const setCalls = () => mocks.set.mock.calls as Array<[Ref, Record<string, unknown>, unknown?]>;
const writesTo = (prefix: string) => setCalls().filter(([ref]) => ref.path.startsWith(prefix));

const SYNCED: Stored = {
  "holidays/2026-01-01": { name: "신정" },
  "holidays/2026-03-01": { name: "삼일절" },
  "holidays/2026-05-01": { name: "근로자의날", isManual: true },
};
const RESYNC = [
  { date: "2026-01-01", name: "신정" },
  { date: "2026-03-01", name: "삼일절" },
  { date: "2026-05-01", name: "근로자의날", isManual: true },
];

describe("holidays POST — 바뀐 날짜만 쓴다", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin", roles: ["admin"] });
  });

  it("값이 같은 재동기화는 공휴일·감사 로그·색인·게이트를 하나도 쓰지 않는다", async () => {
    useStored(SYNCED);
    const response = await POST(request("POST", { items: RESYNC }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, changedDates: [], createdDates: [], keptManualDates: [] });
    // 비교는 받은 날짜의 원본만 읽는다(요청 항목 수만큼).
    expect(mocks.getAll).toHaveBeenCalledTimes(1);
    expect((mocks.getAll.mock.calls[0] as Ref[]).map((ref) => ref.path)).toEqual(Object.keys(SYNCED));
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("한 날짜만 바뀌면 그 날짜만 쓰고 그 해 게이트를 올린다", async () => {
    useStored(SYNCED);
    const items = [...RESYNC, { date: "2026-10-02", name: "임시공휴일" }];
    const response = await POST(request("POST", { items }));

    expect(await response.json()).toEqual({
      success: true, changedDates: ["2026-10-02"], createdDates: ["2026-10-02"], keptManualDates: [],
    });
    expect(writesTo("holidays/")).toEqual([[expect.objectContaining({ path: "holidays/2026-10-02" }), { name: "임시공휴일" }]]);
    const audits = writesTo("auditLogs/");
    expect(audits).toHaveLength(1);
    expect(audits[0][1]).toMatchObject({ action: "holiday.upsert" });
    // 색인은 같은 transaction에서 바뀐 날짜만 병합한다(complete 표시는 찍지 않는다).
    const index = writesTo("holidayIndex/");
    expect(index).toHaveLength(1);
    expect(index[0][0].path).toBe("holidayIndex/2026");
    expect(index[0][1]).toMatchObject({ dates: { "2026-10-02": "임시공휴일" } });
    expect(Object.keys(index[0][1].dates as object)).toEqual(["2026-10-02"]);
    expect(index[0][1]).not.toHaveProperty("complete");
    const bumps = writesTo("reportSources/");
    expect(bumps.map(([ref]) => ref.path)).toEqual(["reportSources/holidays-2026"]);
    expect(bumps[0][1]).toMatchObject({ version: FieldValue.increment(1) });
  });

  it("이름이 같아도 수동으로 바꾸면 바뀐 것으로 쓴다", async () => {
    useStored({ "holidays/2026-01-01": { name: "신정" } });
    const response = await POST(request("POST", { items: [{ date: "2026-01-01", name: "신정", isManual: true }] }));

    expect(await response.json()).toEqual({ success: true, changedDates: ["2026-01-01"], createdDates: [], keptManualDates: [] });
    expect(writesTo("holidays/")).toEqual([[expect.objectContaining({ path: "holidays/2026-01-01" }), { name: "신정", isManual: true }]]);
    expect(writesTo("reportSources/")).toHaveLength(1);
  });

  it("불러온 항목(수동 표시 없음)은 수동으로 넣은 날을 덮지 않고 따로 알린다 — 이름이 달라도", async () => {
    useStored({
      "holidays/2026-01-01": { name: "신정", isManual: true },
      "holidays/2026-06-03": { name: "센터 휴무", isManual: true },
    });
    const response = await POST(request("POST", { items: [
      { date: "2026-01-01", name: "신정" },
      { date: "2026-06-03", name: "전국동시지방선거" },
    ] }));

    expect(await response.json()).toEqual({
      success: true, changedDates: [], createdDates: [], keptManualDates: ["2026-01-01", "2026-06-03"],
    });
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("수동 날짜는 수동 항목(관리자 추가)이 고친다", async () => {
    useStored({ "holidays/2026-06-03": { name: "센터 휴무", isManual: true } });
    const response = await POST(request("POST", { items: [{ date: "2026-06-03", name: "선거일", isManual: true }] }));

    expect(await response.json()).toMatchObject({ changedDates: ["2026-06-03"], keptManualDates: [] });
    expect(writesTo("holidays/")[0][1]).toEqual({ name: "선거일", isManual: true });
  });

  it("근로자의날 자동 표시는 수동과 따로 쓰고, 변경 이력에도 남긴다", async () => {
    useStored({});
    const response = await POST(request("POST", { items: [{ date: "2026-05-01", name: "근로자의날", isAutoAdded: true }] }));

    expect(await response.json()).toMatchObject({ changedDates: ["2026-05-01"], createdDates: ["2026-05-01"] });
    expect(writesTo("holidays/")[0][1]).toEqual({ name: "근로자의날", isAutoAdded: true });
    expect(writesTo("auditLogs/")[0][1]).toMatchObject({ summary: { date: "2026-05-01", name: "근로자의날", isAutoAdded: true } });
  });

  it("옛 불러오기가 수동으로 적은 근로자의날은 수동으로 남는다 — 자동 항목이 덮지 않는다", async () => {
    useStored({ "holidays/2026-05-01": { name: "근로자의날", isManual: true } });
    const response = await POST(request("POST", { items: [{ date: "2026-05-01", name: "근로자의날", isAutoAdded: true }] }));

    expect(await response.json()).toMatchObject({ changedDates: [], keptManualDates: ["2026-05-01"] });
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("수동이면서 자동인 항목은 400 invalid-holiday-input — 읽지 않는다", async () => {
    const response = await POST(request("POST", { items: [{ date: "2026-05-01", name: "근로자의날", isManual: true, isAutoAdded: true }] }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-holiday-input" });
    expect(mocks.getAll).not.toHaveBeenCalled();
  });

  it("바뀐 날짜가 있는 해만 게이트를 올린다", async () => {
    useStored({ "holidays/2026-12-25": { name: "기독탄신일" } });
    await POST(request("POST", { items: [
      { date: "2026-12-25", name: "기독탄신일" },
      { date: "2027-01-01", name: "신정" },
    ] }));

    expect(writesTo("reportSources/").map(([ref]) => ref.path)).toEqual(["reportSources/holidays-2027"]);
    expect(writesTo("holidayIndex/").map(([ref]) => ref.path)).toEqual(["holidayIndex/2027"]);
  });

  it("같은 날짜가 두 번 오면 한 번만 읽고 뒤의 값으로 쓴다", async () => {
    useStored({});
    const response = await POST(request("POST", { items: [
      { date: "2026-06-03", name: "선거일" },
      { date: "2026-06-03", name: "전국동시지방선거" },
    ] }));

    expect(await response.json()).toEqual({
      success: true, changedDates: ["2026-06-03"], createdDates: ["2026-06-03"], keptManualDates: [],
    });
    expect(mocks.getAll.mock.calls[0]).toHaveLength(1);
    expect(writesTo("holidays/")).toEqual([[expect.objectContaining({ path: "holidays/2026-06-03" }), { name: "전국동시지방선거" }]]);
  });

  it("관리자가 아니면 읽기 전에 거부한다", async () => {
    mocks.admin.mockRejectedValue(new Error("admin-required"));
    const response = await POST(request("POST", { items: RESYNC }));
    expect(response.status).toBe(403);
    expect(mocks.getAll).not.toHaveBeenCalled();
  });
});

describe("holidays DELETE — 종전대로 지우고 게이트를 올린다", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin", roles: ["admin"] });
  });

  it("문서·색인 항목을 지우고 감사 로그와 그 해 게이트를 남긴다", async () => {
    useStored({ "holidays/2026-10-02": { name: "임시공휴일" } });
    const response = await DELETE(request("DELETE", { ids: ["2026-10-02"] }));

    expect(response.status).toBe(200);
    expect((mocks.del.mock.calls as Array<[Ref]>).map(([ref]) => ref.path)).toEqual(["holidays/2026-10-02"]);
    expect(writesTo("auditLogs/")[0][1]).toMatchObject({ action: "holiday.delete" });
    expect(writesTo("holidayIndex/")[0][1]).toMatchObject({ dates: { "2026-10-02": FieldValue.delete() } });
    expect(writesTo("reportSources/").map(([ref]) => ref.path)).toEqual(["reportSources/holidays-2026"]);
  });
});

describe("holidays GET — 월별 외부 API 실패를 빈 목록으로 숨기지 않는다", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin", roles: ["admin"] });
    mocks.apiConfig.mockResolvedValue({ data: () => ({ holidayApiKey: "key" }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  const get = () => GET(new NextRequest("https://example.test/api/holidays?year=2026&month=10", {
    headers: { Authorization: "Bearer token" },
  }));
  const upstream = (status: number, json: unknown) => ({ ok: status < 400, status, json: async () => json });

  it("키 오류처럼 resultCode가 성공이 아니면 502로 돌려준다", async () => {
    // 본문이 없어 예전에는 "그 달 공휴일 없음"([])으로 읽혔다.
    fetchMock.mockResolvedValue(upstream(200, {
      response: { header: { resultCode: "30", resultMsg: "SERVICE KEY IS NOT REGISTERED ERROR." } },
    }));
    expect((await get()).status).toBe(502);
  });

  it.each([
    ["missing-token", 401],
    ["invalid-token", 401],
    ["active-user-required", 403],
    ["must-change-password", 403],
    ["maintenance-mode", 503],
    ["admin-required", 403],
  ])("인증 경계의 거부 %s는 그 코드 그대로 %i — 설정·외부 API를 건드리지 않는다(A3-033)", async (code, status) => {
    // 예전에는 모두 403 admin-required라 만료·사용 중지 세션을 화면(api-client)이 끝난 세션으로 알아보지 못했다.
    mocks.admin.mockRejectedValue(new Error(code));
    const response = await get();
    expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
    expect(mocks.apiConfig).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("외부 API가 오류 상태로 답하면 502로 돌려준다", async () => {
    fetchMock.mockResolvedValue(upstream(500, { response: {} }));
    expect((await get()).status).toBe(502);
  });

  it("정상 응답의 빈 달은 빈 목록, 공휴일이 있는 달은 날짜·이름 목록이다", async () => {
    fetchMock.mockResolvedValueOnce(upstream(200, {
      response: { header: { resultCode: "00" }, body: { items: "", totalCount: 0 } },
    }));
    const empty = await get();
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);

    fetchMock.mockResolvedValueOnce(upstream(200, {
      response: {
        header: { resultCode: "00" },
        body: { items: { item: [
          { isHoliday: "Y", locdate: 20261003, dateName: "개천절" },
          { isHoliday: "N", locdate: 20261004, dateName: "기념일" },
        ] } },
      },
    }));
    expect(await (await get()).json()).toEqual([{ date: "2026-10-03", name: "개천절" }]);
  });
});

describe("holidays PUT — 공휴일 API 키", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin", roles: ["admin"] });
  });

  it("다듬은 키를 설정에 쓰고, 감사 로그에는 키 값을 남기지 않는다", async () => {
    const response = await PUT(request("PUT", { holidayApiKey: "  secret-key%2B  " }));
    expect(response.status).toBe(200);
    expect(writesTo("settings/")).toEqual([[expect.objectContaining({ path: "settings/apiConfig" }), { holidayApiKey: "secret-key%2B" }]]);
    const [[, audit]] = writesTo("auditLogs/");
    expect(audit).toMatchObject({ action: "settings.holidayApiKey.update" });
    expect(JSON.stringify(audit)).not.toContain("secret-key");
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  // 빈 키·공백뿐인 키도 막는다(B5-027) — 저장된 키를 보여 주지 않는 화면·rules가 닫힌 뒤의 옛 화면 탭은 입력칸이 비어 있어,
  // 그대로 '저장'을 누르면 키가 지워졌다.
  it.each([[123], [null], ["k".repeat(513)], [""], ["   "]])("키 %j는 400 invalid-holiday-api-key — 쓰지 않는다", async (holidayApiKey) => {
    const response = await PUT(request("PUT", { holidayApiKey }));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-holiday-api-key" } });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("관리자가 아니면 쓰기 전에 거부한다", async () => {
    mocks.admin.mockRejectedValue(new Error("admin-required"));
    expect((await PUT(request("PUT", { holidayApiKey: "k" }))).status).toBe(403);
    expect(mocks.set).not.toHaveBeenCalled();
  });
});
