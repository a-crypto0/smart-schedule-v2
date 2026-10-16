// src/domain/schedule/monthlyUsage.ts
// 이월(carryover)·연간 한도 계산용 "월별 사용량 요약".
//
// 달력이 이월을 계산하려고 연초~전월 근무를 통째로 읽던 것을 대체한다. 이월/연간 계산은
// 개별 근무의 시각·근무자를 쓰지 않고 (대상자 × 서비스 × 월)에 귀속된 실근무·가산 합계만
// 쓰므로, 그 합계만 서버에서 집계해 두면 같은 결과를 얻는다.
//
// 월 단위로 집계하는 이유: 자정 넘김 근무의 월 경계 분할(monthlyAttribution)이 이미
// 반영된 값을 담아야 연말(12/31→1/1) 연도 귀속까지 원본과 일치하기 때문이다.

import {
  buildMonthPrefix,
  getBonusHoursForMonthPrefix,
  getHoursForMonthPrefix,
  monthPrefixOf,
  splitHoursByMonth,
} from "@/domain/schedule/monthlyAttribution";
import { getMonthRange, shiftDate } from "@/domain/shared/dateHelpers";
import type { Schedule } from "@/types";

/**
 * 한 달(`year`-`month`)분 요약을 만들려면 읽어야 하는 날짜 범위.
 *
 * 자정 넘김 근무는 시작일과 그 다음 날에 시간이 나뉘고, 하나의 근무는 자정을 한 번만
 * 넘으므로 **어떤 달에 귀속되는 근무는 그 달에 시작했거나 전월 말일에 시작한 것뿐**이다
 * → 앞으로 딱 1일만 더 읽으면 충분하다.
 *
 * `windowStart`를 주면 그보다 앞으로는 나가지 않는다 — 여러 달을 이어 붙일 때
 * 창 전체를 한 번에 계산한 결과와 문서 집합을 정확히 일치시키는 데 쓴다.
 */
export function monthlyUsageFetchRange(
  year: number,
  month: number,
  windowStart?: string,
): { from: string; to: string } {
  const { from, to } = getMonthRange(year, month);
  const contextFrom = shiftDate(from, -1);
  return {
    from: windowStart !== undefined && contextFrom < windowStart ? windowStart : contextFrom,
    to,
  };
}

/**
 * 한 달 monthlyUsage가 의존하는 **근무 소스 월 키** 목록.
 *
 * ⚠️ 조회 범위(`monthlyUsageFetchRange`)에서 그대로 파생한다. 이 달에 귀속되는 근무는
 * "이 달에 시작한 것" + "**전월 말일**에 시작해 자정을 넘긴 것"이므로, 게이트도 두 달을
 * 봐야 한다. 예전에는 게이트가 자기 달 하나뿐이라 3/31 22:00~06:00을 저장해도
 * `schedules-2026-03`만 올라가고 `monthlyUsage-2026-04`는 유효한 것으로 판정돼,
 * **그 근무의 4월 몫이 빠진 사용량**이 계속 나왔다(이월·활동지원 잔여가 적게 잡힌다).
 *
 * 범위에서 파생하므로 나중에 범위를 넓혀도 게이트가 함께 넓어진다 — 둘이 어긋날 수 없다.
 */
export function monthlyUsageSourceMonthKeys(
  year: number,
  month: number,
  windowStart?: string,
): string[] {
  const { from, to } = monthlyUsageFetchRange(year, month, windowStart);
  return [...new Set([from.slice(0, 7), to.slice(0, 7)])];
}

export interface MonthlyUsageEntry {
  clientId: string;
  service: string;
  /** "yyyy-MM" (prefix의 끝 하이픈 제외) */
  month: string;
  /** 해당 월에 귀속된 실근무 시간 합계 */
  hours: number;
  /** 해당 월에 귀속된 가산 시간 합계 */
  bonusHours: number;
}

function entryKey(clientId: string, service: string, month: string): string {
  return `${clientId}|${service}|${month}`;
}

/** "yyyy-MM-" prefix → "yyyy-MM" */
function monthOf(prefix: string): string {
  return prefix.slice(0, 7);
}

/**
 * 근무 목록을 (대상자 × 서비스 × 월) 합계로 접는다.
 * 자정 넘김 근무는 splitHoursByMonth와 동일한 규칙으로 양쪽 월에 나뉘어 들어간다.
 */
