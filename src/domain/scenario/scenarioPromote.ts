// src/domain/scenario/scenarioPromote.ts
// 시나리오를 실제 근무표에 반영할 때 **무엇을 쓸지** 정한다.
//
// 왜 필요한가: 예전 반영은 "대상 대상자의 그 달 근무를 전부 지우고 스냅샷 전체를 다시 저장"
// 하는 전체 교체였다. 사람이 몇 건 손본 시나리오에서는 티가 안 났지만, 자동 생성이 만드는
// 수백 건 규모에서는 세 가지가 한꺼번에 나빠진다.
//   ① 바뀌지 않은 근무까지 문서 id가 새로 생기고 감사 로그가 2배로 쌓인다
//   ② 삭제·저장이 각각 150건 청크로 쪼개져 **부분 실패**가 생긴다
//   ③ 영향 월의 reportSources 버전이 전부 올라 캐시가 통째로 식는다
// 바뀐 것만 쓰면 셋 다 사라진다. 유지되는 근무는 문서를 건드리지 않는다.
//
// ⚠️ **삭제를 먼저 한다.** 시간이 바뀐 근무는 diff에서 삭제+추가로 나타나는데(자연 키 매칭),
// 저장을 먼저 하면 옛 근무와 시간이 겹쳐 서버가 거부한다.

import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import type { Schedule, ScenarioSchedule, ScheduleWriteInput } from "@/types";

export interface ScenarioPromotePlan {
  /** 지울 실제 문서 id */
  deleteIds: string[];
  /** 새로 만들 근무 */
  writes: ScheduleWriteInput[];
  /** 손대지 않는 근무 수 — 전체 교체 대비 아낀 쓰기다 */
  keptCount: number;
  /**
   * 저장이 실패했을 때 삭제분을 되돌리기 위한 입력.
   * 삭제→저장이 **비원자적**이라 이 안전장치가 필요하다. 전체 교체 때는 이 목록이
   * 그 달 전체였지만, 이제는 실제로 지운 것만이라 복구도 그만큼 가볍다.
   */
  restores: ScheduleWriteInput[];
}

/** 실제 근무 문서를 저장 입력으로. hours·가산은 서버가 다시 산출하므로 보내지 않는다. */
export function toScheduleWriteInput(
  schedule: Pick<Schedule, "date" | "clientId" | "service" | "workerId" | "startTime" | "endTime" | "note" | "isOvernightEnd">,
): ScheduleWriteInput {
  return {
    date: schedule.date,
    clientId: schedule.clientId,
    service: schedule.service,
    workerId: schedule.workerId,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    note: schedule.note,
    ...(schedule.isOvernightEnd && { isOvernightEnd: true }),
  };
}

/**
 * 원본과 스냅샷을 대조해 **바뀐 것만** 쓰는 계획을 만든다.
 *
 * 재실행이 안전하다: 계획을 항상 **그때의 실제 근무**에서 다시 계산하므로, 앞선 시도가
 * 일부만 반영된 상태에서 다시 눌러도 이미 저장된 것은 "유지"로 잡혀 중복이 생기지 않는다.
 * 부분 실패 후 사용자가 할 일이 "다시 누르기"뿐이려면 이 성질이 있어야 한다.
 */
export function buildScenarioPromotePlan(
  original: Schedule[],
  snapshot: ScenarioSchedule[],
): ScenarioPromotePlan {
  const diff = buildScenarioDiff(original, snapshot);
  return {
    deleteIds: diff.removed.map((schedule) => schedule.id),
    writes: diff.added.map(toScheduleWriteInput),
    keptCount: diff.keptCount,
    restores: diff.removed.map(toScheduleWriteInput),
  };
}

/** 반영이 실제로 쓸 문서 수 — 화면이 "얼마나 큰 작업인지"를 미리 보여주는 데 쓴다. */
export function promoteWriteCount(plan: ScenarioPromotePlan): number {
  return plan.deleteIds.length + plan.writes.length;
}
