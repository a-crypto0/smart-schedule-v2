// src/domain/roster/autoRosterConstraints.test.ts
// 후보 한 건의 판정(`checkCandidate`) — 자동 생성·AI 조정이 서버 저장 판정과 같은 결론을 내는지 고정한다.
import { describe, expect, it } from "vitest";
import { buildWorkerWeeklyMinutes, checkCandidate, type Candidate, type ConstraintContext } from "@/domain/roster/autoRosterConstraints";
import { checkScheduleWrite } from "@/domain/schedule/scheduleWriteCheck";
import type { Client, Schedule, WorkerAxisShift } from "@/types";

function client(over: Partial<Client> = {}): Client {
  return { id: "c1", name: "가나다", assignedStaffIds: ["w1"], isActive: true, createdAt: "", ...over };
}

function shift(over: Partial<Schedule> = {}): Schedule {
  return {
    id: "s1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
    workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00", hours: 3,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

function axis(over: Partial<WorkerAxisShift> = {}): WorkerAxisShift {
  return { id: "a1", date: "2026-09-07", workerId: "w1", service: "활동지원", startTime: "09:00", endTime: "12:00", hours: 3, ...over };
}

function candidate(over: Partial<Candidate> = {}): Candidate {
  return {
    date: "2026-09-07", clientId: "c1", workerId: "w1", service: "활동지원",
    startTime: "13:00", endTime: "15:00", isOvernightEnd: false,
    ...over,
  };
}

function context(over: Partial<ConstraintContext> = {}): ConstraintContext {
  return {
    planned: [],
    workerAxis: [],
    clientsById: new Map([["c1", client()], ["c2", client({ id: "c2", name: "라마바" })]]),
    holidaySet: new Set(),
    monthAvailability: undefined,
    weeklyByWorker: {},
    careCoachAnnual: [],
    weeklyLimitMinutes: 52 * 60,
    ...over,
  };
}

function check(item: Candidate, ctx: ConstraintContext) {
  return checkCandidate(item, ctx, buildWorkerWeeklyMinutes(ctx.workerAxis));
}

describe("checkCandidate — 판정 고정(옮기기 전)", () => {
  it("인력 축에 있는 다른 대상자 근무와 겹치면 인력 겹침이다", () => {
    const ctx = context({ workerAxis: [axis({ startTime: "14:00", endTime: "16:00", hours: 2 })] });
    expect(check(candidate(), ctx)).toMatchObject({ ok: false, reason: "overlap-worker" });
  });

  it("같은 대상자의 다른 근무와 겹치면 대상자 겹침이다", () => {
    const ctx = context({ planned: [shift({ id: "p1", workerId: "w2", startTime: "14:00", endTime: "16:00", hours: 2 })] });
    expect(check(candidate(), ctx)).toMatchObject({ ok: false, reason: "overlap-client" });
  });

  it("대상자 축에 든 같은 근무자의 시니어 2시간 + 후보 2시간은 하루 3시간 하드 한도에 걸린다", () => {
    const ctx = context({ planned: [shift({ id: "p1", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 })] });
    expect(check(candidate({ service: "시니어" }), ctx)).toMatchObject({ ok: false, reason: "daily-limit" });
  });

  it("대상자 축에 든 활동지원 10시간 + 후보 4시간은 막지 않고 12시간 초과로 알린다", () => {
    const ctx = context({ planned: [shift({ id: "p1", startTime: "00:00", endTime: "10:00", hours: 10 })] });
    const result = check(candidate({ startTime: "13:00", endTime: "17:00" }), ctx);
    expect(result.ok).toBe(true);
    expect(result.softLimitHit).toEqual({ date: "2026-09-07", service: "활동지원", limitHours: 12, totalHours: 14 });
  });

  it("기관 서비스는 대상자 축으로 센다 — 같은 인력의 다른 대상자 데이케어는 더하지 않는다", () => {
    const other = shift({ id: "p1", clientId: "c2", service: "데이케어", startTime: "09:00", endTime: "17:00", hours: 8 });
    const result = check(candidate({ service: "데이케어", startTime: "13:00", endTime: "15:00" }), context({ planned: [other] }));
    expect(result.ok).toBe(true);
    expect(result.softLimitHit).toBeUndefined();
  });

  it("돌봄코치 연간 누계 238시간 + 후보 4시간은 연간 한도(기본 240시간)에 걸린다", () => {
    const ctx = context({ careCoachAnnual: [shift({ id: "y1", service: "돌봄코치", date: "2026-03-02", hours: 238 })] });
    expect(check(candidate({ service: "돌봄코치", startTime: "13:00", endTime: "17:00" }), ctx))
      .toMatchObject({ ok: false, reason: "annual-limit" });
    expect(check(candidate({ service: "돌봄코치", startTime: "13:00", endTime: "15:00" }), ctx)).toMatchObject({ ok: true });
  });
});

// A2-005 — 일일 한도는 서버처럼 근무자 축으로 센다: 인력 축(담당 밖 대상자)의 같은 사람 근무까지. (옛 코드에서 실패한다)
describe("checkCandidate — 일일 한도는 인력 축까지 (A2-005)", () => {
  it("인력 축에만 있는 같은 근무자의 다른 대상자 시니어 2시간 + 후보 2시간은 하드 한도에 걸린다", () => {
    const ctx = context({ workerAxis: [axis({ id: "outside", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 })] });
    expect(check(candidate({ service: "시니어" }), ctx)).toMatchObject({ ok: false, reason: "daily-limit" });
  });

  it("인력 축의 활동지원 10시간 + 후보 4시간은 12시간 초과 경고로 같은 합계를 낸다", () => {
    const ctx = context({ workerAxis: [axis({ id: "outside", startTime: "00:00", endTime: "10:00", hours: 10 })] });
    const result = check(candidate({ startTime: "13:00", endTime: "17:00" }), ctx);
    expect(result.ok).toBe(true);
    expect(result.softLimitHit).toEqual({ date: "2026-09-07", service: "활동지원", limitHours: 12, totalHours: 14 });
  });

  it("두 축에 다 있는 같은 근무는 한 번만 센다 — 시니어 1시간 + 후보 2시간 = 3시간은 통과", () => {
    const same = shift({ id: "both", clientId: "c2", service: "시니어", startTime: "09:00", endTime: "10:00", hours: 1 });
    const ctx = context({
      planned: [same],
      workerAxis: [axis({ id: "both", service: "시니어", startTime: "09:00", endTime: "10:00", hours: 1 })],
    });
    expect(check(candidate({ service: "시니어" }), ctx)).toMatchObject({ ok: true });
  });

  it("다른 근무자·다른 날의 인력 축 근무는 더하지 않는다", () => {
    const ctx = context({ workerAxis: [
      axis({ id: "other-worker", workerId: "w2", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 }),
      axis({ id: "other-day", date: "2026-09-08", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 }),
    ] });
    expect(check(candidate({ service: "시니어" }), ctx)).toMatchObject({ ok: true });
  });

  it("기관 서비스는 인력 축의 다른 대상자 근무를 더하지 않는다(대상자 축)", () => {
    const ctx = context({ workerAxis: [axis({ id: "outside", service: "데이케어", startTime: "00:00", endTime: "08:00", hours: 8 })] });
    const result = check(candidate({ service: "데이케어", startTime: "13:00", endTime: "15:00" }), ctx);
    expect(result.ok).toBe(true);
    expect(result.softLimitHit).toBeUndefined();
  });
});

// B1-006 — 돌봄코치 연간 한도는 서버와 같은 판정(연말 야간은 해마다 귀속분만). (옛 코드에서 실패한다)
describe("checkCandidate — 연말 야간 돌봄코치 (B1-006)", () => {
  const pool = [shift({ id: "y1", service: "돌봄코치", date: "2026-03-02", hours: 237 })];
  const yearEnd = candidate({ date: "2026-12-31", service: "돌봄코치", startTime: "22:00", endTime: "06:00", isOvernightEnd: true });

  it("12/31 야간은 그해 몫(자정 전)만 그해 누계에 더한다 — 실근무 전부를 더하면 서버가 받는 근무를 건너뛴다", () => {
    expect(check(yearEnd, context({ careCoachAnnual: pool }))).toMatchObject({ ok: true });
  });

  it("같은 시간이라도 해를 넘지 않으면 전부 그해에 더해 한도에 걸린다", () => {
    expect(check({ ...yearEnd, date: "2026-12-30" }, context({ careCoachAnnual: pool })))
      .toMatchObject({ ok: false, reason: "annual-limit" });
  });
});

// 같은 근무를 서버 저장 판정(checkScheduleWrite)에 넣으면 같은 결론이다 — 서버는 인력 축 근무를 진짜 대상자로 읽는다.
describe("checkCandidate — 서버 저장 판정과 같은 결론", () => {
  const worker = { role: "worker" as const, roles: ["worker" as const], isActive: true };
  function server(item: Candidate, others: Schedule[], annualPool: Schedule[] = []) {
    return checkScheduleWrite({ ...item, note: "" }, {
      editor: { uid: "admin", role: "admin" },
      client: client(),
      worker,
      others,
      coachShiftSlots: [],
      holidaySet: new Set(),
      careCoachAnnualPool: () => annualPool,
    });
  }

  it("인력 축의 다른 대상자 시니어 → 둘 다 일일 한도로 막는다", () => {
    const outside = { id: "outside", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 };
    const item = candidate({ service: "시니어" });
    expect(check(item, context({ workerAxis: [axis(outside)] }))).toMatchObject({ ok: false, reason: "daily-limit" });
    expect(server(item, [shift({ ...outside, clientId: "c2" })])).toMatchObject({ ok: false, code: "daily-limit-exceeded" });
  });

  it("인력 축의 다른 대상자 활동지원 → 같은 합계로 경고한다", () => {
    const outside = { id: "outside", startTime: "00:00", endTime: "10:00", hours: 10 };
    const item = candidate({ startTime: "13:00", endTime: "17:00" });
    const result = check(item, context({ workerAxis: [axis(outside)] }));
    const pass = server(item, [shift({ ...outside, clientId: "c2" })]);
    expect(pass.ok && pass.dailyLimitExcess).toMatchObject({ usedHours: 10, addedHours: 4 });
    expect(result.softLimitHit?.totalHours).toBe(14);
  });

  it("12/31 야간 돌봄코치 → 둘 다 통과, 하루 앞이면 둘 다 연간 한도로 막는다", () => {
    const pool = [shift({ id: "y1", service: "돌봄코치", date: "2026-03-02", hours: 237 })];
    const yearEnd = candidate({ date: "2026-12-31", service: "돌봄코치", startTime: "22:00", endTime: "06:00", isOvernightEnd: true });
    expect(check(yearEnd, context({ careCoachAnnual: pool })).ok).toBe(true);
    expect(server(yearEnd, [], pool).ok).toBe(true);
    const dayBefore = { ...yearEnd, date: "2026-12-30" };
    expect(check(dayBefore, context({ careCoachAnnual: pool }))).toMatchObject({ ok: false, reason: "annual-limit" });
    expect(server(dayBefore, [], pool)).toMatchObject({ ok: false, code: "annual-limit-exceeded" });
  });
});
