import { describe, expect, it } from "vitest";
import { buildPatternBatchPlan, buildPatternDatePlan, getPatternDates } from "@/domain/voucher/patternApply";
import type { Pattern, Schedule } from "@/types";

function pattern(partial: Partial<Pattern>): Pattern {
  return {
    id: partial.id ?? "pattern-1",
    clientId: partial.clientId ?? "client-1",
    clientName: partial.clientName ?? "대상자",
    dayOfWeek: partial.dayOfWeek ?? [1],
    service: partial.service ?? "시니어",
    workerId: partial.workerId ?? "worker-1",
    workerName: partial.workerName ?? "지원인력",
    startTime: partial.startTime ?? "10:00",
    endTime: partial.endTime ?? "11:00",
    skipHolidays: partial.skipHolidays ?? false,
    holidayPolicy: partial.holidayPolicy,
    note: partial.note ?? "",
    isActive: partial.isActive ?? true,
    createdAt: partial.createdAt ?? "2026-01-01T00:00:00.000Z",
  };
}

function schedule(partial: Partial<Schedule>): Schedule {
  return {
    id: partial.id ?? "schedule-1",
    date: partial.date ?? "2026-06-01",
    clientId: partial.clientId ?? "client-1",
    clientName: partial.clientName ?? "대상자",
    service: partial.service ?? "활동지원",
    workerId: partial.workerId ?? "worker-2",
    workerName: partial.workerName ?? "다른 지원인력",
    startTime: partial.startTime ?? "09:00",
    endTime: partial.endTime ?? "12:00",
    hours: partial.hours ?? 3,
    bonusHours: partial.bonusHours,
    note: partial.note ?? "",
    createdBy: partial.createdBy ?? "admin",
    updatedBy: partial.updatedBy ?? "admin",
    createdAt: partial.createdAt ?? "2026-01-01T00:00:00.000Z",
    updatedAt: partial.updatedAt ?? "2026-01-01T00:00:00.000Z",
  };
}

describe("buildPatternDatePlan", () => {
  it("supports include, exclude, and holiday-only policies while preserving legacy documents", () => {
    const holidays = new Set(["2026-06-01", "2026-06-15"]);
    expect(getPatternDates(pattern({ dayOfWeek: [1], holidayPolicy: "include" }), 2026, 6, holidays)).toHaveLength(5);
    expect(getPatternDates(pattern({ dayOfWeek: [1], holidayPolicy: "exclude" }), 2026, 6, holidays)).toEqual([
      "2026-06-08", "2026-06-22", "2026-06-29",
    ]);
    expect(getPatternDates(pattern({ dayOfWeek: [1], holidayPolicy: "only" }), 2026, 6, holidays)).toEqual([
      "2026-06-01", "2026-06-15",
    ]);
    expect(getPatternDates(pattern({ dayOfWeek: [1], skipHolidays: true }), 2026, 6, holidays)).toEqual([
      "2026-06-08", "2026-06-22", "2026-06-29",
    ]);
  });

  it("uses the selected pattern weekday for senior patterns", () => {
    const plan = buildPatternDatePlan({
      pattern: pattern({ dayOfWeek: [1], service: "시니어" }),
      year: 2026,
      month: 6,
      holidaySet: new Set<string>(),
      existingSchedules: [],
    });

    expect(plan.okDates).toEqual(["2026-06-01", "2026-06-08", "2026-06-15", "2026-06-22", "2026-06-29"]);
    expect(plan.conflictDates).toEqual([]);
  });

  it("passes services to overlap checks so senior can overlap visiting services", () => {
    const plan = buildPatternDatePlan({
      pattern: pattern({ dayOfWeek: [1], service: "시니어" }),
      year: 2026,
      month: 6,
      holidaySet: new Set<string>(),
      existingSchedules: [
        schedule({ date: "2026-06-01", service: "활동지원", startTime: "09:00", endTime: "12:00" }),
      ],
    });

    expect(plan.okDates).toContain("2026-06-01");
    expect(plan.conflictDates).not.toContain("2026-06-01");
  });

  it("blocks senior patterns that overlap facility services", () => {
    const plan = buildPatternDatePlan({
      pattern: pattern({ dayOfWeek: [1], service: "시니어" }),
      year: 2026,
      month: 6,
      holidaySet: new Set<string>(),
      existingSchedules: [
        schedule({ date: "2026-06-01", service: "주간활동", startTime: "09:00", endTime: "12:00" }),
      ],
    });

    expect(plan.okDates).not.toContain("2026-06-01");
    expect(plan.conflictDates).toContain("2026-06-01");
  });
});

describe("buildPatternBatchPlan", () => {
  it("rejects later selected patterns that collide with schedules accepted in the same batch", () => {
    const plans = buildPatternBatchPlan({
      patterns: [
        pattern({ id: "pattern-1", clientId: "client-1", workerId: "worker-1" }),
        pattern({ id: "pattern-2", clientId: "client-2", workerId: "worker-1" }),
      ],
      year: 2026,
      month: 6,
      holidaySet: new Set<string>(),
      existingSchedules: [],
    });

    expect(plans[0].okDates).toContain("2026-06-01");
    expect(plans[1].okDates).toEqual([]);
    expect(plans[1].conflictDates).toEqual([
      "2026-06-01",
      "2026-06-08",
      "2026-06-15",
      "2026-06-22",
      "2026-06-29",
    ]);
  });
});
