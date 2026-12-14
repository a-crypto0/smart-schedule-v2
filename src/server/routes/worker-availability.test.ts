// src/server/routes/worker-availability.test.ts
// 상시 가용성 PUT — "미설정(키 없음) = 제약 없음"과 "`{}` = 모든 요일 불가"를 서버가 구분하는지.
// 예전에는 미설정으로 되돌리는 표현이 없어, 화면이 해제를 `{}`로 보내면 뜻이 뒤집힌 채 굳었다(A6-003).
// 문서 하나를 여러 사람이 나눠 쓴다 — 월별 PUT·DELETE도 그 인력의 경로(`byWorker.{uid}`)만 바꾸는지, GET이 무엇을 돌려주는지도
// 여기서 본다(A3-008). 넣기는 대상이 활성 지원인력·주거코치여야 하고(비우기는 계정 문서만 — 설계 D4-02 ③) `.`이 든 id는 입구에서 끊는다(A3-027).
// 달 문서는 TTL 정책 필드 `expireAt`(그 달 끝 + 1년)을 싣고, 보존 기간이 지난 달에는 적지 않는다(설계 D8-06 · 실행 목록 E59 ①).
// 실제 Firestore의 mergeFields 결과는 통합 테스트(`tests/integration/workerAvailability.route.test.ts`)가 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FieldPath, FieldValue } from "@/server/firebase/firestore";
import type { WeeklyWindows } from "@/types";

interface Ref { path: string }
type SetCall = [Ref, Record<string, unknown>, { mergeFields: Array<string | FieldPath> }];

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  rate: vi.fn(),
  txGet: vi.fn(),
  txSet: vi.fn(),
  getAll: vi.fn(),
  known: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.actor,
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id?: string) => ({ path: `${name}/${id ?? "(auto)"}` }) }),
    runTransaction: async (fn: (tx: unknown) => Promise<void>) => fn({ get: mocks.txGet, set: mocks.txSet }),
    getAll: mocks.getAll,
  }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: mocks.rate }));
vi.mock("@/server/directory/knownWorkerIds", () => ({ knownWorkerIds: mocks.known }));

import { DELETE, GET, PUT } from "./worker-availability";

// 아래 달(2026-07)이 보존 기간 안에 있도록 시계를 고정한다 — 그렇지 않으면 2027-08부터 '지난 달'로 거부된다.
const TODAY = new Date("2026-12-14T00:00:00.000Z");
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TODAY);
});
afterEach(() => vi.useRealTimers());

const MONDAY_ONLY: WeeklyWindows = { 1: [{ startTime: "09:00", endTime: "18:00" }] };

