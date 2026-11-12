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

import { getBonusMinutesByDate, splitShiftWork } from "@/domain/schedule/workCalculation";

export interface MonthAttributableSchedule {
  date: string;             // yyyy-MM-dd (근무 시작일)
  startTime: string;        // HH:mm
  endTime: string;          // HH:mm
  isOvernightEnd?: boolean; // 익일 종료 여부
  hours?: number;           // 저장된 실근무 시간 (휴게 공제 후)
  service?: string;
  bonusHours?: number;
  /** "휴게시간 추가" 시각 — 있으면 자정 앞뒤로 휴게가 실제로 빠진 만큼 귀속을 나눈다 */
  breakStart?: string;
  breakEnd?: string;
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
 * 근무의 실근무 시간을 월별로 귀속시켜 반환한다.
 * - 월 경계를 넘지 않으면 전량 시작일 달 1건.
 * - 월 경계를 넘으면 자정 기준 앞/뒤 구간의 raw 분 비율로 저장 시간(hours)을 안분한다.
 *   활동지원·자부담은 휴게 공제가 없어 안분 = 정확한 자정 분할이며, 휴게 공제가 있는
 *   서비스(돌봄코치·일용근로)는 공제를 구간 길이 비율로 나눈 값이 된다.
 *   두 구간의 합은 항상 원본 hours와 일치한다(앞 구간만 반올림, 뒤는 잔여).
 */
export function splitHoursByMonth(
  s: MonthAttributableSchedule,
): Array<{ monthPrefix: string; hours: number }> {
  const hours = s.hours ?? 0;
  if (!crossesMonthBoundary(s)) {
    return [{ monthPrefix: monthPrefixOf(s.date), hours }];
  }
  let seg1Raw = 1440 - toMin(s.startTime); // 시작 ~ 자정
  let seg2Raw = toMin(s.endTime);          // 자정 ~ 종료(익일)
  // 지정 휴게가 있으면 그 시각이 속한 쪽에서 빼고 나눈다(23:00~07:00에 01~03시 휴게 → 1h : 5h).
  if (s.service && s.breakStart && s.breakEnd) {
    const segs = splitShiftWork({ ...s, service: s.service });
    if (segs.length === 2) {
      seg1Raw = Math.max(0, segs[0].effectiveMinutes);
      seg2Raw = Math.max(0, segs[1].effectiveMinutes);
    }
  }
  const totalRaw = seg1Raw + seg2Raw;
  if (totalRaw <= 0) {
    return [{ monthPrefix: monthPrefixOf(s.date), hours }];
  }
  const firstHours = Math.round((hours * seg1Raw / totalRaw) * 100) / 100;
  const secondHours = Math.round((hours - firstHours) * 100) / 100;
  return [
    { monthPrefix: monthPrefixOf(s.date), hours: firstHours },
    { monthPrefix: monthPrefixOf(nextDayStr(s.date)), hours: secondHours },
  ];
}

function roundHours(hours: number): number {
  return Math.round(hours * 1_000_000) / 1_000_000;
}

/**
 * 저장된 최종 가산 합계를 자정 전·후의 실제 가산 발생 비중으로 월별 안분한다.
 * 공휴일 정보나 서비스가 없는 과거 자료는 자정 전·후 원시 근무시간 비중으로
 * 대체하며, 두 월의 합은 항상 저장된 bonusHours와 같다.
 */
export function splitBonusHoursByMonth(
  s: MonthAttributableSchedule,
  holidaySet: Set<string> = new Set<string>(),
): Array<{ monthPrefix: string; hours: number }> {
  const bonusHours = s.bonusHours ?? 0;
  if (!crossesMonthBoundary(s)) {
    return [{ monthPrefix: monthPrefixOf(s.date), hours: bonusHours }];
  }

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
      breakStart: s.breakStart,
      breakEnd: s.breakEnd,
    }, holidaySet)) {
      if (portion.date === s.date) firstWeight += portion.bonusMinutes;
      if (portion.date === nextDate) secondWeight += portion.bonusMinutes;
    }
  }

  if (firstWeight + secondWeight <= 0) {
    firstWeight = 1440 - toMin(s.startTime);
    secondWeight = toMin(s.endTime);
  }
  const totalWeight = firstWeight + secondWeight;
  if (totalWeight <= 0) {
    return [{ monthPrefix: monthPrefixOf(s.date), hours: bonusHours }];
  }

  const firstHours = roundHours(bonusHours * firstWeight / totalWeight);
  // 뒤 구간은 반올림한 앞 구간을 뺀 잔여로 두어 저장된 총합을 보존한다.
  const secondHours = bonusHours - firstHours;
  return [
    { monthPrefix: monthPrefixOf(s.date), hours: firstHours },
    { monthPrefix: monthPrefixOf(nextDate), hours: secondHours },
  ];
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
