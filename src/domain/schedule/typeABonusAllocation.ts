// src/domain/schedule/typeABonusAllocation.ts
// 활동지원·자부담 가산 일 4h 캡의 공유 배분 — 같은 근무자·같은 날의 여러 근무가 4h를 나눠 갖는다.
// ① 배분(`allocateTypeADayBonusMinutes`)과 근무 창 미리보기 문맥(`applyTypeADayBonusContext`)
// ② 저장·삭제 트랜잭션(api/schedules)이 쓰는 (근무자|날짜) 그룹 키·형제 조회 범위·형제 문서 bonusHours 재배분 차이
// 예전에는 ①이 `workCalculation.ts`에 있어 같은 그룹 키 규칙이 두 파일에 흩어져 있었다(B1-004에서 합쳤다).
// 순수 로직 — 근무 1건의 계산(calcWork·세그먼트 가산)은 `workCalculation.ts`.

import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import { shiftDate } from "@/domain/shared/dateHelpers";
import { toMinutes } from "@/domain/schedule/timeMath";
import {
  calcSegmentBonuses,
  calcWork,
  TYPE_A_DAILY_BONUS_CAP_MINUTES,
  type WorkCalcResult,
} from "@/domain/schedule/workCalculation";
import { buildWorkLabel } from "@/domain/schedule/workHoursDisplay";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

/** 가산 캡을 공유하는 그룹 키 `근무자|날짜` — 배분과 재배분 대상 수집(`typeAUnitGroupKeys`)이 같은 모양을 쓴다. */
function typeAGroupKey(workerId: string, date: string): string {
  return `${workerId}|${date}`;
}

// ── ① 가산 일 4h 캡 공유 배분 ─────────────────────────────────────────────

export interface TypeADayBonusSchedule {
  id: string;
  workerId: string;
  date: string;          // 근무 시작일 — 이 날짜 기준으로 일 한도를 공유한다
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
  service: string;
  // 대상자(Client.splitBonusAtMidnight)가 켜져 있으면 자정 넘김 근무의 가산을
  // 시작일/익일 세그먼트로 나눠 각 달력일 4h 캡에 따로 배분한다. (기본 false)
  splitBonusAtMidnight?: boolean;
}

/**
 * 활동지원·자부담 가산의 일 4h 캡을 "같은 근무자 + 같은 날짜(근무 시작일)" 단위로
 * 합산 적용해 근무별 인정 가산 분을 배분한다. 즉 한 활동지원사가 하루에 인정받는
 * 가산은 담당 대상자가 여럿이어도 합산해 4h까지다(근무자가 다르면 각자 별도 4h).
 *
 * 배분 우선순위: 활동지원 → 자부담 (활동지원에서 이미 인정된 만큼 자부담 한도가 줄어든다).
 * 같은 서비스끼리는 시작 시각 순(동시각이면 id 순)으로 잔여 한도를 소진한다.
 * TYPE_A 외 서비스는 무시하며 반환 Map에 포함하지 않는다.
 *
 * @returns scheduleId → 인정 가산 분(minutes)
 */
export function allocateTypeADayBonusMinutes(
  schedules: TypeADayBonusSchedule[],
  holidaySet: Set<string>,
): Map<string, number> {
  // 근무별 가산을 "배분 단위(unit)"로 펼친다.
  // - 기본 근무: 근무 전체 가산을 시작일 그룹에 한 단위로 넣는다(자정 넘김 야간 포함).
  // - splitBonusAtMidnight 근무: 자정 넘김 세그먼트를 각자의 달력일 그룹에 따로 넣어
  //   날짜별로 4h 캡을 공유한다(한 scheduleId가 두 그룹에 걸칠 수 있다).
  interface BonusUnit {
    scheduleId: string;
    service: string;
    startMin: number;
    uncappedMin: number;
  }
  const groups = new Map<string, BonusUnit[]>();
  const pushUnit = (groupKey: string, unit: BonusUnit) => {
    const group = groups.get(groupKey);
    if (group) group.push(unit);
    else groups.set(groupKey, [unit]);
  };

  for (const schedule of schedules) {
    if (!isTypeABonusService(schedule.service)) continue;
    // 미배정 근무는 근무자별 일 4시간 캡 그룹에서 제외한다.
    // 그룹에 없는 일정의 가산은 호출부가 calcWork 결과로 처리한다.
    if (isVacantWorkerId(schedule.workerId)) continue;
    const segments = calcSegmentBonuses({
      date: schedule.date,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      service: schedule.service,
      isOvernightEnd: schedule.isOvernightEnd ?? false,
    }, holidaySet);

    if (schedule.splitBonusAtMidnight) {
      for (const seg of segments) {
        if (seg.bonusMin <= 0) continue;
        pushUnit(typeAGroupKey(schedule.workerId, seg.date), {
          scheduleId: schedule.id,
          service: schedule.service,
          startMin: seg.startMin,
          uncappedMin: seg.bonusMin,
        });
      }
    } else {
      pushUnit(typeAGroupKey(schedule.workerId, schedule.date), {
        scheduleId: schedule.id,
        service: schedule.service,
        startMin: toMinutes(schedule.startTime),
        uncappedMin: segments.reduce((s, seg) => s + seg.bonusMin, 0),
      });
    }
  }

  const allocated = new Map<string, number>();
  for (const group of groups.values()) {
    group.sort((a, b) => {
      const priorityA = a.service === "자부담" ? 1 : 0;
      const priorityB = b.service === "자부담" ? 1 : 0;
      if (priorityA !== priorityB) return priorityA - priorityB;
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return a.scheduleId.localeCompare(b.scheduleId);
    });

    let remaining = TYPE_A_DAILY_BONUS_CAP_MINUTES;
    for (const unit of group) {
      const minutes = Math.min(unit.uncappedMin, remaining);
      // 한 scheduleId가 여러 그룹(날짜)에 걸치면 각 그룹 인정분을 합산한다.
      allocated.set(unit.scheduleId, (allocated.get(unit.scheduleId) ?? 0) + minutes);
      remaining -= minutes;
    }
  }
  return allocated;
}

