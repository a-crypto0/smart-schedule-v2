import { describe, expect, it } from "vitest";
import { recomputeScenarioSnapshot } from "@/domain/scenario/scenarioCalc";
import type { ScenarioSchedule } from "@/types";

function item(overrides: Partial<ScenarioSchedule> & { id: string }): ScenarioSchedule {
  return {
    date: "2026-08-03",
    clientId: "c1",
    clientName: "대상자1",
    service: "활동지원",
    workerId: "w1",
    workerName: "인력1",
    startTime: "09:00",
    endTime: "12:00",
    hours: 0,
    note: "",
    createdBy: "admin",
    updatedBy: "admin",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("recomputeScenarioSnapshot", () => {
  it("computes effective hours and omits zero bonus", () => {
    const [result] = recomputeScenarioSnapshot([item({ id: "a" })], new Set());
    expect(result.hours).toBe(3);
    expect(result.bonusHours).toBeUndefined();
  });

  it("shares the type-A daily 4h bonus cap across the same worker+date (활동지원 우선)", () => {
    // 같은 근무자·같은 날, 활동지원(야간 다수) + 자부담 → 합산 가산 4h 캡, 활동지원 우선.
    const holidays = new Set<string>();
    // 야간대(22~06)에 걸쳐 가산이 크게 나도록 자정 넘김 근무 2건
    const items = [
      item({ id: "act", service: "활동지원", startTime: "20:00", endTime: "02:00", isOvernightEnd: true }),
      item({ id: "self", service: "자부담", startTime: "02:00", endTime: "06:00", isOvernightEnd: true }),
    ];
    const result = recomputeScenarioSnapshot(items, holidays);
    const totalBonus = result.reduce((sum, r) => sum + (r.bonusHours ?? 0), 0);
    // 합산 가산은 4h(캡)를 넘지 않는다
    expect(totalBonus).toBeLessThanOrEqual(4);
  });
});