function request(body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/worker-availability", {
    method: "PUT",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const setCalls = () => mocks.txSet.mock.calls as SetCall[];
const weeklyWrite = () => setCalls().find(([ref]) => ref.path === "workerAvailability/weekly")!;
const auditWrite = () => setCalls().find(([ref]) => ref.path.startsWith("auditLogs/"))!;

/**
 * `set(…, { mergeFields })`를 저장된 문서에 적용한다 — 지정한 경로만 바뀌고, 값이
 * `FieldValue.delete()`면 그 키가 지워진다(SDK가 값 없이 updateMask에만 경로를 싣는다).
 */
function applyWeekly(
  stored: Record<string, WeeklyWindows>,
  [, payload, options]: SetCall,
): Record<string, WeeklyWindows> {
  const next = { ...stored };
  const incoming = payload.byWorker as Record<string, unknown>;
  const ids = new Set([...Object.keys(stored), ...Object.keys(incoming)]);
  for (const field of options.mergeFields) {
    if (typeof field === "string") {
      if (field === "byWorker") throw new Error("맵 전체 교체 — 다른 인력의 값이 지워진다");
      continue;
    }
    const id = [...ids].find((candidate) => field.isEqual(new FieldPath("byWorker", candidate)));
    if (id === undefined) throw new Error("예상하지 못한 필드 경로");
    if (incoming[id] === FieldValue.delete()) delete next[id];
    else next[id] = incoming[id] as WeeklyWindows;
  }
  return next;
}

describe("worker-availability PUT — 상시 가용성", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin", roles: ["admin"] });
    mocks.txGet.mockResolvedValue({ data: () => ({ isActive: true, role: "worker", roles: ["worker"] }) });
  });

  it("weekly: null은 그 인력의 키만 지워 미설정(제약 없음)으로 되돌린다", async () => {
    const response = await PUT(request({ workerId: "w1", weekly: null }));
    expect(response.status).toBe(200);

    const write = weeklyWrite();
    expect((write[1].byWorker as Record<string, unknown>).w1).toBe(FieldValue.delete());
    const stored = applyWeekly({ w1: MONDAY_ONLY, w2: MONDAY_ONLY }, write);
    expect(stored).toEqual({ w2: MONDAY_ONLY });
    expect("w1" in stored).toBe(false);

    // 감사 로그는 '0개 요일'(= 모든 요일 불가)과 구분돼야 한다.
    expect(auditWrite()[1]).toMatchObject({
      action: "workerAvailability.weekly.update",
      summary: { workerId: "w1", weeklyUnset: true },
    });
    expect(auditWrite()[1].summary).not.toHaveProperty("weekdayCount");
  });

  it("weekly: {}는 그대로 '모든 요일 불가'로 저장한다 — 미설정과 다르다", async () => {
    const response = await PUT(request({ workerId: "w1", weekly: {} }));
    expect(response.status).toBe(200);

    const stored = applyWeekly({ w1: MONDAY_ONLY, w2: MONDAY_ONLY }, weeklyWrite());
    expect(stored).toEqual({ w1: {}, w2: MONDAY_ONLY });
    expect(auditWrite()[1].summary).toEqual({ workerId: "w1", weekdayCount: 0 });
  });

  it("시간대를 지정하면 그 인력 값만 통째로 교체한다", async () => {
    const response = await PUT(request({ workerId: "w1", weekly: MONDAY_ONLY }));
    expect(response.status).toBe(200);
    expect(applyWeekly({ w1: { 2: MONDAY_ONLY[1]! } }, weeklyWrite())).toEqual({ w1: MONDAY_ONLY });
  });

  it.each([
    ["null을 월별 불가에 쓴다", { workerId: "w1", monthKey: "2026-06", blocks: null }],
    ["상시와 월별을 한 요청에 섞는다", { workerId: "w1", monthKey: "2026-06", weekly: null }],
    ["요일 값이 null이다", { workerId: "w1", weekly: { 1: null } }],
    ["요일 값이 빈 배열이다", { workerId: "w1", weekly: { 1: [] } }],
    ["요일 키가 범위 밖이다", { workerId: "w1", weekly: { 7: MONDAY_ONLY[1] } }],
    ["weekly가 배열이다", { workerId: "w1", weekly: [] }],
    ["weekly가 문자열이다", { workerId: "w1", weekly: "unset" }],
    ["workerId가 없다", { weekly: null }],
    // `byWorker.{id}` 경로에 들어가는 값 — `.`이 든 id는 FieldPath로도 SDK가 거부해 500(SDK 원문)이 됐다(A3-027).
    ["workerId에 .이 있다", { workerId: "w.1", weekly: null }],
  ])("잘못된 입력(%s)은 쓰기 전에 400으로 거부한다", async (_label, body) => {
    const response = await PUT(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-worker-availability-input" });
    expect(mocks.txSet).not.toHaveBeenCalled();
    expect(mocks.rate).not.toHaveBeenCalled();
  });

  it("활성 지원인력이 아니면 상시 시간을 넣지 않는다 — 미설정(비우기)은 된다(설계 D4-02 ③)", async () => {
    mocks.txGet.mockResolvedValue({ data: () => ({ isActive: true, role: "staff", roles: ["staff"] }) });
    expect((await PUT(request({ workerId: "s1", weekly: MONDAY_ONLY }))).status).toBe(400);
    expect(mocks.txSet).not.toHaveBeenCalled();
    expect((await PUT(request({ workerId: "s1", weekly: null }))).status).toBe(200);
  });
});

/**
 * `applyWeekly`의 일반형 — 문서의 `byWorker` 맵에 `set(…, { mergeFields })`를 적용한다. 지정한 인력 경로만 통째로 바뀌고
 * (`FieldValue.delete()`면 키가 지워진다), 맵 전체(`byWorker`)를 경로로 주면 다른 인력이 지워지므로 실패로 본다.
 */
