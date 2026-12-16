// src/domain/client/clientMonthSummary.test.ts
// 현황 패널이 보여주는 배정·사용·잔여 규칙. 예전에는 .tsx의 useMemo 안이라 테스트가 없었다.
import { describe, expect, it } from "vitest";
import { buildClientMonthSummaries, type ClientMonthSummaryInput } from "@/domain/client/clientMonthSummary";
import { groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import type { Client, Schedule } from "@/types";

const client = (over: Partial<Client> = {}): Client => ({
  id: "client-1",
  name: "대상자 1",
  assigneeIds: [],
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

  it("deducts the year's 주간활동 확장형 hours (2026: 20h) from 복지부, not the entered usage hours", () => {
    // 예전에는 입력한 이용 시간(6)을 한도에서 뺐다(34). 업무 결정(2026-11-10)으로 그 해의 고정 시간을 뺀다.
    // 이월 시작월을 대상 월로 두어 과거 누적을 0으로 고정한다.
    const summaries = buildClientMonthSummaries(input({
      clients: [client({
        serviceLimits: { 활동지원: 40 }, activitySupportVoucher: { national: 40 }, dayActivityExtendedHours: 6,
        activitySupportCarryoverStartMonth: 8,
      })],
    }));

    const 활동지원 = row(summaries, "활동지원");
    expect(활동지원?.extendedDeduction).toBe(20);
    expect(활동지원?.limitHours).toBe(20);          // 40 − 20
    expect(활동지원?.effectiveLimitHours).toBe(20); // 이월·명절 추가 없음
    expect(활동지원?.nextCarryover).toBe(17);       // (40 − 20) − 사용 3
  });

  describe("확장형 + 복지부 이월 (A2-002)", () => {
    const pad = (m: number) => String(m).padStart(2, "0");
    const sixtyEachMonth = (months: number[]) => months.map((m) => schedule({
      id: `s-${m}`, date: `2026-${pad(m)}-10`, hours: 60, startTime: "09:00", endTime: "21:00",
    }));
    /** m월 현황 — 연초~전월은 이력, m월은 이번 달로 나눠 넣는다(달력이 넘기는 모양 그대로). */
    function monthRow(clientDoc: Client, m: number, all: Schedule[]) {
      const prefix = `2026-${pad(m)}-`;
      const monthSchedules = all.filter((s) => s.date.startsWith(prefix));
      return row(buildClientMonthSummaries(input({
        clients: [clientDoc],
        monthStartSchedules: monthSchedules,
        historicalSchedules: all.filter((s) => s.date < `${prefix}01`),
        month: m,
        monthPrefix: prefix,
      })), "활동지원");
    }

    it("carries exactly the remaining balance every month — 복지부 단독 대상자의 이월이 부풀지 않는다", () => {
      // 복지부 100·확장형 20·매달 60 사용 → 이월 0 → 20 → 40 → 60. 예전에는 이월을 100 기준으로 쌓아
      // 3월 이월이 80(유효 한도 160)이었다 — 매달 확장형 시간만큼 부풀었다.
      const 대상자 = client({
        serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 }, dayActivityExtendedHours: 6,
      });
      const 근무 = sixtyEachMonth([1, 2, 3, 4]);

      const rows = [1, 2, 3, 4].map((m) => monthRow(대상자, m, 근무));
      expect(rows.map((r) => r?.carryoverHours)).toEqual([0, 20, 40, 60]);
      expect(rows[2]).toMatchObject({ limitHours: 80, effectiveLimitHours: 120, extendedDeduction: 20 });
      rows.forEach((r, index) => {
        // 복지부 단독이면 잔여(유효 한도 − 사용) = 다음 달 이월 예상 = 다음 달 실제 이월
        expect(r!.effectiveLimitHours! - r!.usedHours).toBe(r!.nextCarryover);
        if (index < rows.length - 1) expect(rows[index + 1]?.carryoverHours).toBe(r!.nextCarryover);
      });
    });

    it("takes the deduction from 복지부 only for mixed funding — 서울시·지역구는 그 달에 소멸할 뿐 줄지 않는다", () => {
      const 대상자 = client({
        serviceLimits: { 활동지원: 140 },
        activitySupportVoucher: { national: 100, metro: 30, district: 10 },
        dayActivityExtendedHours: 6,
      });
      const 근무 = sixtyEachMonth([1, 2, 3]);

      const 삼월 = monthRow(대상자, 3, 근무);
      // 한도 = (복지부 100 − 20) + 서울시 30 + 지역구 10 = 120, 이월은 복지부 80 기준(1·2월 20씩)
      expect(삼월).toMatchObject({ extendedDeduction: 20, limitHours: 120, carryoverHours: 40, effectiveLimitHours: 160 });
      expect(삼월?.nextCarryover).toBe(60); // 80 + 40 − 60
      // 잔여 100 중 이월되지 않는 40은 서울시·지역구 몫이다(차감에 쓰이지 않았다)
      expect(삼월!.effectiveLimitHours! - 삼월!.usedHours - 삼월!.nextCarryover).toBe(40);
    });

    it("clamps the deduction at the 복지부 allocation — never reaches into 서울시", () => {
      const 대상자 = client({
        serviceLimits: { 활동지원: 60 }, activitySupportVoucher: { national: 10, metro: 50 }, dayActivityExtendedHours: 6,
      });
      const 근무 = [schedule({ id: "s-1", date: "2026-03-10", hours: 5, startTime: "09:00", endTime: "14:00" })];

      expect(monthRow(대상자, 3, 근무)).toMatchObject({
        extendedDeduction: 10,  // 그 해 20h 중 복지부 10h까지만
        limitHours: 50,         // 서울시 50은 그대로
        carryoverHours: 0,      // 1·2월 복지부 배정 0 → 이월 없음(빈 이력에서도 부풀지 않는다)
        effectiveLimitHours: 50,
        nextCarryover: 0,
      });
    });
  });

  it("adds the 서울시 명절 extra only in a 명절 month", () => {
    const 대상자 = client({ serviceLimits: { 활동지원: 40 }, activitySupportLunarHolidayExtraHours: 8 });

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
      clients: [client({ serviceLimits: { 시니어: 20 } })],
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
      clients: [client({ serviceLimits: { 시니어: 15 } })],
      monthStartSchedules: [schedule({ id: "sn-1", service: "시니어", date: "2026-08-10" })],
      holidaySet: new Set(["2026-08-17"]),
    }));

    expect(row(summaries, "시니어")?.limitHours).toBe(14); // 15 − 평일 공휴일 1
  });

  it("excludes the 시니어 holiday auto-count row from actual usage", () => {
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ serviceLimits: { 시니어: 20 } })],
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
      serviceLimits: { 활동지원: 40 }, activitySupportVoucher: { national: 40 }, activitySupportCarryoverStartMonth: 8,
    });
    const 근무 = [schedule({ hours: 10, startTime: "09:00", endTime: "19:00" })];

    const 팔월 = buildClientMonthSummaries(input({
      clients: [대상자], monthStartSchedules: 근무, month: 8, monthPrefix: "2026-08-",
    }));
    const 십이월 = buildClientMonthSummaries(input({
      clients: [client({
        serviceLimits: { 활동지원: 40 }, activitySupportVoucher: { national: 40 }, activitySupportCarryoverStartMonth: 12,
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
        serviceLimits: { 활동지원: 10 }, activitySupportVoucher: { national: 10 }, activitySupportCarryoverStartMonth: 8,
      })],
      monthStartSchedules: [schedule({ hours: 9.75, startTime: "09:00", endTime: "18:45" })],
    }));

    expect(row(summaries, "활동지원")?.nextCarryover).toBe(0); // 잔여 0.25h → 이월 안 함
  });

  it("reports 돌봄코치 annual stats only when an annual limit is set", () => {
    const 근무 = [schedule({ service: "돌봄코치", hours: 4, startTime: "09:00", endTime: "13:00" })];

    const withLimit = buildClientMonthSummaries(input({
      clients: [client({ careCoachAnnualLimit: 240 })], monthStartSchedules: 근무,
    }));
    const withoutLimit = buildClientMonthSummaries(input({
      clients: [client()], monthStartSchedules: 근무,
    }));

    expect(row(withLimit, "돌봄코치")?.annualStats).toMatchObject({ annualLimit: 240, usedSoFar: 4, remainingAnnual: 236 });
    expect(row(withoutLimit, "돌봄코치")?.annualStats).toBeUndefined();
  });

  it("reports the 돌봄코치 annual overflow as a negative remainder (E39 ①)", () => {
    const 근무 = [schedule({ service: "돌봄코치", hours: 4, startTime: "09:00", endTime: "13:00" })];
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ careCoachAnnualLimit: 3 })], monthStartSchedules: 근무,
    }));
    // 현황 ⑦의 '(초과 1h)' 분기가 이 음수로 그려진다 — 예전에는 0에서 멈춰 그 분기가 죽어 있었다.
    expect(row(summaries, "돌봄코치")?.annualStats).toMatchObject({ annualLimit: 3, usedSoFar: 4, remainingAnnual: -1 });
  });

  it("leaves carryover and annual stats out when the role never receives past usage (A3-003)", () => {
    // 주거코치 겸직은 지난 달 사용량을 받지 않아 historicalSchedules가 늘 비어 있다. 빈 이력으로 계산하면
    // 1·2월 사용량이 0으로 잡혀 3월 이월이 200h로 부풀고 배정·잔여가 그만큼 커진다(아래 대조군).
    const 대상자 = client({
      serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 }, careCoachAnnualLimit: 240,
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
        schedule({ id: "w1", workerId: "kim", workerName: "김", hours: 3, bonusHours: 1 }),
        schedule({ id: "w2", workerId: "lee", workerName: "이", hours: 2, startTime: "13:00", endTime: "15:00" }),
      ],
    }));

    const 활동지원 = row(summaries, "활동지원");
    expect(활동지원?.workerBreakdown).toEqual({ kim: 4, lee: 2 }); // 실근무 + 가산
    expect(활동지원?.workerBonusBreakdown).toEqual({ kim: 1 });     // 가산이 있는 근무자만
    expect(활동지원?.workerNames).toEqual({ kim: "김", lee: "이" });
    expect(활동지원?.bonusHours).toBe(1);
  });

  it("인력별 하위 행은 id로 묶는다 — 동명이인은 따로, 개명한 인력은 한 줄에 가장 늦은 근무의 이름 (E15)", () => {
    const summaries = buildClientMonthSummaries(input({
      monthStartSchedules: [
        schedule({ id: "s1", workerId: "a", workerName: "김민수", hours: 2, date: "2026-08-02", startTime: "09:00", endTime: "11:00" }),
        schedule({ id: "s2", workerId: "b", workerName: "김민수", hours: 3, date: "2026-08-03", startTime: "09:00", endTime: "12:00" }),
        schedule({ id: "s3", workerId: "c", workerName: "박옛이름", hours: 1, date: "2026-08-04", startTime: "09:00", endTime: "10:00" }),
        schedule({ id: "s4", workerId: "c", workerName: "박새이름", hours: 1, date: "2026-08-20", startTime: "09:00", endTime: "10:00" }),
      ],
    }));

    const 활동지원 = row(summaries, "활동지원");
    expect(활동지원?.workerBreakdown).toEqual({ a: 2, b: 3, c: 2 });
    expect(활동지원?.workerNames).toEqual({ a: "김민수", b: "김민수", c: "박새이름" });
  });

  it("counts LTC visits and prices them with the grade-matched unit price", () => {
    const summaries = buildClientMonthSummaries(input({
      clients: [client({ longTermCareGrade: "3등급" })],
      monthStartSchedules: [
        schedule({ id: "v1", service: "방문요양", hours: 1.5, startTime: "09:00", endTime: "10:30" }),
        schedule({ id: "v2", service: "방문요양", hours: 1.5, startTime: "13:00", endTime: "14:30" }),
      ],
      unitPrices: [
        { id: "p1", year: 2026, service: "방문요양", grade: "3등급", minMinutes: 60, maxMinutes: 120, basePrice: 20000, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      ],
    }));

    const 방문요양 = row(summaries, "방문요양");
    expect(방문요양?.visitCount).toBe(2);
    expect(방문요양?.totalCost).toBe(40000);
  });
});
