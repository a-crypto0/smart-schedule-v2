// src/domain/schedule/monthlyAttribution.ts
// 월 단위 실근무 귀속 — 자정(00시) 기준으로 월 경계를 넘는 근무를 나눈다.
//
// 월말 익일 근무(예: 7/31 22:00 ~ 8/1 08:00)의 실근무(hours)를 시작일 달과
// 다음 달에 각각 귀속시켜 바우처 "월 한도" 계산과 맞춘다. 달력 카드·문서(date)는
// 종전대로 시작일 기준 1건이며, 현황(SummaryPanel)·이월(carryover) 등 월 한도
// 계산에서만 이 헬퍼로 귀속을 나눈다.
//
// 가산(bonusHours)도 현황·바우처 한도 계산에서는 실제 발생 비중으로 자정 분할한다.
// 건수·급여(월급여/명세서)는 시작일(문서 date) 기준을 유지한다.

import { getBonusMinutesByDate } from "@/domain/schedule/workCalculation";
import { MINUTES_PER_DAY } from "@/domain/schedule/timeMath";
import { round2 } from "@/domain/shared/rounding";

interface MonthAttributableSchedule {
  date: string;             // yyyy-MM-dd (근무 시작일)
  startTime: string;        // HH:mm
  endTime: string;          // HH:mm
  isOvernightEnd?: boolean; // 익일 종료 여부
  hours?: number;           // 저장된 실근무 시간 (휴게 공제 후)
  service?: string;
  bonusHours?: number;
}

/** "yyyy-MM-dd" → "yyyy-MM-" (월 prefix) */
export function monthPrefixOf(date: string): string {
  return date.slice(0, 8);
}