function applyByWorker<T>(stored: Record<string, T>, [, payload, options]: SetCall): Record<string, T> {
  const next = { ...stored };
  const incoming = payload.byWorker as Record<string, unknown>;
  for (const field of options.mergeFields) {
    if (typeof field === "string") {
      if (field === "byWorker") throw new Error("맵 전체 교체 — 다른 인력의 값이 지워진다");
      continue;
    }
    const id = Object.keys(incoming).find((candidate) => field.isEqual(new FieldPath("byWorker", candidate)));
    if (id === undefined) throw new Error("예상하지 못한 필드 경로");
    if (incoming[id] === FieldValue.delete()) delete next[id];
    else next[id] = incoming[id] as T;
  }
  return next;
}

const scalarMergeFields = (call: SetCall) => call[2].mergeFields.filter((field): field is string => typeof field === "string").sort();
const writeTo = (path: string) => setCalls().find(([ref]) => ref.path === path)!;

function send(method: "PUT" | "DELETE", body: unknown): Promise<Response> {
  const handler = method === "PUT" ? PUT : DELETE;
  return handler(new NextRequest("https://example.test/api/worker-availability", {
    method,
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

const ACTOR = { uid: "staff1", name: "사회복지사", role: "staff", roles: ["staff"] };
const BLOCK = { date: "2026-07-03", startTime: "09:00", endTime: "12:00", reason: "병원" };

describe("worker-availability PUT — 월별 근무 불가", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue(ACTOR);
    mocks.txGet.mockResolvedValue({ data: () => ({ isActive: true, role: "worker", roles: ["worker"] }) });
  });

  it("그 인력의 경로와 월 정보만 쓴다 — 같은 달 문서의 다른 인력 일정은 남는다", async () => {
    const response = await send("PUT", { workerId: "w1", monthKey: "2026-07", blocks: [BLOCK, { date: "2026-07-04", reason: "  " }] });
    expect(response.status).toBe(200);

    const write = writeTo("workerAvailability/2026-07");
    expect(scalarMergeFields(write)).toEqual(["expireAt", "id", "month", "updatedAt", "updatedBy", "year"]);
    expect(write[1]).toMatchObject({ id: "2026-07", year: 2026, month: 7, updatedBy: "staff1" });
    // 그 달 마지막 날 + 1년이 끝나는 때(한국 시각 2027-08-01 0시)
    expect(write[1].expireAt).toEqual(new Date("2027-07-31T15:00:00.000Z"));
    // 빈 사유는 빼고, 시각이 없는 줄은 하루 종일이다.
    const w2Blocks = [{ date: "2026-07-10" }];
    expect(applyByWorker({ w1: [{ date: "2026-07-01" }], w2: w2Blocks }, write)).toEqual({
      w1: [BLOCK, { date: "2026-07-04" }],
      w2: w2Blocks,
    });
    expect(auditWrite()[1]).toMatchObject({
      action: "workerAvailability.month.update", actorUid: "staff1", summary: { workerId: "w1", monthKey: "2026-07", blockCount: 2 },
    });
  });

  it("사유는 앞뒤 공백을 떼고 20자까지 받는다 — 손으로 적는 칸·AI 해석과 같은 상한(D4-07)", async () => {
    const reason = "가".repeat(20);
    expect((await send("PUT", { workerId: "w1", monthKey: "2026-07", blocks: [{ date: "2026-07-03", reason: ` ${reason} ` }] })).status).toBe(200);
    expect(applyByWorker({}, writeTo("workerAvailability/2026-07"))).toEqual({ w1: [{ date: "2026-07-03", reason }] });
  });

  it("보존 기간(1년)이 지난 달에는 적지 않는다 — 400 availability-month-expired, 쓰기 0(설계 D8-06)", async () => {
    // 2025-11은 한국 시각 2026-12-01 0시에 만료됐다
    const response = await send("PUT", { workerId: "w1", monthKey: "2025-11", blocks: [{ date: "2025-11-03" }] });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "availability-month-expired" } });
    expect(mocks.rate).not.toHaveBeenCalled();
    expect(mocks.txSet).not.toHaveBeenCalled();
  });

  it("지난 달이라도 비우기는 받는다 — 키를 지울 뿐이라 남는 것이 줄어든다", async () => {
    expect((await send("PUT", { workerId: "w1", monthKey: "2025-11", blocks: [] })).status).toBe(200);
    expect(writeTo("workerAvailability/2025-11")[1].expireAt).toEqual(new Date("2026-11-30T15:00:00.000Z"));
  });

  it("blocks를 빼면 그 인력의 그 달 키를 지운다(불가 없음 — 설계 D1-01)", async () => {
    expect((await send("PUT", { workerId: "w1", monthKey: "2026-07" })).status).toBe(200);
    expect(applyByWorker({ w1: [{ date: "2026-07-01" }] }, writeTo("workerAvailability/2026-07"))).toEqual({});
  });

  it.each([
    ["다른 달의 날짜", { blocks: [{ date: "2026-08-01" }] }],
    ["시작만 있다", { blocks: [{ date: "2026-07-03", startTime: "09:00" }] }],
    ["끝이 시작보다 이르다", { blocks: [{ date: "2026-07-03", startTime: "12:00", endTime: "09:00" }] }],
    ["사유가 20자를 넘는다(D4-07)", { blocks: [{ date: "2026-07-03", reason: "가".repeat(21) }] }],
    ["월 형식이 틀렸다", { monthKey: "2026-7" }],
    ["13월", { monthKey: "2026-13" }],
  ])("%s → 400, 레이트리밋·쓰기 없음", async (_label, patch) => {
    const response = await send("PUT", { workerId: "w1", monthKey: "2026-07", blocks: [BLOCK], ...patch });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-worker-availability-input" } });
    expect(mocks.rate).not.toHaveBeenCalled();
    expect(mocks.txSet).not.toHaveBeenCalled();
  });
});

