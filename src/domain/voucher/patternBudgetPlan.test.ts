// src/domain/voucher/patternBudgetPlan.test.ts
import { describe, expect, it } from "vitest";
import { buildPatternBudgetPlan, type PatternBudgetPlanInput } from "@/domain/voucher/patternBudgetPlan";
import type { Client, Pattern, Schedule, UnitPrice } from "@/types";
import { LTC_MONTHLY_LIMIT_SERVICE } from "@/domain/service/ltcMonthlyLimit";

// 2026년 6월: 월요일 = 1·8·15·22·29 (5회), 금요일 = 5·12·19·26 (4회)
// 단가표의 3등급 월 한도액 100,000원(ltcMonthlyLimit).
const LTC_LIMIT_3: UnitPrice = {
  id: "limit3", year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "3등급", minMinutes: 0, maxMinutes: 0, basePrice: 100_000,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
};

const YEAR = 2026;
const MONTH = 6;

function pattern(partial: Partial<Pattern>): Pattern {
  return {
    id: partial.id ?? "pattern-1",
    clientId: partial.clientId ?? "client-1",
    clientName: partial.clientName ?? "대상자",
    dayOfWeek: partial.dayOfWeek ?? [1],
    service: partial.service ?? "활동지원",
    workerId: partial.workerId ?? "worker-1",
    workerName: partial.workerName ?? "지원인력",
    startTime: partial.startTime ?? "09:00",
    endTime: partial.endTime ?? "12:00",
    skipHolidays: partial.skipHolidays ?? false,
    holidayPolicy: partial.holidayPolicy ?? "include",
    note: partial.note ?? "",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function client(partial: Partial<Client>): Client {
  return {
    id: partial.id ?? "client-1",
    name: partial.name ?? "대상자",
    assigneeIds: partial.assigneeIds ?? ["worker-1"],
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function schedule(partial: Partial<Schedule>): Schedule {
  return {
    id: partial.id ?? "schedule-1",
    date: partial.date ?? "2026-06-02",
    clientId: partial.clientId ?? "client-1",
    clientName: partial.clientName ?? "대상자",
    service: partial.service ?? "활동지원",
    workerId: partial.workerId ?? "worker-1",
    workerName: partial.workerName ?? "지원인력",
    startTime: partial.startTime ?? "09:00",
    endTime: partial.endTime ?? "12:00",
    hours: partial.hours ?? 3,
    note: "",
    createdBy: "admin",
    updatedBy: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function input(partial: Partial<PatternBudgetPlanInput>): PatternBudgetPlanInput {
  return {
    patterns: [],
    year: YEAR,
    month: MONTH,
    holidaySet: new Set<string>(),
    existingSchedules: [],
    clients: [],
    historySchedules: [],
    monthHolidayNames: [],
    unitPrices: [],
    ...partial,
  };
}

const day = (d: number) => `2026-06-${String(d).padStart(2, "0")}`;

describe("buildPatternBudgetPlan — 활동지원 월 배정", () => {
  it("applies dates in order until the allocation runs out and skips the rest of the month", () => {
    // 배정 10h, 월요일 3h × 5회 = 15h → 앞 3회(9h)만 들어가고 월말 2회는 배정 부족.
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({})],
      clients: [client({ serviceLimits: { 활동지원: 10 } })],
    }));

    expect(plan.perPattern[0].okDates).toEqual([day(1), day(8), day(15)]);
    expect(plan.perPattern[0].budgetSkippedDates).toEqual([day(22), day(29)]);
    expect(plan.perPattern[0].conflictDates).toEqual([]);
    expect(plan.perPattern[0].limitSkippedDates).toEqual([]);
    expect(plan.shifts).toHaveLength(3);
  });

  it("still fits a shorter shift later in the month after a longer one did not", () => {
    // 사용자 확정 규칙: 첫 초과에서 중단하지 않고 "안 맞는 날짜만" 건너뛴다.
    // 배정 10h / 월 3h(A) + 금 1h(B) → 날짜 순으로 6/15·6/22·6/29(A, 3h)만 잘리고
    // 6/19·6/26(B, 1h)는 남은 배정에 들어간다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [
        pattern({ id: "mon", dayOfWeek: [1], startTime: "09:00", endTime: "12:00" }),
        pattern({ id: "fri", dayOfWeek: [5], startTime: "09:00", endTime: "10:00" }),
      ],
      clients: [client({ serviceLimits: { 활동지원: 10 } })],
    }));

    const mon = plan.perPattern.find((entry) => entry.pattern.id === "mon")!;
    const fri = plan.perPattern.find((entry) => entry.pattern.id === "fri")!;
    expect(mon.okDates).toEqual([day(1), day(8)]);
    expect(mon.budgetSkippedDates).toEqual([day(15), day(22), day(29)]);
    expect(fri.okDates).toEqual([day(5), day(12), day(19), day(26)]);
    expect(fri.budgetSkippedDates).toEqual([]);
  });

  it("walks candidates in date order across patterns, not one pattern at a time", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [
        pattern({ id: "fri", dayOfWeek: [5], startTime: "09:00", endTime: "10:00" }),
        pattern({ id: "mon", dayOfWeek: [1], startTime: "09:00", endTime: "10:00" }),
      ],
      clients: [client({ serviceLimits: { 활동지원: 100 } })],
    }));

    expect(plan.shifts.map((shift) => shift.date)).toEqual([
      day(1), day(5), day(8), day(12), day(15), day(19), day(22), day(26), day(29),
    ]);
  });

  it("counts schedules already saved this month against the allocation", () => {
    // 배정 10h 중 8h가 이미 저장돼 있으면 남은 2h로는 3h 근무가 하나도 안 들어간다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({})],
      clients: [client({ serviceLimits: { 활동지원: 10 } })],
      existingSchedules: [
        schedule({ id: "existing", date: day(3), startTime: "09:00", endTime: "17:00", hours: 8 }),
      ],
    }));

    expect(plan.perPattern[0].okDates).toEqual([]);
    expect(plan.perPattern[0].budgetSkippedDates).toHaveLength(5);
  });

  it("spends 가산 out of the allocation too (활동지원 배정은 실근무 + 가산)", () => {
    // 일요일 활동지원 3h → 실근무 3h + 가산 1.5h = 배정 4.5h 소비.
    // 배정 9h면 2회만 들어간다(가산을 안 세면 3회가 됐을 것이다).
    const sundays = buildPatternBudgetPlan(input({
      patterns: [pattern({ dayOfWeek: [0] })], // 6/7·14·21·28
      clients: [client({ serviceLimits: { 활동지원: 9 } })],
    }));

    expect(sundays.perPattern[0].okDates).toEqual([day(7), day(14)]);
    expect(sundays.perPattern[0].budgetSkippedDates).toEqual([day(21), day(28)]);
  });

  it("does not check the allocation when the client has no limit configured", () => {
    // "한도를 모른다"와 "한도가 0이다"는 다르다 — 미설정이면 종전처럼 전부 생성한다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({})],
      clients: [client({})],
    }));

    expect(plan.perPattern[0].okDates).toHaveLength(5);
    expect(plan.perPattern[0].budgetSkippedDates).toEqual([]);
    expect(plan.budgets).toEqual([]);
  });

  it("reports the allocation it consumed so the panel can show 적용 후 잔여", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({})],
      clients: [client({ serviceLimits: { 활동지원: 10 } })],
    }));

    expect(plan.budgets).toEqual([
      {
        clientId: "client-1",
        clientName: "대상자",
        kind: "activity",
        label: "활동지원",
        unit: "hours",
        remainingBefore: 10,
        remainingAfter: 1,
      },
    ]);
  });
});