/** yyyy·M(1~12) → "yyyy-MM-" */
export function buildMonthPrefix(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}-`;
}

function toMin(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function nextDayStr(date: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  const dt = new Date(y, mo - 1, d + 1);
  return [
    dt.getFullYear(),
    String(dt.getMonth() + 1).padStart(2, "0"),
    String(dt.getDate()).padStart(2, "0"),
  ].join("-");
}

/** 자정 넘김 근무가 월 경계(말일 → 다음 달 1일)를 넘는지 */
export function crossesMonthBoundary(s: MonthAttributableSchedule): boolean {
  if (!s.isOvernightEnd) return false;
  return monthPrefixOf(nextDayStr(s.date)) !== monthPrefixOf(s.date);
}

/**
 * 근무의 실근무 시간을 자정에서 나눈 날짜별 몫 — 자정을 넘지 않으면 시작일 1건.
 * 자정 넘김이면 자정 앞/뒤 구간의 raw 분 비율로 저장 시간(hours)을 안분한다.
 *   활동지원·자부담은 휴게 공제가 없어 안분 = 정확한 자정 분할이며, 휴게 공제가 있는
 *   서비스(돌봄코치·일용근로)는 공제를 구간 길이 비율로 나눈 값이 된다.
 *   두 구간의 합은 항상 원본 hours와 일치한다(앞 구간만 반올림, 뒤는 잔여).
 * 월 귀속(`splitHoursByMonth`)과 오늘 기준 잔액(오늘 0시에서 나눈다 — 설계 D6-11)이 같은 몫을 쓴다.
 */
export function splitHoursByDate(
  s: MonthAttributableSchedule,
): Array<{ date: string; hours: number }> {
  const hours = s.hours ?? 0;
  if (!s.isOvernightEnd) return [{ date: s.date, hours }];
  const seg1Raw = MINUTES_PER_DAY - toMin(s.startTime); // 시작 ~ 자정
  const seg2Raw = toMin(s.endTime);          // 자정 ~ 종료(익일)
  const totalRaw = seg1Raw + seg2Raw;
  if (totalRaw <= 0) return [{ date: s.date, hours }];
  const firstHours = round2(hours * seg1Raw / totalRaw);
  const secondHours = round2(hours - firstHours);
  return [
    { date: s.date, hours: firstHours },
    { date: nextDayStr(s.date), hours: secondHours },
  ];
}

/**
 * 근무의 실근무 시간을 월별로 귀속시켜 반환한다.
 * - 월 경계를 넘지 않으면 전량 시작일 달 1건.
 * - 월 경계를 넘으면 자정에서 나눈 날짜별 몫(`splitHoursByDate`)을 그 날짜의 달에 둔다.
 */
export function splitHoursByMonth(
  s: MonthAttributableSchedule,
): Array<{ monthPrefix: string; hours: number }> {
  if (!crossesMonthBoundary(s)) {
    return [{ monthPrefix: monthPrefixOf(s.date), hours: s.hours ?? 0 }];
  }
  return splitHoursByDate(s).map((entry) => ({ monthPrefix: monthPrefixOf(entry.date), hours: entry.hours }));
}

function roundHours(hours: number): number {
  return Math.round(hours * 1_000_000) / 1_000_000;
}

/**
 * 저장된 최종 가산 합계를 자정 전·후의 실제 가산 발생 비중으로 날짜별 안분한다 — 자정을 넘지 않으면 시작일 1건.
 * 공휴일 정보나 서비스가 없는 과거 자료는 자정 전·후 원시 근무시간 비중으로
 * 대체하며, 두 날짜의 합은 항상 저장된 bonusHours와 같다.
 */
export function splitBonusHoursByDate(
  s: MonthAttributableSchedule,
  holidaySet: Set<string> = new Set<string>(),
): Array<{ date: string; hours: number }> {
  const bonusHours = s.bonusHours ?? 0;
  if (!s.isOvernightEnd) return [{ date: s.date, hours: bonusHours }];

  const nextDate = nextDayStr(s.date);
  let firstWeight = 0;
  let secondWeight = 0;
  if (s.service) {
    for (const portion of getBonusMinutesByDate({
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      service: s.service,
      isOvernightEnd: s.isOvernightEnd ?? false,
    }, holidaySet)) {
      if (portion.date === s.date) firstWeight += portion.bonusMinutes;
      if (portion.date === nextDate) secondWeight += portion.bonusMinutes;
    }
  }

  if (firstWeight + secondWeight <= 0) {
    firstWeight = MINUTES_PER_DAY - toMin(s.startTime);
    secondWeight = toMin(s.endTime);
  }
  const totalWeight = firstWeight + secondWeight;
  if (totalWeight <= 0) return [{ date: s.date, hours: bonusHours }];

  const firstHours = roundHours(bonusHours * firstWeight / totalWeight);
  // 뒤 구간은 반올림한 앞 구간을 뺀 잔여로 두어 저장된 총합을 보존한다.
  const secondHours = bonusHours - firstHours;
  return [
    { date: s.date, hours: firstHours },
    { date: nextDate, hours: secondHours },
  ];
}

/** 저장된 가산을 월별로 귀속시켜 반환한다 — 월 경계를 넘을 때만 날짜별 몫(`splitBonusHoursByDate`)을 그 날짜의 달에 둔다. */
export function splitBonusHoursByMonth(
  s: MonthAttributableSchedule,
  holidaySet: Set<string> = new Set<string>(),
): Array<{ monthPrefix: string; hours: number }> {
  if (!crossesMonthBoundary(s)) {
    return [{ monthPrefix: monthPrefixOf(s.date), hours: s.bonusHours ?? 0 }];
  }
  return splitBonusHoursByDate(s, holidaySet)
    .map((entry) => ({ monthPrefix: monthPrefixOf(entry.date), hours: entry.hours }));
}

/** 해당 월("yyyy-MM-" prefix)에 귀속되는 실근무 시간 */
export function getHoursForMonthPrefix(
  s: MonthAttributableSchedule,
  monthPrefix: string,
): number {
  const entry = splitHoursByMonth(s).find((e) => e.monthPrefix === monthPrefix);
  return entry?.hours ?? 0;
}

/** 해당 월("yyyy-MM-" prefix)에 귀속되는 가산 시간 */
export function getBonusHoursForMonthPrefix(
  s: MonthAttributableSchedule,
  monthPrefix: string,
  holidaySet: Set<string> = new Set<string>(),
): number {
  const entry = splitBonusHoursByMonth(s, holidaySet).find((e) => e.monthPrefix === monthPrefix);
  return entry?.hours ?? 0;
}

/** 해당 연도("yyyy-")에 귀속되는 실근무 시간 — 연 경계(12/31→1/1) 자정 분할 포함 */
export function getHoursForYearPrefix(
  s: MonthAttributableSchedule,
  yearPrefix: string,
): number {
  return splitHoursByMonth(s)
    .filter((e) => e.monthPrefix.startsWith(yearPrefix))
    .reduce((sum, e) => sum + e.hours, 0);
}

/** `fromDate` 이상 `beforeDate` 미만("yyyy-MM-dd") 날짜에 귀속되는 실근무 — 자정 넘김은 날짜별 몫으로 나눠 센다. */
export function getHoursBetweenDates(
  s: MonthAttributableSchedule,
  fromDate: string,
  beforeDate: string,
): number {
  return splitHoursByDate(s)
    .filter((entry) => entry.date >= fromDate && entry.date < beforeDate)
    .reduce((sum, entry) => sum + entry.hours, 0);
}

/** `fromDate` 이상 `beforeDate` 미만 날짜에 귀속되는 가산 — `getHoursBetweenDates`와 같은 날짜 몫. */
export function getBonusHoursBetweenDates(
  s: MonthAttributableSchedule,
  fromDate: string,
  beforeDate: string,
  holidaySet: Set<string> = new Set<string>(),
): number {
  return splitBonusHoursByDate(s, holidaySet)
    .filter((entry) => entry.date >= fromDate && entry.date < beforeDate)
    .reduce((sum, entry) => sum + entry.hours, 0);
}
