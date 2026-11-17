// src/domain/schedule/timeMath.ts
// 근무 시간 계산의 바닥 연산 — "HH:MM" 파싱, 구간 겹침, 야간대, 자정 분할(일요일 판정은 shared/dateHelpers).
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

/**
 * 시작일 0시부터 잇는 분 축의 구간 [startMin, endMin)이 야간대(22~06)에 걸치는 분. 자정을 넘기면 endMin이
 * 1440을 넘는다(익일 06시까지만 본다). 근무를 자정으로 나누지 않고 한 덩어리로 보는 주거코치 급여가 쓴다.
 */
export function nightMinutesOnSpan(startMin: number, endMin: number): number {
  return minuteOverlap(startMin, endMin, NIGHT_EVENING_START_MIN, MINUTES_PER_DAY)
    + minuteOverlap(startMin, endMin, MINUTES_PER_DAY, MINUTES_PER_DAY + NIGHT_MORNING_END_MIN)
    + minuteOverlap(startMin, endMin, 0, NIGHT_MORNING_END_MIN);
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