describe("worker-availability PUT — 대상 인력", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue(ACTOR);
  });

  it.each([
    ["주거코치", { isActive: true, role: "coach", roles: ["coach"] }],
    ["관리자 + 지원인력 겸직(역할 합집합)", { isActive: true, role: "admin", roles: ["admin", "worker"] }],
  ])("%s는 대상이다", async (_label, user) => {
    mocks.txGet.mockResolvedValue({ data: () => user });
    expect((await send("PUT", { workerId: "u1", weekly: MONDAY_ONLY })).status).toBe(200);
  });

  it.each([
    ["사용 중지된 지원인력", { data: () => ({ isActive: false, role: "worker", roles: ["worker"] }) }],
    ["없는 사용자", { data: () => undefined }],
    ["관리자 전용 계정", { data: () => ({ isActive: true, role: "admin", roles: ["admin"] }) }],
  ])("%s에게 근무 불가를 넣으면 400 invalid-worker, 쓰지 않는다", async (_label, snap) => {
    mocks.txGet.mockResolvedValue(snap);
    for (const body of [{ workerId: "u1", monthKey: "2026-07", blocks: [BLOCK] }, { workerId: "u1", weekly: MONDAY_ONLY }]) {
      const response = await send("PUT", body);
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-worker" } });
    }
    expect(mocks.txSet).not.toHaveBeenCalled();
  });

  // 비우기는 키를 만들지 않는다 — 사용 중지·역할을 잃은 인력의 남은 키를 지울 길이다(설계 D4-02 ③).
  it.each([
    ["사용 중지된 지원인력", { isActive: false, role: "worker", roles: ["worker"] }],
    ["지원인력 역할을 뺀 사회복지사", { isActive: true, role: "staff", roles: ["staff"] }],
  ])("%s의 키는 비울 수 있다 — 빈 목록·상시 미설정", async (_label, user) => {
    mocks.txGet.mockResolvedValue({ data: () => user });
    expect((await send("PUT", { workerId: "u1", weekly: null })).status).toBe(200);
    expect(applyByWorker({ u1: MONDAY_ONLY, w2: MONDAY_ONLY }, weeklyWrite())).toEqual({ w2: MONDAY_ONLY });
    expect((await send("PUT", { workerId: "u1", monthKey: "2026-07", blocks: [] })).status).toBe(200);
    expect(applyByWorker({ u1: [BLOCK] }, writeTo("workerAvailability/2026-07"))).toEqual({});
  });

  it("없는 사용자는 비우기도 400 invalid-worker", async () => {
    mocks.txGet.mockResolvedValue({ data: () => undefined });
    const response = await send("PUT", { workerId: "ghost", weekly: null });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-worker" } });
    expect(mocks.txSet).not.toHaveBeenCalled();
  });

  it("레이트리밋을 넘기면 429이고 트랜잭션에서 아무것도 쓰지 않는다", async () => {
    mocks.rate.mockRejectedValue(new Error("schedule-rate-limit-exceeded"));
    mocks.txGet.mockResolvedValue({ data: () => ({ isActive: true, role: "worker", roles: ["worker"] }) });
    const response = await send("PUT", { workerId: "w1", weekly: null });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 429, body: { error: "schedule-rate-limit-exceeded" } });
    expect(mocks.txGet).not.toHaveBeenCalled();
    expect(mocks.txSet).not.toHaveBeenCalled();
  });
});

