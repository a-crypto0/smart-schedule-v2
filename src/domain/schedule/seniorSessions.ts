// src/domain/schedule/seniorSessions.ts
// 시니어 회차 집계 — 월 회차 수와 평일 공휴일 자동 카운트.
//
// 근무 "시간" 계산(가산·휴게·자정 분할)과는 축이 다르다. 시니어는 시간이 아니라
// 회차로 한도를 관리하고, 공휴일에는 근무하지 않아도 회차가 소진된 것으로 본다.
// 예전에는 workCalculation.ts 맨 아래에 붙어 있었다(그 파일 중간에 import가 끼어 있었다).
import type { Schedule } from "@/types";
import { countsSessions } from "@/domain/service/serviceRegistry";

/**
 * 시니어 서비스 월 회차 계산
 * 해당 월·해당 대상자의 시니어 일정 건수를 모두 합산한다.
 * (실제 근무 기록 + isPublicHolidaySession=true 인 공휴일 자동 카운트 포함.
 *  요일 구분 없이 한 건당 1회차로 집계하며, 회차 한도(getSeniorSessionLimit)는
 *  소프트 경고 용도로만 사용된다.)
 */
export function getSeniorSessionCount(
  clientId: string,
  year: number,
  month: number,
  schedules: Schedule[],
): number {
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;

  return schedules.filter((s) => {
    if (s.clientId !== clientId || !countsSessions(s.service) || !s.date.startsWith(monthPrefix)) {
      return false;
    }
    // 실제 근무 또는 공휴일 자동 포함
    return true;
  }).length;
}

/**
 * 시니어 평일(월~금) 공휴일 자동 카운트.
 * 시니어는 공휴일에 근무하지 않으므로, 그 달의 평일 공휴일 중 해당 대상자에게
 * 시니어 일정이 없는 날의 수를 반환한다. 호출부는 이 수만큼 배정(한도)을 차감해
 * "근무를 넣지 않아도 공휴일이 회차를 소진한 것"으로 표시한다.
 * (토·일 공휴일은 시니어 근무일이 아니므로 제외한다.)
 */
export function getSeniorHolidayAutoCount(
  clientId: string,
  year: number,
  month: number,
  schedules: Schedule[],
  holidaySet: Set<string>,
): number {
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
  const seniorDates = new Set(
    schedules
      .filter((s) => s.clientId === clientId && countsSessions(s.service) && s.date.startsWith(monthPrefix))
      .map((s) => s.date),
  );

  let count = 0;
  for (const date of holidaySet) {
    if (!date.startsWith(monthPrefix)) continue;
    const [y, mo, d] = date.split("-").map(Number);
    const weekday = new Date(y, mo - 1, d).getDay(); // 0=일 … 6=토, 1~5 = 월~금
    if (weekday < 1 || weekday > 5) continue;
    if (seniorDates.has(date)) continue; // 이미 근무가 있는 공휴일은 실적으로 이미 집계됨
    count += 1;
  }
  return count;
}
