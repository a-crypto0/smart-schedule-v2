import { describe, expect, it } from "vitest";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/domain/client/carryover";
import type { Client, Schedule } from "@/types";

const baseClient: Client = {
  id: "client-1",
  name: "대상자",
  assignedStaffIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function schedule(partial: Partial<Schedule>): Schedule {
  return {
    id: partial.id ?? "schedule-1",
    date: partial.date ?? "2026-01-01",
    clientId: partial.clientId ?? "client-1",
    clientName: partial.clientName ?? "대상자",
    service: partial.service ?? "활동지원",
    workerId: partial.workerId ?? "worker-1",
    workerName: partial.workerName ?? "지원인력",
    startTime: partial.startTime ?? "09:00",
    endTime: partial.endTime ?? "17:00",
    isOvernightEnd: partial.isOvernightEnd,
    hours: partial.hours ?? 0,
    bonusHours: partial.bonusHours,
    note: partial.note ?? "",
    createdBy: partial.createdBy ?? "admin",
    updatedBy: partial.updatedBy ?? "admin",
    createdAt: partial.createdAt ?? "2026-01-01T00:00:00.000Z",
    updatedAt: partial.updatedAt ?? "2026-01-01T00:00:00.000Z",
  };
}

describe("calcActiveSupportCarryover", () => {
  it("seeds the first computed remainder with the configured initial carryover", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 5 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 10 })],
      2026,
      2,
    );

    expect(carryover).toBe(35);
  });

  it("consumes both effective hours and bonus (가산) hours", () => {
    // 잔여(사용=실근무+가산)와 동일 기준으로 이월한다: 40 − 8 − 4 = 28.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 8, bonusHours: 4 })],
      2026,
      2,
    );

    expect(carryover).toBe(28);
  });

  it("drops active support carryover below 0.5 hours (bonus 포함)", () => {
    // 실근무 36 + 가산 3.6 = 39.6 소진 → 40 − 39.6 = 0.4 (< 0.5) → 0.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 36, bonusHours: 3.6 })],
      2026,
      2,
    );

    expect(carryover).toBe(0);
  });

  it("returns the initial carryover at the start month regardless of year", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 10, 활동지원InitialCarryover: 7 },
      [schedule({ date: "2025-09-10", service: "활동지원", hours: 5 })],
      2025,
      10,
    );

    // 시작월이면 누적 없이 초기값만 반환
    expect(carryover).toBe(7);
  });

  it("accumulates across a year boundary when the cycle starts in the previous year", () => {
    // 시작월 10월, 2026년 2월 조회 → 2025-10, 2025-11, 2025-12, 2026-01 누적
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 10, 활동지원InitialCarryover: 0 },
      [
        schedule({ date: "2025-10-05", service: "활동지원", hours: 30 }), // 10월: 0+40-30=10
        schedule({ date: "2025-11-05", service: "활동지원", hours: 35 }), // 11월: 10+40-35=15
        schedule({ date: "2025-12-05", service: "활동지원", hours: 40 }), // 12월: 15+40-40=15
        schedule({ date: "2026-01-05", service: "활동지원", hours: 50 }), // 1월: 15+40-50=5
      ],
      2026,
      2,
    );

    expect(carryover).toBe(5);
  });

  it("ignores other clients and services across the year boundary", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 11, 활동지원InitialCarryover: 0 },
      [
        schedule({ date: "2025-11-05", service: "활동지원", hours: 10 }),                 // 카운트
        schedule({ date: "2025-11-06", service: "방문요양", hours: 30 }),                 // 무시 (다른 서비스)
        schedule({ date: "2025-12-05", service: "활동지원", hours: 10, clientId: "other" }), // 무시 (다른 대상자)
        schedule({ date: "2025-12-07", service: "활동지원", hours: 20 }),                 // 카운트
      ],
      2026,
      1,
    );

    // 11월: 0+40-10=30, 12월: 30+40-20=50
    expect(carryover).toBe(50);
  });

  it("splits month-end overnight work at midnight between the two months", () => {
    // 1/31 22:00~익일 08:00 (10h) → 1월 2h + 2월 8h 귀속.
    // 시작일 전량 귀속(종전)이라면 1월 사용 41h로 잔여가 음수→0으로 소멸해
    // 3월 이월이 40h가 되지만, 자정 분할이면 1월 33h 사용으로 7h가 살아남는다.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 },
      [
        schedule({ date: "2026-01-10", service: "활동지원", hours: 31 }),
        schedule({ date: "2026-01-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, service: "활동지원", hours: 10 }),
      ],
      2026,
      3,
    );

    // 1월: 0+40-(31+2)=7, 2월: 7+40-8=39
    expect(carryover).toBe(39);
  });

  it("splits month-end overnight bonus between the two months", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 },
      [
        schedule({ date: "2026-01-10", service: "활동지원", hours: 30 }),
        schedule({
          date: "2026-01-31", startTime: "22:00", endTime: "08:00",
          isOvernightEnd: true, service: "활동지원", hours: 10, bonusHours: 4,
        }),
      ],
      2026,
      3,
    );

    // 1월 사용 30+2+1=33 → 잔여 7, 2월 사용 8+3=11 → 3월 이월 36.
    expect(carryover).toBe(36);
  });
});

describe("calcCareCoachAnnualStats", () => {
  it("counts annual usage by effective hours only", () => {
    const stats = calcCareCoachAnnualStats(
      "client-1",
      240,
      [schedule({ date: "2026-03-10", service: "돌봄코치", hours: 230, bonusHours: 20 })],
      [],
      2026,
    );

    expect(stats.usedSoFar).toBe(230);
    expect(stats.remainingAnnual).toBe(10);
  });

  it("attributes only the current-year portion of a year-end overnight shift", () => {
    // 12/31 22:00~익일 06:00 (raw 8h, 휴게 30분 → 7.5h) → 당해 연도 귀속은 자정 이전 비율분
    const stats = calcCareCoachAnnualStats(
      "client-1",
      240,
      [],
      [schedule({ date: "2026-12-31", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, service: "돌봄코치", hours: 7.5 })],
      2026,
    );

    // 앞 구간 2h/8h 비율 → 7.5 * 2/8 = 1.88 (소수 2자리 반올림)
    expect(stats.usedSoFar).toBeCloseTo(1.88, 2);
  });

  it("attributes the after-midnight portion to the following year", () => {
    const stats = calcCareCoachAnnualStats(
      "client-1",
      240,
      [schedule({ date: "2026-12-31", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, service: "돌봄코치", hours: 7.5 })],
      [],
      2027,
    );

    // 뒤 구간 6h/8h 비율 → 7.5 * 6/8 = 5.62 (앞 구간을 1.88로 반올림한 잔여)
    expect(stats.usedSoFar).toBeCloseTo(5.62, 2);
  });
});
