import { describe, it, expect } from "vitest";
import {
  summarizeMonthlyUsage,
  mergeMonthlyUsage,
  monthlyUsageToSchedules,
  type MonthlyUsageMap,
} from "./monthlyUsage";
import { calcActiveSupportCarryover } from "./carryover";
import type { Client, Schedule } from "@/types";

function sched(partial: Partial<Schedule>): Schedule {
  return {
    id: "x", date: "2026-01-01", clientId: "c1", clientName: "", service: "활동지원",
    workerId: "w1", workerName: "", startTime: "09:00", endTime: "10:00", hours: 1,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...partial,
  } as Schedule;
}

describe("summarizeMonthlyUsage", () => {
  it("이월 대상 서비스만 대상자×월×서비스로 합산한다", () => {
    const map = summarizeMonthlyUsage([
      sched({ clientId: "c1", date: "2026-01-05", service: "활동지원", hours: 2 }),
      sched({ clientId: "c1", date: "2026-01-20", service: "활동지원", hours: 3 }),
      sched({ clientId: "c1", date: "2026-02-10", service: "활동지원", hours: 4 }),
      sched({ clientId: "c1", date: "2026-01-15", service: "돌봄코치", hours: 5 }),
      sched({ clientId: "c2", date: "2026-01-15", service: "활동지원", hours: 1.5 }),
      // 이월 비대상 서비스 / 0시간은 제외
      sched({ clientId: "c1", date: "2026-01-15", service: "방문요양", hours: 9 }),
      sched({ clientId: "c1", date: "2026-01-16", service: "활동지원", hours: 0 }),
    ]);
    expect(map.c1["2026-01"]["활동지원"]).toBe(5);
    expect(map.c1["2026-02"]["활동지원"]).toBe(4);
    expect(map.c1["2026-01"]["돌봄코치"]).toBe(5);
    expect(map.c1["2026-01"]["방문요양"]).toBeUndefined();
    expect(map.c2["2026-01"]["활동지원"]).toBe(1.5);
  });
});

describe("mergeMonthlyUsage", () => {
  it("같은 (대상자, 월)은 b가 우선하고 나머지는 합쳐진다", () => {
    const a: MonthlyUsageMap = { c1: { "2025-12": { 활동지원: 1 }, "2026-01": { 활동지원: 2 } } };
    const b: MonthlyUsageMap = { c1: { "2026-01": { 활동지원: 9 } }, c2: { "2026-01": { 활동지원: 3 } } };
    const merged = mergeMonthlyUsage(a, b);
    expect(merged.c1["2025-12"]["활동지원"]).toBe(1);
    expect(merged.c1["2026-01"]["활동지원"]).toBe(9);
    expect(merged.c2["2026-01"]["활동지원"]).toBe(3);
  });
});

describe("monthlyUsageToSchedules", () => {
  const usage: MonthlyUsageMap = {
    c1: { "2026-01": { 활동지원: 5 }, "2026-02": { 활동지원: 4 }, "2026-03": { 활동지원: 7 } },
    c2: { "2026-01": { 활동지원: 1 } },
  };

  it("스코프와 월 범위로 필터해 합성 근무를 만든다", () => {
    const out = monthlyUsageToSchedules(usage, ["c1"], "2026-01", "2026-02");
    expect(out).toHaveLength(2);
    expect(out.every((s) => s.clientId === "c1")).toBe(true);
    const jan = out.find((s) => s.date.startsWith("2026-01"))!;
    expect(jan.service).toBe("활동지원");
    expect(jan.hours).toBe(5);
    expect(out.find((s) => s.date.startsWith("2026-03"))).toBeUndefined();
  });

  it("clientScope=null이면 모든 대상자를 포함한다", () => {
    const out = monthlyUsageToSchedules(usage, null, "2026-01", "2026-12");
    expect(new Set(out.map((s) => s.clientId))).toEqual(new Set(["c1", "c2"]));
  });

  it("집계→합성한 근무가 calcActiveSupportCarryover에서 원시 근무와 동일한 이월을 낸다", () => {
    const client = { id: "c1", 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 0 } as unknown as Client;
    const monthlyBase = 10;
    // 1월 5h, 2월 4h 사용 → 3월 이월 = ((0+10-5)>=0.5?5:0) 후 (5+10-4)=11
    const raw: Schedule[] = [
      sched({ clientId: "c1", date: "2026-01-05", service: "활동지원", hours: 2 }),
      sched({ clientId: "c1", date: "2026-01-20", service: "활동지원", hours: 3 }),
      sched({ clientId: "c1", date: "2026-02-10", service: "활동지원", hours: 4 }),
    ];
    const synthetic = monthlyUsageToSchedules(summarizeMonthlyUsage(raw), ["c1"], "2026-01", "2026-02");
    const fromRaw = calcActiveSupportCarryover("c1", monthlyBase, client, raw, 2026, 3);
    const fromSynthetic = calcActiveSupportCarryover("c1", monthlyBase, client, synthetic, 2026, 3);
    expect(fromSynthetic).toBe(fromRaw);
    expect(fromSynthetic).toBe(11);
  });
});
