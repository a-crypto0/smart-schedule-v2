// src/domain/schedule/timeMath.ts
// 근무 시간 계산의 바닥 연산 — "HH:MM" 파싱, 구간 겹침, 야간대, 자정 분할, 일요일 판정.
//
// 이 조각들은 workCalculation(바우처·가산)과 payroll(급여)이 각각 따로 구현하고 있었다.
// 자정 분할처럼 미묘한 규칙이 두 벌로 존재하면 한쪽만 고쳐져 조용히 어긋난다
// (2026-08 자정 분할 가산 버그가 정확히 그 유형이었다 — docs/errors.md).
// 계산 규칙이 아니라 "시간 산수"만 담는다. 서비스별 규칙은 각 도메인 모듈에 남긴다.

import { shiftDate } from "@/domain/shared/dateHelpers";

export const MINUTES_PER_DAY = 1440;
/** 야간 가산 구간: 22:00~24:00 + 00:00~06:00 */
const NIGHT_EVENING_START_MIN = 22 * 60;
const NIGHT_MORNING_END_MIN = 6 * 60;

/** "HH:MM" → 자정으로부터의 분 */
export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** 두 분 구간이 겹치는 길이(분). 겹치지 않으면 0. */
export function minuteOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/** 하루 안의 [startMin, endMin) 구간 중 야간대(22~06)에 걸치는 분 */
export function nightMinutes(startMin: number, endMin: number): number {
  return minuteOverlap(startMin, endMin, NIGHT_EVENING_START_MIN, MINUTES_PER_DAY)
    + minuteOverlap(startMin, endMin, 0, NIGHT_MORNING_END_MIN);
}

export function isSundayDate(date: string): boolean {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).getDay() === 0;
}

/**
 * 지정 휴게 구간 — 근무 시작일 00:00부터 센 절대 분(자정 넘김이면 1440 이상).
 * 근무 창의 "휴게시간 추가"로 적은 시간대다.
 */
export interface BreakWindow {
  startMin: number;
  endMin: number;
}

/**
 * 근무 시각과 휴게 시각("HH:MM")을 절대 분 구간으로 바꾼다. 휴게가 근무 안에 있지 않으면 null.
 * 자정 넘김 근무에서는 근무 시작보다 이른 휴게 시각을 익일로 본다
 * (예: 21:00~익06:00 근무의 01:00~03:00 휴게 → 1500~1620).
 */
export function resolveBreakWindow(
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
  breakStart: string,
  breakEnd: string,
): BreakWindow | null {
  const shiftStart = toMinutes(startTime);
  const shiftEnd = toMinutes(endTime) + (isOvernightEnd ? MINUTES_PER_DAY : 0);
  const rawStart = toMinutes(breakStart);
  const rawEnd = toMinutes(breakEnd);
  if (![shiftStart, shiftEnd, rawStart, rawEnd].every(Number.isFinite)) return null;
  const startMin = rawStart + (isOvernightEnd && rawStart < shiftStart ? MINUTES_PER_DAY : 0);
  let endMin = rawEnd + (isOvernightEnd && rawEnd < shiftStart ? MINUTES_PER_DAY : 0);
  // 휴게 자체가 자정을 넘는 경우(23:30~00:30)
  if (isOvernightEnd && endMin <= startMin && rawEnd + MINUTES_PER_DAY > startMin) endMin = rawEnd + MINUTES_PER_DAY;
  // 근무 전체가 휴게면 실근무 0시간 근무가 저장된다 — 휴게는 근무보다 짧아야 한다.
  if (startMin < shiftStart || endMin > shiftEnd || endMin <= startMin) return null;
  if (endMin - startMin >= shiftEnd - shiftStart) return null;
  return { startMin, endMin };
}

/** 자정으로 나뉜 근무 구간. 자정 넘김이 아니면 항상 1개. */
export interface TimeSegment {
  date: string;
  startMin: number;
  endMin: number;
  /** 휴게 공제 전 원시 분 */
  rawMinutes: number;
}

/**
 * 근무를 달력일 경계(자정)로 나눈다. 가산·급여·월 귀속이 모두 이 분할을 기준으로 하므로
 * 구현이 하나여야 한다.
 */
export function splitAtMidnight(
  date: string,
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): TimeSegment[] {
  const startMin = toMinutes(startTime);
  const endMin = toMinutes(endTime);

  if (!isOvernightEnd) {
    return [{ date, startMin, endMin, rawMinutes: Math.max(0, endMin - startMin) }];
  }

  const segments: TimeSegment[] = [];
  const firstRaw = MINUTES_PER_DAY - startMin;
  if (firstRaw > 0) {
    segments.push({ date, startMin, endMin: MINUTES_PER_DAY, rawMinutes: firstRaw });
  }
  if (endMin > 0) {
    segments.push({ date: shiftDate(date, 1), startMin: 0, endMin, rawMinutes: endMin });
  }
  return segments;
}
