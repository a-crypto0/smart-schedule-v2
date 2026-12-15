// src/domain/schedule/scheduleWriteCheck.test.ts
// 근무 저장 판정(정본) — 코드·세부·순서와 같은 요청의 앞 항목 처리. 라우트로 도는 같은 표는 `server/routes/schedules.saveRules.test.ts`,
// 옛 라우트 루프 사본과의 무작위 대조는 `scheduleWriteCheck.equivalence.test.ts`.
import { describe, expect, it } from "vitest";
import {
  checkScheduleWrite,
  checkScheduleWriteBatch,
  isSchedulableClient,
  type ScheduleWriteCheckContext,
} from "@/domain/schedule/scheduleWriteCheck";
import { calcWork } from "@/domain/schedule/workCalculation";
import type { Client, Schedule, ScheduleWriteInput } from "@/types";

const client = (id: string, over: Partial<Client> = {}): Client => ({
  id, name: `대상자-${id}`, assigneeIds: ["w1", "w2", "w3", "staff-1"], isActive: true, createdAt: "", ...over,
});
const WORKER = { role: "worker" as const, roles: ["worker" as const], isActive: true };

const input = (over: Partial<ScheduleWriteInput> = {}): ScheduleWriteInput => ({
  clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00", note: "", ...over,
});

let serial = 0;
/** 저장돼 있는 근무 — 시간은 계산식 그대로. */
function saved(over: Partial<Schedule> = {}): Schedule {
  const base = { ...input(), id: `s${++serial}`, ...over };
  const work = calcWork({ ...base, isOvernightEnd: base.isOvernightEnd ?? false }, new Set());
  return {
    clientName: "대상자", workerName: "인력", hours: work.effectiveHours, createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...base,
  } as Schedule;
}

function context(over: Partial<ScheduleWriteCheckContext> = {}): ScheduleWriteCheckContext {
  return {
    editor: { uid: "admin-1", role: "admin" },
    client: client("c1"),
    worker: WORKER,
    others: [],
    coachShiftSlots: [],
    holidaySet: new Set(),
    careCoachAnnualPool: () => [],
    ...over,
  };
}

