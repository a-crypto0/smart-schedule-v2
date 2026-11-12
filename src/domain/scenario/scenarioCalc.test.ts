import { describe, expect, it } from "vitest";
import { recomputeScenarioSnapshot } from "@/domain/scenario/scenarioCalc";
import { VACANT_WORKER_ID } from "@/domain/schedule/vacantWorker";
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

describe("recomputeScenarioSnapshot — 공백(미배정)", () => {
  it("does not group 공백 shifts of different clients into one cap", () => {
    // 시나리오 미리보기가 실제 저장 결과와 달라지면 what-if의 존재 이유가 무너진다.
    // 서버 저장 경로는 공백을 캡 그룹에서 제외한다 — 여기도 같아야 한다.
    const holidays = new Set(["2026-08-03"]);
    const result = recomputeScenarioSnapshot([
      item({ id: "v-1", clientId: "c1", workerId: VACANT_WORKER_ID, service: "자부담", startTime: "00:00", endTime: "08:00" }),
      item({ id: "v-2", clientId: "c2", workerId: VACANT_WORKER_ID, service: "자부담", startTime: "08:00", endTime: "16:00" }),
    ], holidays);

    // 공휴일 8h → 각자 가산 4h. 한 그룹으로 묶였다면 2h씩으로 쪼개졌을 값이다.
    expect(result.map((entry) => entry.bonusHours)).toEqual([4, 4]);
  });
});

describe("recomputeScenarioSnapshot — 휴게시간 추가", () => {
  it("적은 휴게를 실근무·야간 가산에 반영한다(저장 경로와 같은 값)", () => {
    const night = { service: "돌봄코치", startTime: "21:00", endTime: "06:00", isOvernightEnd: true };
    const [withBreak, statutory] = recomputeScenarioSnapshot([
      item({ id: "a", ...night, breakStart: "01:00", breakEnd: "03:00" }),
      item({ id: "b", ...night, clientId: "c2", workerId: "w2" }),
    ], new Set());
    expect(withBreak.hours).toBe(7);
    expect(withBreak.bonusHours).toBe(3);
    expect(withBreak.breakStart).toBe("01:00");
    expect(statutory.hours).toBe(8);
  });
});
