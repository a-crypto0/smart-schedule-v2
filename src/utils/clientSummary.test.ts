import { describe, expect, it } from "vitest";
import { computeClientSummaries, lookupUnitPrice } from "./clientSummary";
import type { Client, Schedule, UnitPrice } from "@/types";

function client(over: Partial<Client> = {}): Client {
  return {
    id: "c1",
    name: "대상자1",
    assignedStaffIds: [],
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

function schedule(over: Partial<Schedule> = {}): Schedule {
  return {
    id: "s1",
    date: "2026-07-05",
    clientId: "c1",
    clientName: "대상자1",
    service: "활동지원",
    workerId: "w1",
    workerName: "인력1",
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdBy: "w1",
    updatedBy: "w1",
    createdAt: "2026-07-05T00:00:00.000Z",
    updatedAt: "2026-07-05T00:00:00.000Z",
    ...over,
  };
}

const baseInput = {
  clients: [client()],
  year: 2026,
  month: 7,
  historicalSchedules: [] as Schedule[],
  holidays: [],
  unitPrices: [] as UnitPrice[],
};

describe("lookupUnitPrice", () => {
  const prices: UnitPrice[] = [
    { id: "u1", year: 2026, service: "방문요양", grade: "공통", minMinutes: 0, maxMinutes: 120, basePrice: 15000, createdAt: "" },
  ];
  it("returns 0 for non-LTC services", () => {
    expect(lookupUnitPrice("활동지원", "1등급", 60, prices)).toBe(0);
  });
  it("matches on service, grade(공통) and minute range", () => {
    expect(lookupUnitPrice("방문요양", "1등급", 60, prices)).toBe(15000);
  });
  it("returns 0 when duration is outside the range", () => {
    expect(lookupUnitPrice("방문요양", "1등급", 120, prices)).toBe(0);
  });
});

describe("computeClientSummaries", () => {
  it("drops clients with no schedules this month", () => {
    const r = computeClientSummaries({ ...baseInput, schedules: [] });
    expect(r.summaries).toHaveLength(0);
    expect(r.totalHours).toBe(0);
  });

  it("aggregates used + bonus hours per service and totals", () => {
    const schedules = [
      schedule({ id: "a", hours: 3, bonusHours: 1 }),
      schedule({ id: "b", startTime: "13:00", endTime: "15:00", hours: 2 }),
    ];
    const r = computeClientSummaries({ ...baseInput, schedules });
    expect(r.summaries).toHaveLength(1);
    const row = r.summaries[0].services.find((s) => s.service === "활동지원")!;
    expect(row.usedHours).toBe(6); // 3+1+2
    expect(row.bonusHours).toBe(1);
    expect(r.summaries[0].totalCount).toBe(2);
    expect(r.summaries[0].totalUsed).toBe(6);
    expect(r.totalHours).toBe(6);
  });

  it("applies 주간활동 확장형 deduction to the 활동지원 limit", () => {
    const c = client({ serviceLimits: { 활동지원: 40 }, 주간활동ExtendedHours: 10 });
    const r = computeClientSummaries({ ...baseInput, clients: [c], schedules: [schedule()] });
    const row = r.summaries[0].services.find((s) => s.service === "활동지원")!;
    expect(row.extendedDeduction).toBe(10);
    expect(row.limitHours).toBe(30); // 40 - 10
  });

  it("reports 시니어 usedHours as session count and uses the session limit", () => {
    const c = client({ 시니어SessionLimit: 20 });
    const schedules = [
      schedule({ id: "x", service: "시니어", hours: 1 }),
      schedule({ id: "y", service: "시니어", date: "2026-07-06", hours: 1 }),
    ];
    const r = computeClientSummaries({ ...baseInput, clients: [c], schedules });
    const row = r.summaries[0].services.find((s) => s.service === "시니어")!;
    expect(row.usedHours).toBe(2); // 2 sessions
    expect(row.limitHours).toBe(20);
  });

  it("computes worker stats by start-date month, excluding public-holiday sessions", () => {
    const schedules = [
      schedule({ id: "a", workerName: "인력1", hours: 3, bonusHours: 1 }),
      schedule({ id: "h", workerName: "인력1", service: "시니어", isPublicHolidaySession: true, hours: 0 }),
    ];
    const r = computeClientSummaries({ ...baseInput, schedules });
    expect(r.workerStats).toHaveLength(1);
    expect(r.workerStats[0].name).toBe("인력1");
    expect(r.workerStats[0].total).toBe(4); // holiday session excluded
  });

  it("looks up LTC visit cost and counts visits", () => {
    const c = client({ 장기요양Grade: "1등급" });
    const prices: UnitPrice[] = [
      { id: "u1", year: 2026, service: "방문요양", grade: "1등급", minMinutes: 0, maxMinutes: 240, basePrice: 20000, createdAt: "" },
    ];
    const schedules = [schedule({ service: "방문요양", hours: 2 })];
    const r = computeClientSummaries({ ...baseInput, clients: [c], schedules, unitPrices: prices });
    const row = r.summaries[0].services.find((s) => s.service === "방문요양")!;
    expect(row.totalCost).toBe(20000);
    expect(row.visitCount).toBe(1);
  });
});