describe("checkScheduleWrite — 판정 하나하나", () => {
  it("통과하면 대상자·계산값·경고 여부를 준다", () => {
    const result = checkScheduleWrite(input({ startTime: "22:00", endTime: "02:00", isOvernightEnd: true }), context());
    expect(result).toMatchObject({ ok: true, client: { id: "c1" }, hasWarning: false, work: { effectiveHours: 4 } });
  });

  it.each([
    ["없는 대상자", { client: undefined }],
    ["비활성 대상자", { client: client("c1", { isActive: false }) }],
  ])("대상자: %s → inactive-client", (_name, over) => {
    expect(checkScheduleWrite(input(), context(over))).toEqual({ ok: false, code: "inactive-client", details: { clientId: "c1" } });
  });

  it.each([
    ["worker-missing", input(), { worker: undefined }],
    ["not-worker", input(), { worker: { role: "coach" as const, roles: ["coach" as const], isActive: true } }],
    ["worker-inactive", input(), { worker: { ...WORKER, isActive: false } }],
    ["not-assigned", input({ workerId: "w9" }), {}],
  ])("인력: %s → invalid-assignment", (reason, item, over) => {
    expect(checkScheduleWrite(item, context(over))).toEqual({
      ok: false, code: "invalid-assignment", details: { workerId: item.workerId, reason },
    });
  });

  it("겸직(주거코치 + 지원인력)은 지원인력 역할로 통과한다", () => {
    const worker = { role: "coach" as const, roles: ["coach" as const, "worker" as const], isActive: true };
    expect(checkScheduleWrite(input(), context({ worker })).ok).toBe(true);
  });

  it("공백은 인력 문서·담당을 보지 않는다", () => {
    expect(checkScheduleWrite(input({ workerId: "vacant" }), context({ worker: undefined })).ok).toBe(true);
  });

  it("staff는 저장할 대상자와 (수정이면) 수정 전 대상자를 모두 담당해야 한다", () => {
    const staff = { editor: { uid: "staff-1", role: "staff" as const } };
    const outside = client("c3", { assigneeIds: ["w1"] });
    expect(checkScheduleWrite(input({ clientId: "c3" }), context({ ...staff, client: outside }))).toEqual({
      ok: false, code: "unassigned-client", details: { clientId: "c3" },
    });
    expect(checkScheduleWrite(input(), context({ ...staff, previous: { clientId: "c3", client: outside } }))).toEqual({
      ok: false, code: "unassigned-client", details: { clientId: "c3" },
    });
    expect(checkScheduleWrite(input(), context({ ...staff, previous: { clientId: "c1", client: client("c1") } })).ok).toBe(true);
    // admin은 담당을 보지 않는다.
    expect(checkScheduleWrite(input({ clientId: "c3" }), context({ client: outside })).ok).toBe(true);
  });

  // 사용자 결정 2026-11-25 — 사회복지사에게 지운(비활성) 대상자는 없는 대상자다. 담당이던 대상자의 근무를 담당 대상자로 옮겨도 없는 대상자와 같은
  // 답이다. 범위 밖(담당 아님·문서 없음)은 지웠는지와 무관하게 `unassigned-client`(설계 D3-05). 관리자는 옮긴다.
  it.each([
    ["지운 담당 대상자", client("c5", { isActive: false }), "client-not-found"],
    ["지운 대상자(담당 밖)", client("c5", { isActive: false, assigneeIds: ["w1"] }), "unassigned-client"],
    ["문서 없는 대상자", undefined, "unassigned-client"],
  ] as const)("staff — 수정 전 대상자가 %s면 %s", (_label, previousClient, code) => {
    const staff = { editor: { uid: "staff-1", role: "staff" as const } };
    expect(checkScheduleWrite(input(), context({ ...staff, previous: { clientId: "c5", client: previousClient } }))).toEqual({
      ok: false, code, details: { clientId: "c5" },
    });
    expect(checkScheduleWrite(input(), context({ previous: { clientId: "c5", client: previousClient } })).ok).toBe(true);
  });

  it("staff — 범위(담당)를 대상자 활성·인력 배정보다 먼저 본다: 범위 밖이면 늘 unassigned-client(설계 D3-05)", () => {
    const staff = { editor: { uid: "staff-1", role: "staff" as const } };
    const outsideGone = client("c3", { isActive: false, assigneeIds: ["w1"] });
    expect(checkScheduleWrite(input({ clientId: "c3" }), context({ ...staff, client: outsideGone })))
      .toMatchObject({ code: "unassigned-client", details: { clientId: "c3" } });
    expect(checkScheduleWrite(input({ clientId: "c9" }), context({ ...staff, client: undefined })))
      .toMatchObject({ code: "unassigned-client", details: { clientId: "c9" } });
    // 인력이 담당이 아니어도(배정 불가) 범위 밖이면 그 사실을 알려 주지 않는다.
    const outside = client("c3", { assigneeIds: ["w9"] });
    expect(checkScheduleWrite(input({ clientId: "c3" }), context({ ...staff, client: outside })))
      .toMatchObject({ code: "unassigned-client" });
    // 관리자는 예전 순서 그대로 — 지운 대상자 먼저.
    expect(checkScheduleWrite(input({ clientId: "c3" }), context({ client: outsideGone }))).toMatchObject({ code: "inactive-client" });
    // 수정 전 대상자가 범위 밖이면 저장할 대상자가 지워졌어도 unassigned-client.
    const gone = client("c5", { isActive: false });
    expect(checkScheduleWrite(input({ clientId: "c5" }), context({ ...staff, client: gone, previous: { clientId: "c3", client: outside } })))
      .toMatchObject({ code: "unassigned-client", details: { clientId: "c3" } });
  });

  it("staff — 저장할 대상자가 담당 밖이면 수정 전 대상자보다 먼저 unassigned-client, 저장할 대상자가 지워졌으면 누구나 inactive-client", () => {
    const staff = { editor: { uid: "staff-1", role: "staff" as const } };
    const gone = { clientId: "c5", client: client("c5", { isActive: false }) };
    expect(checkScheduleWrite(input({ clientId: "c3" }), context({ ...staff, client: client("c3", { assigneeIds: ["w1"] }), previous: gone })))
      .toMatchObject({ code: "unassigned-client", details: { clientId: "c3" } });
    expect(checkScheduleWrite(input({ clientId: "c5" }), context({ ...staff, client: gone.client, previous: gone })))
      .toMatchObject({ code: "inactive-client" });
  });

  it("인력 축 겹침 — 다른 근무와 본인의 주거코치 근무, 공백은 보지 않는다", () => {
    const other = saved({ clientId: "c2", startTime: "10:00", endTime: "12:00" });
    expect(checkScheduleWrite(input(), context({ others: [other] }))).toMatchObject({
      ok: false, code: "schedule-overlap", details: { axis: "worker" },
    });
    const coachShift = { date: "2026-12-30", startTime: "08:00", endTime: "10:00", workerId: "w1", clientId: "house-coach", id: "coach:x" };
    expect(checkScheduleWrite(input(), context({ coachShiftSlots: [coachShift] }))).toMatchObject({
      code: "schedule-overlap", details: { axis: "worker", message: "지원인력이 08:00~10:00에 이미 배정되어 있습니다." },
    });
    expect(checkScheduleWrite(input({ workerId: "vacant" }), context({ others: [{ ...other, workerId: "vacant" }] })).ok).toBe(true);
  });

  it("대상자 축 — 2인 지원은 둘 다 표시, 같은 순간 3명째는 정원 초과, 인력 축이 먼저", () => {
    const first = saved({ pairSupport: true });
    const second = saved({ workerId: "w2", pairSupport: true });
    expect(checkScheduleWrite(input({ workerId: "w2", pairSupport: true }), context({ others: [first] })).ok).toBe(true);
    expect(checkScheduleWrite(input({ workerId: "w2", pairSupport: true }), context({ others: [{ ...first, pairSupport: undefined }] })))
      .toMatchObject({ code: "schedule-overlap", details: { axis: "client" } });
    expect(checkScheduleWrite(input({ workerId: "w3", pairSupport: true, startTime: "10:00", endTime: "12:00" }), context({ others: [first, second] })))
      .toMatchObject({ code: "pair-support-capacity-exceeded" });
    const w3Elsewhere = saved({ workerId: "w3", clientId: "c2" });
    expect(checkScheduleWrite(input({ workerId: "w3", pairSupport: true }), context({ others: [first, second, w3Elsewhere] })))
      .toMatchObject({ code: "schedule-overlap", details: { axis: "worker" } });
  });

  it("수정하는 근무 자신(같은 id)과는 겹치지 않는다", () => {
    const self = saved({ id: "e1" });
    expect(checkScheduleWrite(input({ id: "e1", startTime: "10:00", endTime: "12:00" }), context({ others: [self] })).ok).toBe(true);
  });

  it("기관 서비스는 한 인력이 여러 대상자를 동시에 — 일일 한도는 대상자 축", () => {
    const dayCare = saved({ service: "데이케어", startTime: "08:00", endTime: "14:00" });
    const otherClient = { ...dayCare, clientId: "c2" };
    expect(checkScheduleWrite(input({ service: "데이케어", startTime: "14:00", endTime: "17:00", workerId: "w2" }), context({ others: [dayCare] })))
      .toMatchObject({ ok: true, hasWarning: true });
    expect(checkScheduleWrite(input({ service: "데이케어", startTime: "08:00", endTime: "14:00" }), context({ others: [otherClient] })))
      .toMatchObject({ ok: true, hasWarning: false });
  });

  it("일일 한도 — 시니어만 저장을 막고 세부에 합을 싣는다, 공백은 건너뛴다", () => {
    const senior = saved({ service: "시니어", clientId: "c2" });
    expect(checkScheduleWrite(input({ service: "시니어", startTime: "13:00", endTime: "15:00" }), context({ others: [senior] }))).toEqual({
      ok: false, code: "daily-limit-exceeded", details: { limitHours: 3, usedHours: 2, addedHours: 2 },
    });
    expect(checkScheduleWrite(
      input({ workerId: "vacant", service: "시니어", startTime: "13:00", endTime: "15:00" }),
      context({ others: [{ ...senior, workerId: "vacant" }] }),
    ).ok).toBe(true);
    const long = saved({ startTime: "00:00", endTime: "10:00", clientId: "c2" });
    expect(checkScheduleWrite(input({ startTime: "13:00", endTime: "16:00" }), context({ others: [long] })))
      .toMatchObject({ ok: true, hasWarning: true, dailyLimitExcess: { limitHours: 12, usedHours: 10, addedHours: 3, hard: false } });
    expect(checkScheduleWrite(input(), context())).toMatchObject({ ok: true, hasWarning: false, dailyLimitExcess: null });
  });

  it("돌봄코치 연간 한도 — 형식 오류, 해마다 귀속분으로 판정", () => {
    const careCoach = input({ service: "돌봄코치", date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true });
    expect(checkScheduleWrite(careCoach, context({ client: client("c1", { careCoachAnnualLimit: -1 }) }))).toEqual({
      ok: false, code: "invalid-client-limit", details: { clientId: "c1" },
    });
    // 22:00~02:00은 시행일(2026-12-01) 뒤 시작한 정확히 4시간이라 휴게 0(D6-12) — 해마다 2시간씩 귀속된다.
    const nextYear = saved({ service: "돌봄코치", date: "2027-01-02" });
    const pools: Record<string, Schedule[]> = { 2026: [], 2027: [nextYear] };
    expect(checkScheduleWrite(careCoach, context({
      client: client("c1", { careCoachAnnualLimit: 3 }),
      careCoachAnnualPool: (year) => pools[year] ?? [],
    }))).toEqual({
      ok: false, code: "annual-limit-exceeded",
      details: { year: "2027", usedHours: 2, addedHours: 2, remainingHours: 1, limitHours: 3 },
    });
    expect(checkScheduleWrite(careCoach, context({
      client: client("c1", { careCoachAnnualLimit: 4 }),
      careCoachAnnualPool: (year) => pools[year] ?? [],
    })).ok).toBe(true);
  });

  it("화면이 그 해 누계를 읽지 않았으면(풀 null) 넘침은 보지 않고 한도 값 형식만 본다 — 서버는 늘 풀을 준다", () => {
    const careCoach = input({ service: "돌봄코치", startTime: "09:00", endTime: "13:00" });
    expect(checkScheduleWrite(careCoach, context({
      client: client("c1", { careCoachAnnualLimit: 1 }), careCoachAnnualPool: () => null,
    })).ok).toBe(true);
    expect(checkScheduleWrite(careCoach, context({
      client: client("c1", { careCoachAnnualLimit: -1 }), careCoachAnnualPool: () => null,
    }))).toMatchObject({ ok: false, code: "invalid-client-limit" });
  });

  it("돌봄코치가 아니면 연간 한도 형식을 보지 않는다", () => {
    expect(checkScheduleWrite(input(), context({ client: client("c1", { careCoachAnnualLimit: "x" as unknown as number }) })).ok).toBe(true);
  });

  it("isSchedulableClient — 활성 문서만", () => {
    expect(isSchedulableClient(client("c1"))).toBe(true);
    expect(isSchedulableClient(client("c1", { isActive: false }))).toBe(false);
    expect(isSchedulableClient(undefined)).toBe(false);
  });
});

