// src/domain/scenario/scenarioPromote.test.ts
// 반영이 "바뀐 것만" 쓰는지, 그리고 부분 실패 후 다시 눌러도 안전한지를 고정한다.
import { describe, expect, it } from "vitest";
import {
  buildScenarioPromotePlan,
  hasUnsafeScenarioDeletion,
  missingOriginalSchedules,
  promoteWriteCount,
  toScheduleWriteInput,
} from "@/domain/scenario/scenarioPromote";
import type { Schedule, ScenarioSchedule } from "@/types";

function live(over: Partial<Schedule> = {}): Schedule {
  return {
    id: "s1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
    workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00", hours: 3,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

function snap(over: Partial<ScenarioSchedule> = {}): ScenarioSchedule {
  return { ...live(), id: "snap-1", ...over } as ScenarioSchedule;
}

describe("buildScenarioPromotePlan", () => {
  it("바뀌지 않은 근무는 손대지 않는다 — 전체 교체 대비 아끼는 지점", () => {
    const plan = buildScenarioPromotePlan([live()], [snap()]);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.writes).toEqual([]);
    expect(plan.keptCount).toBe(1);
    expect(promoteWriteCount(plan)).toBe(0);
  });

  it("추가된 근무만 저장한다", () => {
    const plan = buildScenarioPromotePlan(
      [live()],
      [snap(), snap({ id: "snap-2", date: "2026-09-14" })],
    );
    expect(plan.writes).toHaveLength(1);
    expect(plan.writes[0].date).toBe("2026-09-14");
    expect(plan.deleteIds).toEqual([]);
    expect(plan.keptCount).toBe(1);
  });

  it("스냅샷에서 사라진 근무만 지운다", () => {
    const plan = buildScenarioPromotePlan(
      [live(), live({ id: "s2", date: "2026-09-14" })],
      [snap()],
    );
    expect(plan.deleteIds).toEqual(["s2"]);
    expect(plan.writes).toEqual([]);
  });

  it("시간이 바뀐 근무는 삭제+추가로 나온다 — 그래서 삭제가 먼저여야 한다", () => {
    const plan = buildScenarioPromotePlan(
      [live()],
      [snap({ startTime: "10:00", endTime: "13:00" })],
    );
    expect(plan.deleteIds).toEqual(["s1"]);
    expect(plan.writes).toHaveLength(1);
    expect(plan.writes[0].startTime).toBe("10:00");
    expect(plan.keptCount).toBe(0);
  });

  it("저장 입력에 hours·이름을 넣지 않는다 — 서버가 다시 산출한다", () => {
    const plan = buildScenarioPromotePlan([], [snap()]);
    expect(Object.keys(plan.writes[0]).sort()).toEqual(
      ["clientId", "date", "endTime", "note", "service", "startTime", "workerId"],
    );
  });

  it("자정 넘김 표시를 보존한다", () => {
    const plan = buildScenarioPromotePlan([], [snap({ isOvernightEnd: true })]);
    expect(plan.writes[0].isOvernightEnd).toBe(true);
  });
});

describe("buildScenarioPromotePlan — 부분 실패 후 재실행", () => {
  // 청크는 각각 독립 트랜잭션이라 중간 실패 시 앞선 청크는 이미 반영돼 있다.
  // 사용자가 할 일이 "다시 누르기"뿐이려면 계획이 그때의 실제 근무에서 다시 계산돼야 한다.
  it("이미 저장된 것은 유지로 잡혀 중복이 생기지 않는다", () => {
    const snapshot = [
      snap({ id: "snap-1", date: "2026-09-07" }),
      snap({ id: "snap-2", date: "2026-09-14" }),
      snap({ id: "snap-3", date: "2026-09-21" }),
    ];
    // 1차 시도: 3건 모두 추가 대상.
    const first = buildScenarioPromotePlan([], snapshot);
    expect(first.writes).toHaveLength(3);

    // 2건까지만 저장되고 실패했다고 하자 — 실제 근무에 2건이 생겼다.
    const partiallyApplied = [
      live({ id: "new-1", date: "2026-09-07" }),
      live({ id: "new-2", date: "2026-09-14" }),
    ];

    // 2차 시도: 남은 1건만 추가하고, 지울 것은 없다.
    const second = buildScenarioPromotePlan(partiallyApplied, snapshot);
    expect(second.writes).toHaveLength(1);
    expect(second.writes[0].date).toBe("2026-09-21");
    expect(second.deleteIds).toEqual([]);
    expect(second.keptCount).toBe(2);
  });

  it("전부 반영된 뒤 다시 눌러도 아무것도 쓰지 않는다", () => {
    const snapshot = [snap()];
    const applied = [live({ id: "new-1" })];
    const plan = buildScenarioPromotePlan(applied, snapshot);
    expect(promoteWriteCount(plan)).toBe(0);
  });
});

describe("toScheduleWriteInput", () => {
  it("자정 넘김이 아니면 그 키를 넣지 않는다 — 서버 계약에 없는 false를 보내지 않는다", () => {
    expect("isOvernightEnd" in toScheduleWriteInput(live())).toBe(false);
  });
});

describe("시나리오 삭제 범위 안전장치", () => {
  it("기존 시나리오처럼 원본 증명이 없으면 삭제 반영을 막는다", () => {
    expect(hasUnsafeScenarioDeletion([live()], undefined)).toBe(true);
  });

  it("복제 당시 있던 근무만, 이후 바뀌지 않았을 때 삭제한다", () => {
    const baseline = [{ id: "s1", updatedAt: "before" }];
    expect(hasUnsafeScenarioDeletion([live({ updatedAt: "before" })], baseline)).toBe(false);
    expect(hasUnsafeScenarioDeletion([live({ updatedAt: "after" })], baseline)).toBe(true);
    expect(hasUnsafeScenarioDeletion([live({ id: "new", updatedAt: "before" })], baseline)).toBe(true);
  });

  it("삭제 대상이 없으면 기존 시나리오도 추가할 수 있다", () => {
    expect(hasUnsafeScenarioDeletion([], undefined)).toBe(false);
  });
});

describe("부분 실패 후 원본 복구 범위", () => {
  it("150건 청크 성공 뒤 다음 청크 실패·응답 유실 모두 조회 시점에 없는 원본만 고른다", () => {
    const original = Array.from({ length: 151 }, (_, index) => live({ id: `s${index}`, date: "2026-09-07" }));
    expect(missingOriginalSchedules(original, original.slice(150))).toHaveLength(150);
    // 실패 응답이어도 마지막 청크가 실제로 삭제됐다면 151건 모두 빠져 있다.
    expect(missingOriginalSchedules(original, [])).toHaveLength(151);
    // 아무 삭제도 커밋되지 않았다면 복구 쓰기를 하지 않는다.
    expect(missingOriginalSchedules(original, original)).toEqual([]);
  });
});