/** 미배정 근무는 근무자별 배분 대상이 아니므로 자체 계산 가산을 유지한다. */
export function allocatedOrUncappedTypeABonusMinutes(
  schedule: TypeADayBonusSchedule,
  allocation: ReadonlyMap<string, number>,
  holidaySet: Set<string>,
): number {
  const allocated = allocation.get(schedule.id);
  if (allocated !== undefined) return allocated; // 명시적인 0은 캡 소진 결과다.
  return isVacantWorkerId(schedule.workerId)
    ? calcWork({ ...schedule, isOvernightEnd: schedule.isOvernightEnd ?? false }, holidaySet).bonusMinutes
    : 0;
}

/**
 * calcWork 결과에 "같은 근무자·같은 날짜"의 다른 활동지원·자부담 근무까지 고려한
 * 일 한도 공유 배분을 반영한다. TYPE_A 외 서비스면 원본 결과를 그대로 반환한다.
 * target.id가 있으면 sameDaySchedules에서 자기 자신을 제외한다(수정 미리보기용).
 */
export function applyTypeADayBonusContext(
  result: WorkCalcResult,
  target: Omit<TypeADayBonusSchedule, "id"> & { id?: string },
  sameDaySchedules: TypeADayBonusSchedule[],
  holidaySet: Set<string>,
): WorkCalcResult {
  if (!isTypeABonusService(target.service)) return result;

  const targetId = target.id ?? "__bonus-context-target__";
  const allocation = allocateTypeADayBonusMinutes([
    ...sameDaySchedules.filter((schedule) => schedule.id !== targetId),
    { ...target, id: targetId },
  ], holidaySet);

  const bonusMinutes = allocatedOrUncappedTypeABonusMinutes(
    { ...target, id: targetId }, allocation, holidaySet,
  );
  if (bonusMinutes === result.bonusMinutes) return result;

  const totalMinutes = result.effectiveMinutes + bonusMinutes;
  return {
    ...result,
    bonusMinutes,
    totalMinutes,
    bonusHours: bonusMinutes / 60,
    totalHours: totalMinutes / 60,
    label: buildWorkLabel(result.effectiveMinutes, bonusMinutes, target.service),
  };
}

// ── ② 저장·삭제 트랜잭션의 형제 재배분 ─────────────────────────────────────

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
 * 저장(POST)·삭제(DELETE) 두 경로가 이 상수를 함께 본다 — 각자 숫자를 들면 한쪽만 ±1로 남는다
 * (docs/errors.md 2026-08-09 자정 분할 가산 재배분).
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
  const keys = [typeAGroupKey(schedule.workerId, schedule.date)];
  if (schedule.splitBonusAtMidnight === true && schedule.isOvernightEnd === true) {
    keys.push(typeAGroupKey(schedule.workerId, shiftDate(schedule.date, 1)));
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
interface TypeAReallocationSet<T> {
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
function typeAReallocationSet<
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

/**
 * 가산 캡 그룹 재배분 — 저장(POST)·삭제(DELETE) 두 경로가 이 함수 하나를 부른다(A3-040).
 *
 * 계산 입력은 읽어 온 근무 전체(`typeAReallocationSet`의 pool), 기록 대상은 관여 그룹 구성원 중 값이 달라진 것만이다.
 * - 저장: `schedules` = 계획한 근무 전체(저장 항목 포함), `pendingIds` = 저장 항목. 저장 항목의 값은 `allocation`에서
 *   직접 꺼내 문서에 쓰므로 형제 갱신에서는 뺀다(같은 문서를 두 번 쓰지 않는다).
 * - 삭제: `schedules` = 지운 근무를 뺀 나머지, `pendingIds` 없음. 풀린 한도가 남은 형제에게 되살아난다.
 *
 * ⚠️ 두 경로가 따로 조립하던 시절 삭제 경로만 조회 범위가 ±1이었다 — 조회 범위(`TYPE_A_SIBLING_DATE_PADDING`)와
 * 이 계산을 함께 맞춰야 형제 값이 맞는다.
 */
export function reallocateTypeASiblings(
  schedules: Schedule[],
  groupKeys: Set<string>,
  holidaySet: Set<string>,
  pendingIds: Set<string> = new Set(),
): { allocation: Map<string, number>; siblingUpdates: Array<{ schedule: Schedule; bonusHours: number }> } {
  const { pool, members } = typeAReallocationSet(schedules, groupKeys);
  const allocation = allocateTypeADayBonusMinutes(pool, holidaySet);
  return { allocation, siblingUpdates: diffTypeASiblingBonusHours(members, allocation, pendingIds) };
}
