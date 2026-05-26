import { describe, expect, it } from "vitest";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "./carryover";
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

  it("subtracts only effective hours, not bonus hours", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 8, bonusHours: 4 })],
      2026,
      2,
    );

    expect(carryover).toBe(32);
  });

  it("drops active support carryover below 0.5 hours", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 39.6, bonusHours: 3 })],
      2026,
      2,
    );

    expect(carryover).toBe(0);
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
});
