// src/domain/schedule/typeABonusAllocation.ts
// 활동지원·자부담 가산 일 4h 캡의 (근무자|날짜) 그룹 키와 형제 문서 bonusHours 재배분 차이 계산.
// 순수 로직 — 서버 트랜잭션(api/schedules)이 allocateTypeADayBonusMinutes와 함께 사용한다.

import { shiftDate } from "@/domain/shared/dateHelpers";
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
