// src/domain/client/clientMonthSummary.test.ts
// 현황 패널이 보여주는 배정·사용·잔여 규칙. 예전에는 .tsx의 useMemo 안이라 테스트가 없었다.
import { describe, expect, it } from "vitest";
import { buildClientMonthSummaries, type ClientMonthSummaryInput } from "@/domain/client/clientMonthSummary";
import { groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import type { Client, Schedule } from "@/types";

const client = (over: Partial<Client> = {}): Client => ({
  id: "client-1",
  name: "대상자 1",
  assignedStaffIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: "s-1",
  date: "2026-08-10",
  clientId: "client-1",
  clientName: "대상자 1",
  service: "활동지원",
  workerId: "worker-1",
  workerName: "인력 1",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-08-10T00:00:00.000Z",
  updatedAt: "2026-08-10T00:00:00.000Z",
  ...over,
});

/** 기본 입력 — 필요한 축만 케이스별로 덮어쓴다. */
function input(over: Partial<ClientMonthSummaryInput> = {}): ClientMonthSummaryInput {
  const clients = over.clients ?? [client()];
  const monthSchedules = over.monthStartSchedules ?? [schedule()];
  return {
    clients,
    schedulesByClient: over.schedulesByClient ?? groupSchedulesByClient(monthSchedules),
    monthStartSchedules: monthSchedules,
    historicalSchedules: [],
    year: 2026,
    month: 8,
    monthPrefix: "2026-08-",
    holidaySet: new Set(),
    unitPrices: [],
    isHolidaySeasonMonth: false,
    ...over,
  };
}

/** summaries에서 특정 대상자의 특정 서비스 행을 꺼낸다. */
function row(summaries: ReturnType<typeof buildClientMonthSummaries>, service: string, clientId = "client-1") {
  const summary = summaries.find((s) => s.client.id === clientId);
  return summary?.services.find((r) => r.service === service);
}

describe("buildClientMonthSummaries", () => {
  it("skips clients with no schedules and sorts by used hours", () => {
    const busy = client({ id: "busy", name: "많이 쓴 대상자" });
    const light = client({ id: "light", name: "적게 쓴 대상자" });
    const idle = client({ id: "idle", name: "근무 없는 대상자" });
    const schedules = [
      schedule({ id: "a", clientId: "busy", hours: 5, startTime: "09:00", endTime: "14:00" }),
      schedule({ id: "b", clientId: "light", hours: 1, startTime: "09:00", endTime: "10:00" }),
    ];

    const summaries = buildClientMonthSummaries(input({
      clients: [light, idle, busy],
      monthStartSchedules: schedules,
    }));

    expect(summaries.map((s) => s.client.id)).toEqual(["busy", "light"]); // idle 제외 + 사용량 내림차순
  });

  it("deducts 주간활동 확장형 hours from the 활동지원 monthly limit", () => {
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ serviceLimits: { 활동지원: 40 }, 주간활동ExtendedHours: 6 })],
    }));

    const 활동지원 = row(summaries, "활동지원");
    expect(활동지원?.extendedDeduction).toBe(6);
    expect(활동지원?.limitHours).toBe(34);       // 40 − 6
    expect(활동지원?.effectiveLimitHours).toBe(34); // 이월·명절 추가 없음
  });

  it("adds the 서울시 명절 extra only in a 명절 month", () => {
    const 대상자 = client({ serviceLimits: { 활동지원: 40 }, 활동지원명절추가시간: 8 });

    const 평월 = buildClientMonthSummaries(input({ clients: [대상자], isHolidaySeasonMonth: false }));
    const 명절달 = buildClientMonthSummaries(input({ clients: [대상자], isHolidaySeasonMonth: true }));

    expect(row(평월, "활동지원")?.holidayBonusHours).toBe(0);
    expect(row(평월, "활동지원")?.effectiveLimitHours).toBe(40);
    expect(row(명절달, "활동지원")?.holidayBonusHours).toBe(8);
    expect(row(명절달, "활동지원")?.effectiveLimitHours).toBe(48); // 한도에 더해지되 이월은 없다
  });

  it("counts 시니어 in sessions and subtracts weekday holidays from the session limit", () => {
    // 2026-08-17(월)은 공휴일이지만 근무가 없다 → 회차를 소진한 것으로 보고 한도에서 1 차감.
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ 시니어SessionLimit: 20 })],
      monthStartSchedules: [
        schedule({ id: "sn-1", service: "시니어", date: "2026-08-10" }),
        schedule({ id: "sn-2", service: "시니어", date: "2026-08-11" }),
      ],
      holidaySet: new Set(["2026-08-17"]),
    }));

    const 시니어 = row(summaries, "시니어");
    expect(시니어?.usedHours).toBe(2);   // 시간이 아니라 회차
    expect(시니어?.limitHours).toBe(19); // 20 − 평일 공휴일 1
  });

  it("uses the edited serviceLimits.시니어 as the session limit (A2-004)", () => {
    // 편집 화면은 serviceLimits.시니어에 쓴다. 옛 필드만 읽던 시절에는 늘 20회였다.
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ serviceLimits: { 시니어: 15 }, 시니어SessionLimit: 20 })],
      monthStartSchedules: [schedule({ id: "sn-1", service: "시니어", date: "2026-08-10" })],
      holidaySet: new Set(["2026-08-17"]),
    }));

    expect(row(summaries, "시니어")?.limitHours).toBe(14); // 15 − 평일 공휴일 1
  });

  it("excludes the 시니어 holiday auto-count row from actual usage", () => {
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ 시니어SessionLimit: 20 })],
      monthStartSchedules: [
        schedule({ id: "sn-1", service: "시니어" }),
        schedule({ id: "sn-auto", service: "시니어", date: "2026-08-17", isPublicHolidaySession: true }),
      ],
      holidaySet: new Set(["2026-08-17"]),
    }));

    // 회차 집계는 자동 카운트 행도 1회차로 센다(getSeniorSessionCount의 계약).
    expect(row(summaries, "시니어")?.usedHours).toBe(2);
    // ⚠ 현재 동작: 대상자 카드 머리글의 totalUsed는 자동 카운트 행의 hours까지 더한다
    // (서비스 행은 제외하는데 합계만 포함 — 기존 불일치). 리팩토링에서 동작을 바꾸지 않고
    // 여기에 고정해 둔다. 자동 카운트 행을 쓰는 코드는 전부 이 행을 제외하므로 후속 정리 대상.
    expect(summaries[0].totalUsed).toBe(6);
  });

  it("projects next month carryover from the remaining balance, but never in December", () => {
    // 이월 시작월을 대상 월로 두어 과거 미사용 누적(calcActiveSupportCarryover)을 0으로 고정한다.
    const 대상자 = client({
      serviceLimits: { 활동지원: 40 }, 활동지원Voucher: { 복지부: 40 }, 활동지원CarryoverStartMonth: 8,
    });
    const 근무 = [schedule({ hours: 10, startTime: "09:00", endTime: "19:00" })];

    const 팔월 = buildClientMonthSummaries(input({
      clients: [대상자], monthStartSchedules: 근무, month: 8, monthPrefix: "2026-08-",
    }));
    const 십이월 = buildClientMonthSummaries(input({
      clients: [client({
        serviceLimits: { 활동지원: 40 }, 활동지원Voucher: { 복지부: 40 }, 활동지원CarryoverStartMonth: 12,
      })],
      monthStartSchedules: [schedule({ date: "2026-12-10", hours: 10, startTime: "09:00", endTime: "19:00" })],
      month: 12,
      monthPrefix: "2026-12-",
    }));

    expect(row(팔월, "활동지원")?.nextCarryover).toBe(30);   // 40 − 10
    expect(row(십이월, "활동지원")?.nextCarryover).toBe(0);  // 연도 이월 금지
  });

  it("does not project a carryover under 0.5h", () => {
    const summaries = buildClientMonthSummaries(input({
      clients: [client({
        serviceLimits: { 활동지원: 10 }, 활동지원Voucher: { 복지부: 10 }, 활동지원CarryoverStartMonth: 8,
      })],
      monthStartSchedules: [schedule({ hours: 9.75, startTime: "09:00", endTime: "18:45" })],
    }));

    expect(row(summaries, "활동지원")?.nextCarryover).toBe(0); // 잔여 0.25h → 이월 안 함
  });

  it("reports 돌봄코치 annual stats only when an annual limit is set", () => {
    const 근무 = [schedule({ service: "돌봄코치", hours: 4, startTime: "09:00", endTime: "13:00" })];

    const withLimit = buildClientMonthSummaries(input({
      clients: [client({ 돌봄코치AnnualLimit: 240 })], monthStartSchedules: 근무,
    }));
    const withoutLimit = buildClientMonthSummaries(input({
      clients: [client()], monthStartSchedules: 근무,
    }));

    expect(row(withLimit, "돌봄코치")?.annualStats).toMatchObject({ annualLimit: 240, usedSoFar: 4, remainingAnnual: 236 });
    expect(row(withoutLimit, "돌봄코치")?.annualStats).toBeUndefined();
  });

  it("leaves carryover and annual stats out when the role never receives past usage (A3-003)", () => {
    // 주거코치 겸직은 지난 달 사용량을 받지 않아 historicalSchedules가 늘 비어 있다. 빈 이력으로 계산하면
    // 1·2월 사용량이 0으로 잡혀 3월 이월이 200h로 부풀고 배정·잔여가 그만큼 커진다(아래 대조군).
    const 대상자 = client({
      serviceLimits: { 활동지원: 100 }, 활동지원Voucher: { 복지부: 100 }, 돌봄코치AnnualLimit: 240,
    });
    const 근무 = [
      schedule({ date: "2026-03-10" }),
      schedule({ id: "s-2", date: "2026-03-11", service: "돌봄코치", hours: 4, startTime: "09:00", endTime: "13:00" }),
    ];
    const 삼월 = { clients: [대상자], monthStartSchedules: 근무, month: 3, monthPrefix: "2026-03-" };

    const 부푼값 = buildClientMonthSummaries(input(삼월));
    const 이력없음 = buildClientMonthSummaries(input({ ...삼월, historicalUnavailable: true }));

    expect(row(부푼값, "활동지원")).toMatchObject({ carryoverHours: 200, effectiveLimitHours: 300 }); // 대조군
    expect(row(이력없음, "활동지원")).toMatchObject({
      carryoverHours: 0,
      effectiveLimitHours: 100, // 이번 달 기본 배정만 — 실제 배정(이월 포함)보다 크지 않다
      nextCarryover: 0,         // 이번 달 이월을 모르면 다음 달 예상도 없다
      복지부Base: 100,
    });
    expect(row(이력없음, "돌봄코치")?.annualStats).toBeUndefined(); // 이번 달만 더한 연간 값을 내지 않는다
  });

  it("attributes an overnight month-boundary shift by midnight, but counts it in the start month", () => {
    // 7/31 22:00 ~ 8/1 06:00 — 실근무 8h 중 2h는 7월, 6h는 8월. 건수는 시작일(7월) 기준.
    const overnight = schedule({
      id: "overnight", date: "2026-07-31", startTime: "22:00", endTime: "06:00",
      isOvernightEnd: true, hours: 8,
    });
    const clients = [client({ serviceLimits: { 활동지원: 40 } })];

    const 팔월 = buildClientMonthSummaries(input({
      clients,
      schedulesByClient: groupSchedulesByClient([overnight]),
      monthStartSchedules: [], // 8월에 시작한 근무는 없다
      month: 8, monthPrefix: "2026-08-",
    }));

    expect(팔월[0].totalUsed).toBeCloseTo(6, 5); // 00시 이후 6h만 8월 한도를 쓴다
    expect(팔월[0].totalCount).toBe(0);          // 건수는 시작일(7월)에 귀속
  });

  it("splits worker breakdown into base and bonus hours", () => {
    const summaries = buildClientMonthSummaries(input({
      monthStartSchedules: [
        schedule({ id: "w1", workerName: "김", hours: 3, bonusHours: 1 }),
        schedule({ id: "w2", workerName: "이", hours: 2, startTime: "13:00", endTime: "15:00" }),
      ],
    }));

    const 활동지원 = row(summaries, "활동지원");
    expect(활동지원?.workerBreakdown).toEqual({ 김: 4, 이: 2 }); // 실근무 + 가산
    expect(활동지원?.workerBonusBreakdown).toEqual({ 김: 1 });   // 가산이 있는 근무자만
    expect(활동지원?.bonusHours).toBe(1);
  });

  it("counts LTC visits and prices them with the grade-matched unit price", () => {
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ 장기요양Grade: "3등급" })],
      monthStartSchedules: [
        schedule({ id: "v1", service: "방문요양", hours: 1.5, startTime: "09:00", endTime: "10:30" }),
        schedule({ id: "v2", service: "방문요양", hours: 1.5, startTime: "13:00", endTime: "14:30" }),
      ],
      unitPrices: [
        { id: "p1", year: 2026, service: "방문요양", grade: "3등급", minMinutes: 60, maxMinutes: 120, basePrice: 20000, createdAt: "2026-01-01T00:00:00.000Z" },
      ],
    }));

    const 방문요양 = row(summaries, "방문요양");
    expect(방문요양?.visitCount).toBe(2);
    expect(방문요양?.totalCost).toBe(40000);
  });
});
