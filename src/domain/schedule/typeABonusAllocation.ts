// src/domain/schedule/typeABonusAllocation.ts
// 활동지원·자부담 가산 일 4h 캡의 (근무자|날짜) 그룹 키와 형제 문서 bonusHours 재배분 차이 계산.
// 순수 로직 — 서버 트랜잭션(api/schedules)이 allocateTypeADayBonusMinutes와 함께 사용한다.

import { shiftDate } from "@/domain/shared/dateHelpers";
import { isTypeABonusService } from "@/domain/schedule/workCalculation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

// 한 근무가 가산 캡을 공유하는 (근무자|날짜) 그룹 키 목록.
// 활동지원·자부담 가산 일 4h 캡은 같은 근무자 + 같은 날짜(근무 시작일)로 공유한다.
// 기본 근무는 시작일 그룹 하나. splitBonusAtMidnight 자정 넘김 근무는 시작일 세그먼트와
// 익일 세그먼트가 각 날짜 4h 캡을 따로 공유하므로 시작일+익일 두 그룹에 걸친다.
export function typeAUnitGroupKeys(
  schedule: Pick<Schedule, "workerId" | "date" | "isOvernightEnd" | "splitBonusAtMidnight">,
): string[] {
  const keys = [`${schedule.workerId}|${schedule.date}`];
  if (schedule.splitBonusAtMidnight === true && schedule.isOvernightEnd === true) {
    keys.push(`${schedule.workerId}|${shiftDate(schedule.date, 1)}`);
  }
  return keys;
}

/**
 * 이번 변경으로 가산을 다시 나눠야 하는 그룹 키를 모은다.
 *
 * 가산 캡 그룹의 구성원이 바뀌면 그 그룹 전체를 다시 배분해야 한다. 수정으로 근무자·날짜·
 * 서비스가 바뀌면 **새 그룹과 기존 그룹 양쪽**이 대상이므로, 저장할 항목과 기존 문서를 모두
 * 넣어 호출한다. 공백(미배정)은 근무자별 캡 공유 대상이 아니라 단건 계산만 유지한다.
 */
export function collectTypeAGroupKeys(
  schedules: Array<Pick<Schedule, "workerId" | "date" | "service" | "isOvernightEnd" | "splitBonusAtMidnight">>,
): Set<string> {
  const keys = new Set<string>();
  for (const schedule of schedules) {
    if (!isTypeABonusService(schedule.service)) continue;
    if (isVacantWorkerId(schedule.workerId)) continue;
    typeAUnitGroupKeys(schedule).forEach((key) => keys.add(key));
  }
  return keys;
}

/**
 * 재배분 대상 그룹에 속할 수 있는 **근무자 id 목록**.
 *
 * 그룹 키가 `근무자|날짜`이므로 재배분 형제는 반드시 이 근무자들 중 하나에 속한다 →
 * 서버가 형제를 찾을 때 조직 전체가 아니라 이 축으로만 읽으면 결과가 같다.
 * 판정 규칙(활동지원·자부담만, 공백 근무자 제외)은 `collectTypeAGroupKeys`와 동일하게 유지한다.
 */
export function collectTypeAWorkerIds(
  schedules: Array<Pick<Schedule, "workerId" | "service">>,
): string[] {
  const workerIds = new Set<string>();
  for (const schedule of schedules) {
    if (!isTypeABonusService(schedule.service)) continue;
    if (isVacantWorkerId(schedule.workerId)) continue;
    workerIds.add(schedule.workerId);
  }
  return [...workerIds];
}

/** 재배분 결과 저장값과 달라진 기존 문서의 bonusHours 갱신 목록 (감사 로그용 원본 포함) */
export function diffTypeASiblingBonusHours(
  members: Schedule[],
  allocation: Map<string, number>,
  skipIds: Set<string>,
): Array<{ schedule: Schedule; bonusHours: number }> {
  const updates: Array<{ schedule: Schedule; bonusHours: number }> = [];
  for (const member of members) {
    if (skipIds.has(member.id)) continue;
    const bonusHours = (allocation.get(member.id) ?? 0) / 60;
    if (Math.abs((member.bonusHours ?? 0) - bonusHours) > 1e-9) {
      updates.push({ schedule: member, bonusHours });
    }
  }
  return updates;
}