// DELETE는 그 인력의 키를 지운다(설계 D1-01) — 상시는 미설정(제약 없음, PUT `weekly: null`과 같다), 월별은 불가 없음.
// "모든 요일 불가"는 PUT `weekly: {}`이다.
describe("worker-availability DELETE — 그 인력의 한 축을 지운다", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue(ACTOR);
    mocks.txGet.mockResolvedValue({ data: () => ({ isActive: true, role: "worker", roles: ["worker"] }) });
  });

  it("상시는 그 인력의 키를 지운다(미설정) — 다른 인력은 그대로, 상시 문서는 만료가 없다", async () => {
    expect((await send("DELETE", { workerId: "w1" })).status).toBe(200);
    const write = weeklyWrite();
    expect(scalarMergeFields(write)).toEqual(["updatedAt", "updatedBy"]);
    expect(write[1]).not.toHaveProperty("expireAt");
    expect(applyByWorker({ w1: MONDAY_ONLY, w2: MONDAY_ONLY }, write)).toEqual({ w2: MONDAY_ONLY });
    expect(auditWrite()[1]).toMatchObject({ action: "workerAvailability.weekly.update", summary: { workerId: "w1", weeklyUnset: true } });
  });

  it("월별은 그 달 문서의 그 인력 키만 지운다", async () => {
    expect((await send("DELETE", { workerId: "w1", monthKey: "2026-07" })).status).toBe(200);
    const write = writeTo("workerAvailability/2026-07");
    expect(applyByWorker({ w1: [BLOCK], w2: [BLOCK] }, write)).toEqual({ w2: [BLOCK] });
    // DELETE로 처음 생긴 달 문서도 만료 시각을 싣는다
    expect(scalarMergeFields(write)).toEqual(["expireAt", "updatedAt", "updatedBy"]);
    expect(write[1].expireAt).toEqual(new Date("2027-07-31T15:00:00.000Z"));
    expect(auditWrite()[1]).toMatchObject({ action: "workerAvailability.month.update", summary: { workerId: "w1", monthKey: "2026-07", blockCount: 0 } });
  });

  it.each([
    ["workerId가 없다", {}],
    ["경로가 깨지는 workerId", { workerId: "a/b" }],
    ["월 형식이 틀렸다", { workerId: "w1", monthKey: "2026/07" }],
    ["월이 문자열이 아니다", { workerId: "w1", monthKey: 202607 }],
    ["workerId가 문자열이 아니다", { workerId: 7 }],
    ["workerId에 .이 있다(상시)", { workerId: "w.1" }],
    ["workerId에 .이 있다(월별)", { workerId: "w.1", monthKey: "2026-07" }],
  ])("%s → 400, 레이트리밋·쓰기 없음", async (_label, body) => {
    const response = await send("DELETE", body);
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-worker-availability-input" } });
    expect(mocks.rate).not.toHaveBeenCalled();
    expect(mocks.txGet).not.toHaveBeenCalled();
    expect(mocks.txSet).not.toHaveBeenCalled();
  });

  // 확인하지 않으면 아무 문서 id나 전 인력 공유 문서에 `byWorker.{id}` 키로 쌓인다(A3-027) — PUT과 같은 대상 확인.
  it("지우기 전에 그 인력의 사용자 문서를 트랜잭션에서 읽는다", async () => {
    expect((await send("DELETE", { workerId: "w1", monthKey: "2026-07" })).status).toBe(200);
    expect(mocks.txGet.mock.calls.map(([ref]) => (ref as Ref).path)).toEqual(["users/w1"]);
  });

  it("없는 사용자 → 400 invalid-worker, 상시·월별 어느 쪽도 쓰지 않는다", async () => {
    mocks.txGet.mockResolvedValue({ data: () => undefined });
    for (const body of [{ workerId: "ghost" }, { workerId: "ghost", monthKey: "2026-07" }]) {
      const response = await send("DELETE", body);
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-worker" } });
    }
    expect(mocks.txSet).not.toHaveBeenCalled();
  });

  // 지우기는 키를 만들지 않아 계정 문서만 있으면 된다 — 사용 중지·역할을 잃은 인력의 남은 키를 지운다(설계 D4-02 ③).
  it.each([
    ["주거코치", { isActive: true, role: "coach", roles: ["coach"] }],
    ["관리자 + 지원인력 겸직(역할 합집합)", { isActive: true, role: "admin", roles: ["admin", "worker"] }],
    ["사용 중지된 지원인력", { isActive: false, role: "worker", roles: ["worker"] }],
    ["사회복지사 전용 계정(역할을 잃은 인력)", { isActive: true, role: "staff", roles: ["staff"] }],
  ])("%s는 대상이다", async (_label, user) => {
    mocks.txGet.mockResolvedValue({ data: () => user });
    expect((await send("DELETE", { workerId: "u1" })).status).toBe(200);
    expect(applyByWorker({ u1: MONDAY_ONLY }, weeklyWrite())).toEqual({});
  });
});

