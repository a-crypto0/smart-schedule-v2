// src/domain/schedule/typeABonusAllocation.ts
// 활동지원·자부담 가산 일 4h 캡의 (근무자|날짜) 그룹 키와 형제 문서 bonusHours 재배분 차이 계산.
// 순수 로직 — 서버 트랜잭션(api/schedules)이 allocateTypeADayBonusMinutes와 함께 사용한다.

import { shiftDate } from "@/domain/shared/dateHelpers";
import { isTypeABonusService } from "@/domain/schedule/workCalculation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

/**
 * 가산 캡 재배분을 위해 형제를 읽어야 하는, 근무 1건 기준 앞뒤 일수.
 *
 * ⚠️ **±1로는 모자라다.** 자정 분할(splitBonusAtMidnight) 근무는 시작일과 익일 두 그룹에
 * 걸치므로, D에서 시작한 변경이 D+1의 형제를 재배분 대상으로 끌어들이고, 그 형제는
 * 자기 D+2 그룹의 구성원 전체가 있어야 제 몫을 계산할 수 있다(반대 방향도 같다).
 * 구성원이 빠진 채 계산하면 그 형제가 4h 캡을 독차지한 값이 **문서에 저장된다** —
 * 계산이 아니라 기록이라 급여·자부담 명세서에 그대로 나가고 감사 로그에는 평범한
 * `schedule.update`로 남는다.
 *
 * 저장(POST)·삭제(DELETE) 두 경로가 이 상수를 함께 본다. 예전에는 각자 숫자를 들고 있어
 * 삭제 경로만 ±1인 채로 남아 있었다.
 */
export const TYPE_A_SIBLING_DATE_PADDING = 2;

/**
 * 가산 캡 재배분에 필요한 날짜들(오름차순·중복 제거).
 * 조회 범위는 `[첫 날짜, 마지막 날짜]`이고, 공휴일은 마지막 날짜의 **익일**까지 읽어야 한다
 * (자정 넘김 세그먼트가 그날을 넘어간다).
 */
export function typeASiblingDates(dates: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const date of dates) {
    for (let offset = -TYPE_A_SIBLING_DATE_PADDING; offset <= TYPE_A_SIBLING_DATE_PADDING; offset += 1) {
      out.add(shiftDate(date, offset));
    }
  }
  return [...out].sort();
}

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

/** 재배분 계산에 넣을 전체 풀과, 그중 값이 바뀔 수 있어 **기록 대상**이 되는 근무. */
export interface TypeAReallocationSet<T> {
  /**
   * `allocateTypeADayBonusMinutes`에 넘길 전체 풀.
   * ⚠️ 여기서 구성원이 빠지면 남은 쪽이 4h 캡을 독차지한 값으로 계산된다.
   */
  pool: T[];
  /** 이번 변경으로 소속 그룹의 구성이 달라진 근무 — 이것만 문서에 쓴다. */
  members: T[];
}

/**
 * 가산 재배분의 **계산 입력**과 **기록 대상**을 나눈다.
 *
 * 한 근무의 인정 가산은 자기가 속한 그룹(1~2개)의 구성원에만 달려 있다. 그래서
 * 기록할 대상은 "관여 그룹에 속한 근무"로 충분하지만, **계산에는 그 근무가 속한 그룹의
 * 다른 구성원까지 전부** 들어가야 한다.
 *
 * ⚠️ 예전에는 두 집합이 같았다. 관여 그룹에 걸친 자정 분할 형제는 익일 그룹도 함께
 * 갖는데, 그 익일 그룹의 다른 구성원은 관여 그룹에 걸치지 않아 계산에서 빠졌다 →
 * 형제가 익일 캡을 독차지한 값이 **문서에 저장됐다**. 조회 범위를 넓히는 것만으로는
 * 고쳐지지 않는다(읽어도 계산에 안 넣으면 같다).
 *
 * 전이적으로 더 넓힐 필요는 없다 — 그룹별 배분이 서로 독립적이라 기록 대상의 그룹만
 * 완전하면 값이 맞는다.
 */
export function typeAReallocationSet<
  T extends Pick<Schedule, "workerId" | "date" | "service" | "isOvernightEnd" | "splitBonusAtMidnight">,
>(readSchedules: T[], groupKeys: Set<string>): TypeAReallocationSet<T> {
  const pool = readSchedules.filter((schedule) =>
    isTypeABonusService(schedule.service) && !isVacantWorkerId(schedule.workerId));
  const members = pool.filter((schedule) =>
    typeAUnitGroupKeys(schedule).some((key) => groupKeys.has(key)));
  return { pool, members };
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
