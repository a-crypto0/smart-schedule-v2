// src/utils/carryover.ts
// 바우처 이월 및 연간 통계 계산

import { getBonusHoursForMonthPrefix, getHoursForMonthPrefix, getHoursForYearPrefix } from "@/domain/schedule/monthlyAttribution";
import type { Schedule, Client } from "@/types";

/**
 * 활동지원(복지부)만 이월 가능.
 * targetMonth에 이월되는 시간을 반환.
 * - targetMonth가 시작월이면 client.활동지원InitialCarryover 사용
 * - 이후 월부터는 전월 잔여 자동 계산
 * - 잔여 < 0.5h → 0으로 처리
 * - 이월 시작월(활동지원CarryoverStartMonth)이 1월이 아니면 사이클이 연도 경계를
 *   넘을 수 있다. 예) 시작월 10월 + 다음 해 2월 조회 → 전년 10·11·12월 + 당해 1월을
 *   누적한다. 이를 위해 (연, 월)을 함께 증가시키며 실제 연도로 prefix를 만든다.
 *   (cross-year 사이클을 정확히 계산하려면 호출 측이 historicalSchedules에 전년도
 *   해당 월부터의 데이터를 포함해 전달해야 한다.)
 */
export function calcActiveSupportCarryover(
  clientId: string,
  monthlyBase: number,
  client: Client,
  historicalSchedules: Schedule[],
  targetYear: number,
  targetMonth: number,
  holidaySet: Set<string> = new Set<string>(),
): number {
  const startMonth = client.활동지원CarryoverStartMonth ?? 1; // 미설정 시 1월
  const initial = client.활동지원InitialCarryover ?? 0;

  // 시작월이면 초기값 사용 (어느 연도이든 사이클 시작점)
  if (targetMonth === startMonth) {
    return initial;
  }

  // 사이클 시작 연도: targetMonth가 시작월 이후면 같은 해, 이전이면 전년도
  const cycleStartYear = targetMonth > startMonth ? targetYear : targetYear - 1;

  let balance = initial;
  // (cycleStartYear, startMonth)부터 (targetYear, targetMonth) 직전까지 월별 누적
  let y = cycleStartYear;
  let m = startMonth;
  while (!(y === targetYear && m === targetMonth)) {
    const prefix = `${y}-${String(m).padStart(2, "0")}-`;
    // 월말 익일 근무는 자정(00시) 기준으로 나눠 각 월에 귀속시킨다 — 월 한도 정합.
    // (getHoursForMonthPrefix가 시작일 달/다음 달 귀속분을 함께 처리하므로
    //  date prefix 사전 필터 없이 전 기간에서 해당 월 귀속분을 합산한다.)
    // 사용 = 실근무(월 귀속) + 가산수당(자정 전·후 실제 발생 비중으로 월 귀속).
    // 현황(사용/잔여)과 동일하게 바우처를 소진한다 → 잔여가 그대로 이월된다.
    const used = historicalSchedules
      .filter((s) => s.clientId === clientId && s.service === "활동지원")
      .reduce(
        (sum, s) =>
          sum + getHoursForMonthPrefix(s, prefix) + getBonusHoursForMonthPrefix(s, prefix, holidaySet),
        0,
      );

    const remainder = balance + monthlyBase - used;
    balance = remainder >= 0.5 ? remainder : 0;

    // 다음 달로 (연도 래핑)
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return balance;
}

/**
 * 돌봄코치 연간 통계
 * annualLimit: 연간 한도 (기본 240h)
 * 월 한도 초과 가능, 연간 한도는 하드 리밋
 */
export function calcCareCoachAnnualStats(
  clientId: string,
  annualLimit: number,
  historicalSchedules: Schedule[],
  currentMonthSchedules: Schedule[],
  currentYear: number,
): { usedSoFar: number; remainingAnnual: number } {
  // 전달받은 기록에는 전년도 12/31 야간 근무가 포함될 수 있다. 시작일로 먼저
  // 잘라내면 1/1 이후 구간이 사라지므로, 각 근무의 연도 귀속 시간을 직접 계산한다.
  const prefix = `${currentYear}-`;
  const allYearSchedules = [
    ...historicalSchedules,
    ...currentMonthSchedules,
  ];

  // 연말 익일 근무(12/31→1/1)는 자정 기준으로 나눠 당해 연도 귀속분만 합산한다.
  const usedSoFar = allYearSchedules
    .filter((s) => s.clientId === clientId && s.service === "돌봄코치")
    .reduce((sum, s) => sum + getHoursForYearPrefix(s, prefix), 0);

  const remainingAnnual = Math.max(0, annualLimit - usedSoFar);

  return { usedSoFar, remainingAnnual };
}