describe("worker-availability GET — 상시 + 고른 달, byWorker만", () => {
  const snap = (data: Record<string, unknown> | undefined) => ({ data: () => data });

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue(ACTOR);
    mocks.known.mockImplementation(async (_db: unknown, ids: string[]) => ids);
  });

  it("?month가 있으면 상시와 그 달 두 문서를 한 번에 읽고, 저장된 작성 기록은 돌려주지 않는다", async () => {
    mocks.getAll.mockResolvedValue([
      snap({ byWorker: { w1: MONDAY_ONLY }, updatedBy: "staff9", updatedAt: "2026-07-01T00:00:00.000Z" }),
      snap({ id: "2026-07", year: 2026, month: 7, byWorker: { w1: [BLOCK] }, updatedBy: "staff9" }),
    ]);
    const response = await GET(new NextRequest("https://example.test/api/worker-availability?month=2026-07"));

    expect(await response.json()).toEqual({
      weekly: { byWorker: { w1: MONDAY_ONLY } },
      month: { id: "2026-07", year: 2026, month: 7, byWorker: { w1: [BLOCK] } },
    });
    expect(mocks.getAll).toHaveBeenCalledTimes(1);
    expect(mocks.getAll.mock.calls[0].map((ref: Ref) => ref.path)).toEqual(["workerAvailability/weekly", "workerAvailability/2026-07"]);
    // 두 문서의 키를 한 번에(겹치면 한 번만) 인력 디렉터리로 판정한다.
    expect(mocks.known).toHaveBeenCalledTimes(1);
    expect(mocks.known.mock.calls[0][1]).toEqual(["w1"]);
  });

  it("사용 중지·역할을 잃은 인력의 키는 두 문서 모두 응답에서 뺀다 — 화면에서만 가리면 사유를 API로 읽는다(D4-07)", async () => {
    mocks.getAll.mockResolvedValue([
      snap({ byWorker: { w1: MONDAY_ONLY, gone: {} } }),
      snap({ byWorker: { w1: [BLOCK], gone: [{ date: "2026-07-09", reason: "병원" }], left: [{ date: "2026-07-10" }] } }),
    ]);
    mocks.known.mockImplementation(async (_db: unknown, ids: string[]) => ids.filter((id) => id === "w1"));
    const response = await GET(new NextRequest("https://example.test/api/worker-availability?month=2026-07"));

    expect(await response.json()).toEqual({
      weekly: { byWorker: { w1: MONDAY_ONLY } },
      month: { id: "2026-07", year: 2026, month: 7, byWorker: { w1: [BLOCK] } },
    });
    expect(mocks.known.mock.calls[0][1]).toEqual(["w1", "gone", "left"]);
  });

  it("?month가 없으면 상시만, 문서가 없으면 빈 맵", async () => {
    mocks.getAll.mockResolvedValue([snap(undefined)]);
    const response = await GET(new NextRequest("https://example.test/api/worker-availability"));

    expect(await response.json()).toEqual({ weekly: { byWorker: {} } });
    expect(mocks.getAll.mock.calls[0].map((ref: Ref) => ref.path)).toEqual(["workerAvailability/weekly"]);
  });

  it.each(["2026-7", "2026-13", ""])("?month=%s → 400, 읽지 않는다", async (month) => {
    const response = await GET(new NextRequest(`https://example.test/api/worker-availability?month=${month}`));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-worker-availability-input" } });
    expect(mocks.getAll).not.toHaveBeenCalled();
  });
});
