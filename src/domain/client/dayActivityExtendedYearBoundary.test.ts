// src/domain/client/dayActivityExtendedYearBoundary.test.ts
// 확장형 차감 시간이 해마다 바뀔 때 — 달마다 **그 달의 해** 값을 쓰는지 고정한다(A2-002).
//
// 표에는 아직 2026년 값만 있다. 다른 해 값을 지어내 넣지 않으려고 이 파일에서만 표를 바꿔 끼운다
// (조회 규칙은 실제 함수 그대로 — 표만 테스트용이다).
import { describe, expect, it, vi } from "vitest";
import { calcActiveSupportCarryover } from "@/domain/client/carryover";
import { buildClientMonthSummaries } from "@/domain/client/clientMonthSummary";
import { groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import { computeVouchers } from "@/domain/voucher/voucherUsage";
import type { Client, Schedule } from "@/types";

vi.mock("@/domain/client/dayActivityExtendedDeduction", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/domain/client/dayActivityExtendedDeduction")>();
  const testTable = { 2026: 20, 2027: 30 };
  return {
    ...actual,
    getDayActivityExtendedDeductionHours: (year: number) => actual.getDayActivityExtendedDeductionHours(year, testTable),
  };
});

const 대상자: Client = {
  id: "client-1",
  name: "대상자 1",
  assigneeIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  serviceLimits: { 활동지원: 100 },
  activitySupportVoucher: { national: 100 },
  dayActivityExtendedHours: 6,
  // 2026년 11월부터 이월을 센다(초기값 0) — 그해 10월까지의 이력 없이도 12월 이월이 정해진다.
  activitySupportCarryoverStartMonth: 11,
  activitySupportCarryoverStartYear: 2026,
  activitySupportInitialCarryover: 0,
};

const sixty = (date: string): Schedule => ({
  id: `s-${date}`,
  date,
  clientId: "client-1",
  clientName: "대상자 1",
  service: "활동지원",
  workerId: "worker-1",
  workerName: "인력 1",
  startTime: "09:00",
  endTime: "21:00",
  hours: 60,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const 근무 = ["2026-11-10", "2026-12-10", "2027-01-10", "2027-02-10", "2027-03-10"].map(sixty);

function monthRow(year: number, month: number) {
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  const monthSchedules = 근무.filter((s) => s.date.startsWith(prefix));
  const [summary] = buildClientMonthSummaries({
    clients: [대상자],
    schedulesByClient: groupSchedulesByClient(monthSchedules),
    monthStartSchedules: monthSchedules,
    historicalSchedules: 근무.filter((s) => s.date < `${prefix}01`),
    year,
    month,
    monthPrefix: prefix,
    holidaySet: new Set(),
    unitPrices: [],
    isHolidaySeasonMonth: false,
  });
  return summary.services.find((r) => r.service === "활동지원");
}

describe("주간활동 확장형 — 연도별 차감 시간과 연도 경계", () => {
  it("uses each month's own year: 2026 months deduct 20h, 2027 months deduct 30h", () => {
    // 2026-12: 11월 (100 − 20) − 60 = 20 이월, 12월은 다음 해로 넘기지 않는다.
    expect(monthRow(2026, 12)).toMatchObject({
      extendedDeduction: 20, limitHours: 80, carryoverHours: 20, effectiveLimitHours: 100, nextCarryover: 0,
    });
    // 2027-01: 1월은 잔여 0에서 다시 시작하고, 배정은 2027년 값으로 100 − 30 = 70.
    expect(monthRow(2027, 1)).toMatchObject({
      extendedDeduction: 30, limitHours: 70, carryoverHours: 0, effectiveLimitHours: 70, nextCarryover: 10,
    });
    // 2027-03: 1월 70 − 60 = 10, 2월 10 + 70 − 60 = 20. 2026년 값(20)으로 쌓으면 40이 된다.
    expect(monthRow(2027, 3)).toMatchObject({
      extendedDeduction: 30, limitHours: 70, carryoverHours: 20, effectiveLimitHours: 90,
    });
    expect(monthRow(2027, 2)?.carryoverHours).toBe(monthRow(2027, 1)?.nextCarryover);
  });

  it("gives the same answer through carryover and the voucher status", () => {
    expect(calcActiveSupportCarryover("client-1", 100, 대상자, 근무, 2027, 3)).toBe(20);
    expect(calcActiveSupportCarryover("client-1", 100, 대상자, 근무, 2026, 12)).toBe(20);
    const march = 근무.filter((s) => s.date.startsWith("2027-03-"));
    const activity = computeVouchers(대상자, march, 근무, 2027, 3, "2027-03-", [], [], new Set())
      .find((v) => v.kind === "activity");
    expect(activity?.limit).toBe(90);
  });
});
