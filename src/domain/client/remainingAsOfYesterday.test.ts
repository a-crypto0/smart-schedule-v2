// src/domain/client/remainingAsOfYesterday.test.ts
// 오늘 기준 잔액(설계 D6-11·E40) — 어제 경계, 오늘에 걸친 자정 넘김, 장기요양 원, 시니어 회, 돌봄코치 연간.
import { describe, expect, it } from "vitest";
import {
  buildRemainingAsOfYesterday, LTC_AMOUNT_KEY, type RemainingAsOfYesterdayInput,
} from "@/domain/client/remainingAsOfYesterday";
import { computeActivityLimitParts } from "@/domain/client/activityLimit";
import type { Client, Schedule, UnitPrice } from "@/types";
import { LTC_MONTHLY_LIMIT_SERVICE } from "@/domain/service/ltcMonthlyLimit";

const client = (over: Partial<Client> = {}): Client => ({
  id: "c1",
  name: "대상자 1",
  assigneeIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

let seq = 0;
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: `s-${seq += 1}`,
  date: "2026-12-05",
  clientId: "c1",
  clientName: "대상자 1",
  service: "활동지원",
  workerId: "w1",
  workerName: "인력 1",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "a",
  updatedBy: "a",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

function input(over: Partial<RemainingAsOfYesterdayInput> = {}): RemainingAsOfYesterdayInput {
  return {
    client: client({ serviceLimits: { 활동지원: 100 } }),
    schedules: [],
    historicalSchedules: [],
    historicalUnavailable: false,
    year: 2026,
    month: 12,
    today: "2026-12-14",
    holidaySet: new Set(),
    unitPrices: [],
    isHolidaySeasonMonth: false,
    ...over,
  };
}

const byKey = (rows: ReturnType<typeof buildRemainingAsOfYesterday>, key: string) => rows.find((r) => r.key === key);

describe("buildRemainingAsOfYesterday", () => {
  it("subtracts only work dated 1st ~ yesterday — today and later stay in the balance", () => {
    const rows = buildRemainingAsOfYesterday(input({
      schedules: [
        schedule({ date: "2026-12-01", hours: 3 }),
        schedule({ date: "2026-12-13", hours: 2, startTime: "09:00", endTime: "11:00" }),
        schedule({ date: "2026-12-14", hours: 5, startTime: "09:00", endTime: "14:00" }), // 오늘
        schedule({ date: "2026-12-20", hours: 4, startTime: "09:00", endTime: "13:00" }), // 앞으로
        schedule({ date: "2026-12-10", clientId: "other", hours: 9 }), // 다른 대상자
      ],
    }));
    expect(byKey(rows, "활동지원")).toEqual({
      key: "활동지원", label: "활동지원", unit: "h", assigned: 100, usedThroughYesterday: 5, remaining: 95,
    });
  });

  it("adds bonus hours of past days and splits an overnight shift at today's 0시", () => {
    const rows = buildRemainingAsOfYesterday(input({
      schedules: [
        // 어제 22:00 ~ 오늘 02:00 — 어제 몫 2h만 쓴 것이다.
        schedule({ date: "2026-12-13", startTime: "22:00", endTime: "02:00", isOvernightEnd: true, hours: 4 }),
        schedule({ date: "2026-12-12", hours: 3, bonusHours: 1 }),
      ],
    }));
    expect(byKey(rows, "활동지원")?.usedThroughYesterday).toBe(6);
  });

  it("counts the 1st-of-month part of a shift that started on the last day of last month", () => {
    const rows = buildRemainingAsOfYesterday(input({
      schedules: [schedule({ date: "2026-11-30", startTime: "20:00", endTime: "04:00", isOvernightEnd: true, hours: 8 })],
    }));
    expect(byKey(rows, "활동지원")?.usedThroughYesterday).toBe(4);
  });

  it("has nothing used on the 1st and nothing at all when the viewed month is not this month", () => {
    const schedules = [schedule({ date: "2026-12-01" })];
    expect(byKey(buildRemainingAsOfYesterday(input({ schedules, today: "2026-12-01" })), "활동지원")?.remaining).toBe(100);
    expect(buildRemainingAsOfYesterday(input({ schedules, today: "2027-01-03" }))).toEqual([]);
  });

  it("uses the same activity allocation as the summary table — carryover included", () => {
    const withVoucher = client({ serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 } });
    const historicalSchedules = [schedule({ id: "h1", date: "2026-11-01", hours: 40 })];
    const rows = buildRemainingAsOfYesterday(input({ client: withVoucher, historicalSchedules }));
    const parts = computeActivityLimitParts(withVoucher, {
      year: 2026, month: 12, historicalSchedules, holidaySet: new Set(), isHolidaySeasonMonth: false,
    });
    expect(parts.carryoverHours).toBeGreaterThan(0);
    expect(byKey(rows, "활동지원")?.assigned).toBe(parts.effectiveLimitHours);
    // 지난 달 사용량이 없으면 이월을 빼고 센다(현황 표와 같다 — 설계 D6-05).
    const missing = buildRemainingAsOfYesterday(input({ client: withVoucher, historicalSchedules, historicalUnavailable: true }));
    expect(byKey(missing, "활동지원")?.assigned).toBe(100);
  });

  it("lists every configured voucher, even with no work this month, and goes negative past the allocation", () => {
    const rows = buildRemainingAsOfYesterday(input({
      client: client({ serviceLimits: { 활동지원: 10, 자부담: 5 } }),
      schedules: [schedule({ date: "2026-12-03", hours: 12, startTime: "08:00", endTime: "20:00" })],
    }));
    expect(rows.map((r) => r.key)).toEqual(["활동지원", "자부담"]);
    expect(byKey(rows, "활동지원")?.remaining).toBe(-2);
    expect(byKey(rows, "자부담")?.remaining).toBe(5);
  });

  it("counts senior sessions (회) and deducts weekday holidays from the allocation like the summary table", () => {
    const rows = buildRemainingAsOfYesterday(input({
      client: client({ serviceLimits: { 시니어: 12 } }),
      holidaySet: new Set(["2026-12-25"]), // 금요일
      schedules: [
        schedule({ date: "2026-12-02", service: "시니어" }),
        schedule({ date: "2026-12-09", service: "시니어" }),
        schedule({ date: "2026-12-16", service: "시니어" }), // 앞으로
      ],
    }));
    expect(byKey(rows, "시니어")).toMatchObject({ unit: "회", assigned: 11, usedThroughYesterday: 2, remaining: 9 });
  });

  it("subtracts long-term care visit amounts (원) from the monthly amount by start date", () => {
    // 한도는 단가표의 등급별 월 한도액이다(ltcMonthlyLimit).
    const unitPrices: UnitPrice[] = [{
      id: "p", year: 2026, service: "방문요양", grade: "공통", minMinutes: 0, maxMinutes: 1000, basePrice: 50_000,
      createdAt: "", updatedAt: "",
    }, {
      id: "limit3", year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "3등급", minMinutes: 0, maxMinutes: 0, basePrice: 1_000_000,
      createdAt: "", updatedAt: "",
    }];
    const ltcClient = client({ serviceLimits: { 방문요양: 30 }, longTermCareGrade: "3등급" });
    // 오늘 = 12-12(토). 12-11(금) 밤에 시작해 오늘 끝난 방문은 시작일인 어제 몫이다.
    const schedules = [
      schedule({ date: "2026-12-02", service: "방문요양" }),
      schedule({ date: "2026-12-11", service: "방문요양", startTime: "23:00", endTime: "01:00", isOvernightEnd: true, hours: 2 }),
      schedule({ date: "2026-12-12", service: "방문요양" }), // 오늘
    ];
    const rows = buildRemainingAsOfYesterday(input({ client: ltcClient, schedules, unitPrices, today: "2026-12-12" }));
    // 방문요양은 시간 줄을 따로 두지 않는다 — 요양급여 합산(원) 한 줄.
    expect(rows.map((r) => r.key)).toEqual([LTC_AMOUNT_KEY]);
    expect(rows[0]).toMatchObject({ unit: "원", assigned: 1_000_000, usedThroughYesterday: 100_000, remaining: 900_000 });
    // 데이케어 가산(3등급 20%)을 체크한 대상자는 한도가 늘어난다.
    const bonusRows = buildRemainingAsOfYesterday(input({
      client: { ...ltcClient, longTermCareDaycareBonus: true }, schedules, unitPrices, today: "2026-12-12",
    }));
    expect(bonusRows[0]).toMatchObject({ assigned: 1_200_000, remaining: 1_100_000 });
    // 등급 한도액 행이 없으면 금액 줄을 내지 않는다.
    expect(buildRemainingAsOfYesterday(input({ client: ltcClient, schedules, unitPrices: unitPrices.slice(0, 1), today: "2026-12-12" }))).toEqual([]);
    // 단가표를 아직 받지 못했으면 0원으로 세지 않는다 — 줄을 내지 않는다.
    expect(buildRemainingAsOfYesterday(input({ client: ltcClient, schedules, unitPrices: null, today: "2026-12-12" }))).toEqual([]);
  });

  it("adds a care-coach annual row from Jan 1 to yesterday, hidden without last months' usage", () => {
    const coachClient = client({ serviceLimits: { 돌봄코치: 59 }, careCoachAnnualLimit: 240 });
    const historicalSchedules = [
      schedule({ id: "h1", date: "2026-03-01", service: "돌봄코치", hours: 100 }),
      schedule({ id: "h0", date: "2025-12-31", service: "돌봄코치", startTime: "22:00", endTime: "02:00", isOvernightEnd: true, hours: 4 }),
    ];
    const schedules = [
      schedule({ date: "2026-12-03", service: "돌봄코치", hours: 6, startTime: "09:00", endTime: "15:30" }),
      schedule({ date: "2026-12-14", service: "돌봄코치", hours: 6, startTime: "09:00", endTime: "15:30" }), // 오늘
    ];
    const rows = buildRemainingAsOfYesterday(input({ client: coachClient, schedules, historicalSchedules }));
    expect(byKey(rows, "돌봄코치")).toMatchObject({ assigned: 59, usedThroughYesterday: 6, remaining: 53 });
    // 지난해 12/31 밤 근무는 1/1 몫(2h)만 올해다.
    expect(byKey(rows, "돌봄코치 연간")).toMatchObject({ label: "돌봄코치(연간)", assigned: 240, usedThroughYesterday: 108, remaining: 132 });
    const missing = buildRemainingAsOfYesterday(input({ client: coachClient, schedules, historicalSchedules, historicalUnavailable: true }));
    expect(byKey(missing, "돌봄코치 연간")).toBeUndefined();
  });
});