describe("buildPatternBudgetPlan — 하드 한도는 전체 취소가 아니라 그 날짜만", () => {
  it("skips only the offending date when 시니어 exceeds the 3h daily limit", () => {
    // 예전에는 throw로 배치 전체가 취소됐다. 4h 시니어 근무는 매주 걸리지만 나머지는 살린다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [
        pattern({ id: "senior", service: "시니어", dayOfWeek: [1], startTime: "09:00", endTime: "13:00" }),
        pattern({ id: "support", service: "활동지원", dayOfWeek: [5], startTime: "09:00", endTime: "12:00" }),
      ],
      clients: [client({})],
    }));

    const senior = plan.perPattern.find((entry) => entry.pattern.id === "senior")!;
    const support = plan.perPattern.find((entry) => entry.pattern.id === "support")!;
    expect(senior.okDates).toEqual([]);
    expect(senior.limitSkippedDates).toEqual([day(1), day(8), day(15), day(22), day(29)]);
    // 다른 패턴은 그대로 적용된다 — 이게 예전 throw와의 차이다.
    expect(support.okDates).toEqual([day(5), day(12), day(19), day(26)]);
  });

  it("accumulates same-day 시니어 hours within the batch before applying the daily limit", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [
        pattern({ id: "am", service: "시니어", dayOfWeek: [1], startTime: "09:00", endTime: "11:00" }),
        pattern({ id: "pm", service: "시니어", dayOfWeek: [1], startTime: "11:30", endTime: "13:30" }),
      ],
      clients: [client({})],
    }));

    const am = plan.perPattern.find((entry) => entry.pattern.id === "am")!;
    const pm = plan.perPattern.find((entry) => entry.pattern.id === "pm")!;
    expect(am.okDates).toHaveLength(5);
    // 2h + 2h = 4h > 3h → 오후 건만 매주 건너뛴다.
    expect(pm.limitSkippedDates).toHaveLength(5);
  });

  it("skips 돌봄코치 dates past the annual limit even when the client has no limit configured", () => {
    // 한도 미설정 대상자도 서버는 240h로 막는다 — 배정(computeVouchers)은 이 경우 없으므로
    // 연간 검사를 따로 유지해야 배치 전체가 서버에서 409로 취소되지 않는다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({ service: "돌봄코치", startTime: "09:00", endTime: "13:00" })],
      clients: [client({})],
      careCoachAnnualSchedules: [
        schedule({ id: "prior", service: "돌봄코치", date: "2026-01-05", hours: 238 }),
      ],
    }));

    expect(plan.perPattern[0].okDates).toEqual([]);
    expect(plan.perPattern[0].limitSkippedDates).toHaveLength(5);
  });

  it("stops 돌봄코치 at its own annual limit and counts shifts created earlier in the batch", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({ service: "돌봄코치", startTime: "09:00", endTime: "13:00" })],
      // raw 4h − 휴게 30분 = 실근무 3.5h. 한도 5h면 1회만 들어간다.
      clients: [client({ careCoachAnnualLimit: 5 })],
    }));

    expect(plan.perPattern[0].okDates).toEqual([day(1)]);
    expect(plan.perPattern[0].okDates).toHaveLength(1);
  });

  it("counts a mid-year overnight 돌봄코치 shift entirely in that year", () => {
    // 22:00~06:00 야간은 해를 넘지 않으므로 실근무 전부가 그 해 누계에 들어간다(3-2 고정).
    const overnight = { ...pattern({ service: "돌봄코치", startTime: "22:00", endTime: "06:00" }), isOvernightEnd: true };
    const plan = buildPatternBudgetPlan(input({
      patterns: [overnight],
      clients: [client({})],
      careCoachAnnualSchedules: [schedule({ id: "prior", service: "돌봄코치", date: "2026-01-05", hours: 234 })],
    }));

    expect(plan.perPattern[0].okDates).toEqual([]);
    expect(plan.perPattern[0].limitSkippedDates).toHaveLength(5);
  });

  it("adds only this year's share of a 12/31 overnight 돌봄코치 shift, like the server (B1-006)", () => {
    // 2026-12: 목요일 = 3·10·17·24·31. 22:00~06:00 야간 — 12/31만 해를 넘는다. 누계 230h에 12/3(7h)이 들어가면 237h.
    // 10·17·24일은 실근무 전부(7h)라 240h를 넘는다. 12/31은 그해 몫(자정 전)만 더해 서버가 받는다 —
    // 옛 계획은 실근무 전부를 그해에 더해 이 날도 건너뛰었다. (옛 코드에서 실패한다)
    const overnight = {
      ...pattern({ service: "돌봄코치", dayOfWeek: [4], startTime: "22:00", endTime: "06:00" }),
      isOvernightEnd: true,
    };
    const plan = buildPatternBudgetPlan(input({
      month: 12,
      patterns: [overnight],
      clients: [client({})],
      careCoachAnnualSchedules: [schedule({ id: "prior", service: "돌봄코치", date: "2026-01-05", hours: 230 })],
    }));

    expect(plan.perPattern[0].okDates).toEqual(["2026-12-03", "2026-12-31"]);
    expect(plan.perPattern[0].limitSkippedDates).toEqual(["2026-12-10", "2026-12-17", "2026-12-24"]);
  });
});

