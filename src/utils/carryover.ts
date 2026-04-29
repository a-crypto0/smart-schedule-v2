// src/utils/carryover.ts
// 바우처 이월 및 연간 통계 계산

import type { Schedule, Client } from "@/types";

/**
 * 활동지원(복지부)만 이월 가능.
 * targetMonth에 이월되는 시간을 반환.
 * - targetMonth가 시작월이면 client.활동지원InitialCarryover 사용
 * - 이후 월부터는 전월 잔여 자동 계산
 * - 잔여 < 0.5h → 0으로 처리
 */
export function calcActiveSupportCarryover(
  clientId: string,
  monthlyBase: number,
  client: Client,
  historicalSchedules: Schedule[],
  targetYear: number,
  targetMonth: number,
): number {
  const startMonth = client.활동지원CarryoverStartMonth ?? 1; // 미설정 시 1월

  // 시작월이면 초기값 사용
  if (targetMonth === startMonth) {
    return client.활동지원InitialCarryover ?? 0;
  }

  let balance = 0;
  // 시작월부터 targetMonth 이전까지 계산
  for (let m = startMonth; m < targetMonth; m++) {
    const prefix = `${targetYear}-${String(m).padStart(2, "0")}-`;
    const used = historicalSchedules
      .filter((s) => s.clientId === clientId && s.service === "활동지원" && s.date.startsWith(prefix))
      .reduce((sum, s) => sum + ((s.hours ?? 0) + (s.bonusHours ?? 0)), 0);

    const remainder = balance + monthlyBase - used;
    balance = remainder >= 0.5 ? remainder : 0;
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
  // 연초부터 현재까지의 모든 근무 기록
  const prefix = `${currentYear}-`;
  const allYearSchedules = [
    ...historicalSchedules.filter((s) => s.date.startsWith(prefix)),
    ...currentMonthSchedules.filter((s) => s.date.startsWith(prefix)),
  ];

  const usedSoFar = allYearSchedules
    .filter((s) => s.clientId === clientId && s.service === "돌봄코치")
    .reduce((sum, s) => sum + ((s.hours ?? 0) + (s.bonusHours ?? 0)), 0);

  const remainingAnnual = Math.max(0, annualLimit - usedSoFar);

  return { usedSoFar, remainingAnnual };
}
