import { describe, expect, it } from "vitest";
import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import type { Schedule, ScenarioSchedule } from "@/types";

function sched(overrides: Partial<Schedule> & { id: string }): Schedule {
  return {
    date: "2026-08-03",
    clientId: "c1",
    clientName: "대상자1",
    service: "활동지원",
    workerId: "w1",
    workerName: "인력1",
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdBy: "admin",
    updatedBy: "admin",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

function snap(overrides: Partial<ScenarioSchedule> & { id: string }): ScenarioSchedule {
  return { ...sched(overrides), ...overrides } as ScenarioSchedule;
}

describe("buildScenarioDiff", () => {
  it("treats identical schedules as kept", () => {
    const original = [sched({ id: "a" }), sched({ id: "b", date: "2026-08-04" })];
    const snapshot = [snap({ id: "x" }), snap({ id: "y", date: "2026-08-04" })];
    const diff = buildScenarioDiff(original, snapshot);
    expect(diff.keptCount).toBe(2);
    expect(diff.added).toHaveLength(0);
    expect(diff.removed).toHaveLength(0);
  });

  it("detects added and removed schedules by natural key", () => {
    const original = [sched({ id: "a" })];
    // 시간이 바뀐 근무는 삭제+추가로 나타난다
    const snapshot = [snap({ id: "x", startTime: "10:00", endTime: "13:00" })];
    const diff = buildScenarioDiff(original, snapshot);
    expect(diff.keptCount).toBe(0);
    expect(diff.added).toHaveLength(1);
    expect(diff.removed).toHaveLength(1);
  });

  it("handles duplicate schedules with the same key via a queue", () => {
    const original = [sched({ id: "a" }), sched({ id: "b" })]; // 동일 키 2건
    const snapshot = [snap({ id: "x" })];                       // 시나리오엔 1건만
    const diff = buildScenarioDiff(original, snapshot);
    expect(diff.keptCount).toBe(1);
    expect(diff.removed).toHaveLength(1);
    expect(diff.added).toHaveLength(0);
  });

  it("reports pure additions when original is empty", () => {
    const diff = buildScenarioDiff([], [snap({ id: "x" }), snap({ id: "y" })]);
    expect(diff.added).toHaveLength(2);
    expect(diff.removed).toHaveLength(0);
    expect(diff.keptCount).toBe(0);
  });
});

describe("buildScenarioDiff — 휴게시간 추가", () => {
  const night = { service: "돌봄코치", startTime: "21:00", endTime: "06:00", isOvernightEnd: true };

  it("휴게가 같으면 유지, 휴게만 바뀌어도 삭제+추가로 잡는다", () => {
    const original = [sched({ id: "a", ...night, breakStart: "01:00", breakEnd: "03:00" })];
    expect(buildScenarioDiff(original, [snap({ id: "x", ...night, breakStart: "01:00", breakEnd: "03:00" })]).keptCount).toBe(1);

    const changed = buildScenarioDiff(original, [snap({ id: "x", ...night, breakStart: "01:00", breakEnd: "02:00" })]);
    expect(changed.keptCount).toBe(0);
    expect(changed.removed.map((s) => s.id)).toEqual(["a"]);
    expect(changed.added.map((s) => s.id)).toEqual(["x"]);

    const removedBreak = buildScenarioDiff(original, [snap({ id: "x", ...night })]);
    expect(removedBreak.keptCount).toBe(0);
  });

  it("휴게 없는 근무끼리는 예전처럼 맞는다", () => {
    expect(buildScenarioDiff([sched({ id: "a", ...night })], [snap({ id: "x", ...night })]).keptCount).toBe(1);
  });
});