describe("buildPatternBudgetPlan — 겹침·금액 바우처", () => {
  it("rejects later selected patterns that collide with schedules accepted in the same batch", () => {
    // patternApply.test.ts의 테스트 전용 buildPatternBatchPlan이 지키던 단언을 운영 함수로 옮겼다(B2-008):
    // 같은 지원인력의 두 패턴 — 앞 패턴이 이번 배치에서 받은 날짜와 뒤 패턴이 겹치면 뒤 패턴 날짜를 건너뛴다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [
        pattern({ id: "pattern-1", clientId: "client-1", workerId: "worker-1" }),
        pattern({ id: "pattern-2", clientId: "client-2", workerId: "worker-1" }),
      ],
      clients: [client({ id: "client-1" }), client({ id: "client-2" })],
    }));

    expect(plan.perPattern[0].okDates).toContain(day(1));
    expect(plan.perPattern[1].okDates).toEqual([]);
    expect(plan.perPattern[1].conflictDates).toEqual([day(1), day(8), day(15), day(22), day(29)]);
  });

  it("keeps skipping conflicts as before instead of failing the batch", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({})],
      clients: [client({ serviceLimits: { 활동지원: 100 } })],
      existingSchedules: [schedule({ id: "blocking", date: day(8), startTime: "10:00", endTime: "11:00" })],
    }));

    expect(plan.perPattern[0].conflictDates).toEqual([day(8)]);
    expect(plan.perPattern[0].okDates).toEqual([day(1), day(15), day(22), day(29)]);
  });

  it("spends the 장기요양 monthly amount in won and cuts the month-end visits", () => {
    const unitPrices: UnitPrice[] = [{
      id: "p1", year: YEAR, service: "방문요양", grade: "공통",
      minMinutes: 0, maxMinutes: 600, basePrice: 30_000,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    }, LTC_LIMIT_3];
    // 한도(단가표의 3등급 월 한도액) 100,000원 / 방문당 30,000원 → 3회만 들어간다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({ service: "방문요양" })],
      clients: [client({ longTermCareGrade: "3등급" })],
      unitPrices,
    }));

    expect(plan.perPattern[0].okDates).toEqual([day(1), day(8), day(15)]);
    expect(plan.perPattern[0].budgetSkippedDates).toEqual([day(22), day(29)]);
    expect(plan.budgets[0]).toMatchObject({ unit: "won", remainingBefore: 100_000, remainingAfter: 10_000 });
  });

  it("does not block LTC dates when no unit price is configured (cost is unknown, not zero)", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({ service: "방문요양" })],
      clients: [client({ longTermCareGrade: "3등급" })],
      unitPrices: [LTC_LIMIT_3],
    }));

    expect(plan.perPattern[0].okDates).toHaveLength(5);
    expect(plan.perPattern[0].budgetSkippedDates).toEqual([]);
  });

  it("keeps every selected pattern in the result even when it produced no dates", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [
        pattern({ id: "mon", dayOfWeek: [1] }),
        // 6월에 없는 요일은 없지만, 공휴일만 적용(only) 정책이면 후보가 0이 된다.
        pattern({ id: "holiday-only", dayOfWeek: [1], holidayPolicy: "only" }),
      ],
      clients: [client({})],
    }));

    expect(plan.perPattern.map((entry) => entry.pattern.id)).toEqual(["mon", "holiday-only"]);
    expect(plan.perPattern[1].okDates).toEqual([]);
  });
});

describe("buildPatternBudgetPlan — 소프트 일일 한도는 경고만", () => {
  it("still applies the date but reports the 활동지원 12h overrun", () => {
    // 같은 날 8h가 이미 있고 패턴이 11h를 더한다 → 19h. 막지 않고 알린다.
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({ dayOfWeek: [1], startTime: "09:00", endTime: "20:00" })],
      clients: [client({ serviceLimits: { 활동지원: 200 } })],
      existingSchedules: [
        schedule({ id: "night", date: day(1), startTime: "00:00", endTime: "08:00", hours: 8 }),
      ],
    }));

    expect(plan.perPattern[0].okDates).toContain(day(1));
    expect(plan.softLimitHits).toContainEqual({
      date: day(1), service: "활동지원", limitHours: 12, totalHours: 19,
    });
  });

  it("reports nothing when every day stays inside the soft limit", () => {
    const plan = buildPatternBudgetPlan(input({
      patterns: [pattern({ dayOfWeek: [1] })],
      clients: [client({ serviceLimits: { 활동지원: 200 } })],
    }));

    expect(plan.perPattern[0].okDates.length).toBeGreaterThan(0);
    expect(plan.softLimitHits).toEqual([]);
  });
});
