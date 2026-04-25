// src/utils/carryover.ts
import type { Schedule, Client } from "@/types";

/**
 * 활동지원(복지부)만 이월 가능.
 * targetMonth에 이월되는 시간.
 * - 지정된 시작월에서 초기값 시작
 * - 이후 월부터는 전월 잔여 자동 계산
 * - 잔여 < 0.5h → 0으로 처리 (버림)
 */
export function calcActiveSupportCarryover(
  clientId: string,
  monthlyBase: number,
  client: Client,
  historicalSchedules: Schedule[],
  targetYear: number,
  targetMonth: number,
): number {
  const startMonth = client.활동지원CarryoverStartMonth ?? 1;

  // 시작월이면 초기값 사용
  if (targetMonth === startMonth) {
    return client.활동지원InitialCarryover ?? 0;
  }

  let balance = 0;
  // 시작월부터 계산 시작
  for (let m = startMonth; m < targetMonth; m++) {
    const prefix = `${targetYear}-${String(m).padStart(2, "0")}-`;
    const used = historicalSchedules
      .filter((s) => s.clientId === clientId && s.service === "활동지원" && s.date.startsWith(prefix))
      .reduce((sum, s) => sum + (s.hours ?? 0), 0);
    const remainder = balance + monthlyBase - used;
    balance = remainder >= 0.5 ? remainder : 0;
  }
  return balance;
}

/**
 * 돌봄코치 연간 누적 사용량과 잔여 한도.
 * - 월 한도 초과는 허용하지만 연간 합계는 annualLimit이 하드 리밋.
 */
export function calcCareCoachAnnualStats(
  clientId: string,
  annualLimit: number,
  historicalSchedules: Schedule[],
  currentMonthSchedules: Schedule[],
  targetYear: number,
): { usedSoFar: number; remainingAnnual: number } {
  const yearPrefix = `${targetYear}-`;
  const usedSoFar = [
    ...historicalSchedules.filter(
      (s) => s.clientId === clientId && s.service === "돌봄코치" && s.date.startsWith(yearPrefix),
    ),
    ...currentMonthSchedules.filter(
      (s) => s.clientId === clientId && s.service === "돌봄코치",
    ),
  ].reduce((sum, s) => sum + (s.hours ?? 0), 0);
  return { usedSoFar, remainingAnnual: annualLimit - usedSoFar };
}
