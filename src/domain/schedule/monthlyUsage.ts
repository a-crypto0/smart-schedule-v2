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
import type { Schedule } from "@/types";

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

  return [...byKey.values()].sort((a, b) =>
    a.month.localeCompare(b.month)
    || a.clientId.localeCompare(b.clientId)
    || a.service.localeCompare(b.service));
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

/** 요약에서 해당 월 이후(포함) 항목을 잘라낸다 — 이월은 "전월까지"만 필요하다. */
export function filterMonthlyUsageBefore(
  entries: MonthlyUsageEntry[],
  year: number,
  month: number,
): MonthlyUsageEntry[] {
  const limit = monthOf(buildMonthPrefix(year, month));
  return entries.filter((entry) => entry.month < limit);
}