describe("checkScheduleWriteBatch — 같은 요청의 항목을 순서대로", () => {
  const batchContext = (schedules: Schedule[], over: Partial<Parameters<typeof checkScheduleWriteBatch>[1]> = {}) => ({
    editor: { uid: "admin-1", role: "admin" as const },
    clients: new Map([["c1", client("c1", { careCoachAnnualLimit: 3 })], ["c2", client("c2")]]),
    workers: new Map([["w1", WORKER], ["w2", WORKER]]),
    existingById: new Map(schedules.map((schedule) => [schedule.id, schedule])),
    schedules,
    coachShiftSlots: [],
    holidaySet: new Set<string>(),
    careCoachAnnualPool: () => [],
    ...over,
  });
  const toPlanned = (item: ScheduleWriteInput, pass: { work: { effectiveHours: number } }, index: number): Schedule =>
    saved({ ...item, id: item.id ?? `new${index}`, hours: pass.work.effectiveHours });

  it("통과한 항목이 다음 항목의 풀에 들어가고, 실패하면 그 순번과 코드를 준다", () => {
    const calls: number[] = [];
    const result = checkScheduleWriteBatch(
      [input(), input({ clientId: "c2" }), input({ startTime: "13:00", endTime: "15:00" })],
      batchContext([]),
      (item, pass, index) => { calls.push(index); return toPlanned(item, pass, index); },
    );
    expect(result).toMatchObject({ ok: false, code: "schedule-overlap", index: 1, details: { axis: "worker" } });
    expect(calls).toEqual([0]);
  });

  it("고치는 근무는 그 항목 차례에 풀에서 빠진다 — 옮기는 근무를 먼저 보내야 옛 자리와 겹치지 않는다", () => {
    const e1 = saved({ id: "e1" });
    const move = input({ id: "e1", startTime: "13:00", endTime: "15:00" });
    expect(checkScheduleWriteBatch([input({ clientId: "c2" }), move], batchContext([e1]), toPlanned)).toMatchObject({ ok: false, index: 0 });
    const result = checkScheduleWriteBatch([move, input({ clientId: "c2" })], batchContext([e1]), toPlanned);
    expect(result.ok && result.planned.map((schedule) => [schedule.id, schedule.startTime])).toEqual([["e1", "13:00"], ["new1", "09:00"]]);
  });

  it("2인 지원 — 짝의 표시 추가를 먼저 보내면 함께 저장된다", () => {
    const e1 = saved({ id: "e1" });
    const flag = input({ id: "e1", pairSupport: true });
    const partner = input({ workerId: "w2", pairSupport: true });
    expect(checkScheduleWriteBatch([flag, partner], batchContext([e1]), toPlanned).ok).toBe(true);
    expect(checkScheduleWriteBatch([partner, flag], batchContext([e1]), toPlanned)).toMatchObject({ ok: false, code: "schedule-overlap", index: 0 });
  });

  it("돌봄코치 — 앞서 통과한 근무를 그 해 풀에 더하고, 받은 풀은 바꾸지 않는다", () => {
    const pool: Schedule[] = [];
    const items = [
      input({ service: "돌봄코치", date: "2026-12-29" }),
      input({ service: "돌봄코치", workerId: "w2" }),
    ];
    const result = checkScheduleWriteBatch(items, batchContext([], { careCoachAnnualPool: () => pool }), toPlanned);
    expect(result).toMatchObject({ ok: false, code: "annual-limit-exceeded", index: 1, details: { year: "2026", usedHours: 2 } });
    expect(pool).toEqual([]);
  });
});
