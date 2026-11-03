// src/server/routes/worker-availability.test.ts
// 상시 가용성 PUT — "미설정(키 없음) = 제약 없음"과 "`{}` = 모든 요일 불가"를 서버가 구분하는지.
// 예전에는 미설정으로 되돌리는 표현이 없어, 화면이 해제를 `{}`로 보내면 뜻이 뒤집힌 채 굳었다(A6-003).
import { beforeEach, describe, expect, it, vi } from "vitest";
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
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.actor,
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id?: string) => ({ path: `${name}/${id ?? "(auto)"}` }) }),
    runTransaction: async (fn: (tx: unknown) => Promise<void>) => fn({ get: mocks.txGet, set: mocks.txSet }),
  }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: mocks.rate }));

import { PUT } from "./worker-availability";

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
  ])("잘못된 입력(%s)은 쓰기 전에 400으로 거부한다", async (_label, body) => {
    const response = await PUT(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-worker-availability-input" });
    expect(mocks.txSet).not.toHaveBeenCalled();
    expect(mocks.rate).not.toHaveBeenCalled();
  });

  it("활성 지원인력이 아니면 미설정으로도 바꾸지 않는다", async () => {
    mocks.txGet.mockResolvedValue({ data: () => ({ isActive: true, role: "staff", roles: ["staff"] }) });
    const response = await PUT(request({ workerId: "s1", weekly: null }));
    expect(response.status).toBe(400);
    expect(mocks.txSet).not.toHaveBeenCalled();
  });
});