export function summarizeMonthlyUsage(
  schedules: Schedule[],
  holidaySet: Set<string> = new Set<string>(),
): MonthlyUsageEntry[] {
  const byKey = new Map<string, MonthlyUsageEntry>();

  for (const schedule of schedules) {
    if (!schedule.clientId || !schedule.service) continue;
    // 시니어 공휴일 자동 카운트 행은 실제 근무가 아니지만, 기존 이월 계산이
    // 원본 배열을 그대로 넣어 왔으므로 여기서도 동일하게 포함한다(동작 보존).
    const months = new Set<string>(
      splitHoursByMonth(schedule).map((part) => part.monthPrefix),
    );
    months.add(monthPrefixOf(schedule.date));

    for (const prefix of months) {
      const hours = getHoursForMonthPrefix(schedule, prefix);
      const bonusHours = getBonusHoursForMonthPrefix(schedule, prefix, holidaySet);
      if (hours === 0 && bonusHours === 0) continue;

      const month = monthOf(prefix);
      const key = entryKey(schedule.clientId, schedule.service, month);
      const existing = byKey.get(key);
      if (existing) {
        existing.hours += hours;
        existing.bonusHours += bonusHours;
      } else {
        byKey.set(key, { clientId: schedule.clientId, service: schedule.service, month, hours, bonusHours });
      }
    }
  }

  return [...byKey.values()].sort(compareMonthlyUsageEntries);
}

function compareMonthlyUsageEntries(a: MonthlyUsageEntry, b: MonthlyUsageEntry): number {
  return a.month.localeCompare(b.month)
    || a.clientId.localeCompare(b.clientId)
    || a.service.localeCompare(b.service);
}

/**
 * 요약에서 `clientIds`의 항목만 새로 계산한 것(`fresh`)으로 바꾼다 — 서버 캐시의 증분 재계산용.
 *
 * 요약 키에 대상자가 들어 있고 근무 1건의 기여는 그 근무 하나로 정해지므로(형제 가산 재배분은
 * 저장 시점에 각 문서의 `bonusHours`로 이미 반영돼 있다), 바뀐 대상자의 근무만 다시 읽어 합쳐도
 * 전체를 다시 계산한 것과 같다. `fresh`는 그 대상자들의 근무를 **전체 계산과 같은 범위로** 읽어
 * 만든 것이어야 한다. 정렬도 `summarizeMonthlyUsage`와 같게 맞춘다.
 */
export function replaceClientsInMonthlyUsage(
  entries: MonthlyUsageEntry[],
  fresh: MonthlyUsageEntry[],
  clientIds: ReadonlySet<string>,
): MonthlyUsageEntry[] {
  return [
    ...entries.filter((entry) => !clientIds.has(entry.clientId)),
    ...fresh.filter((entry) => clientIds.has(entry.clientId)),
  ].sort(compareMonthlyUsageEntries);
}

/**
 * 요약을 합성 근무로 되돌린다.
 * 각 항목당 자정을 넘지 않는 근무 1건을 만들어 두면
 * getHoursForMonthPrefix / getBonusHoursForMonthPrefix / getHoursForYearPrefix가
 * 원본 집계와 같은 값을 돌려준다 → carryover.ts·SummaryPanel은 수정할 필요가 없다.
 */
export function monthlyUsageToSchedules(entries: MonthlyUsageEntry[]): Schedule[] {
  return entries.map((entry, index) => ({
    id: `monthly-usage-${entry.month}-${entry.clientId}-${entry.service}-${index}`,
    clientId: entry.clientId,
    clientName: "",
    workerId: "",
    workerName: "",
    service: entry.service,
    date: `${entry.month}-01`,
    startTime: "00:00",
    endTime: "01:00",
    isOvernightEnd: false,
    hours: entry.hours,
    bonusHours: entry.bonusHours,
  } as Schedule));
}

/** 연간 판정에서 요약에 이미 포함된 전월 경계 근무를 두 번 더하지 않는다. */
export function mergeAnnualUsageContext(history: Schedule[], planned: Schedule[]): Schedule[] {
  const covered = new Set(history
    .filter((schedule) => schedule.id.startsWith("monthly-usage-") && schedule.workerId === "")
    .map((schedule) => entryKey(schedule.clientId, schedule.service, schedule.date.slice(0, 7))));
  const rawIds = new Set(history.filter((schedule) => schedule.workerId !== "").map((schedule) => schedule.id));
  // 월 귀속분으로 나눠야 전월 야간의 이번 달 몫과 12/31→1/1의 연도 몫은 남는다.
  const uncovered = summarizeMonthlyUsage(planned.filter((schedule) => !rawIds.has(schedule.id)))
    .filter((entry) => !covered.has(entryKey(entry.clientId, entry.service, entry.month)));
  return [...history, ...monthlyUsageToSchedules(uncovered)];
}

/** 요약에서 해당 월 이후(포함) 항목을 잘라낸다 — 이월은 "전월까지"만 필요하다. */
export function filterMonthlyUsageBefore(
  entries: MonthlyUsageEntry[],
  year: number,
  month: number,
): MonthlyUsageEntry[] {
  const limit = monthOf(buildMonthPrefix(year, month));
  return entries.filter((entry) => entry.month < limit);
}
