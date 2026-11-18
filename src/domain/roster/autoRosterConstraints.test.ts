// src/domain/roster/autoRosterConstraints.test.ts
// 후보 한 건의 판정(`checkCandidate`) — 자동 생성·AI 조정이 서버 저장 판정과 같은 결론을 내는지 고정한다.
import { describe, expect, it } from "vitest";
import { buildWorkerWeeklyMinutes, checkCandidate, type Candidate, type ConstraintContext } from "@/domain/roster/autoRosterConstraints";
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
