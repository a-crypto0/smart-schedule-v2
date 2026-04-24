// src/utils/carryover.ts
import type { Schedule } from "@/types";

/**
 * 활동지원(복지부) targetMonth에 이월되는 시간.
 * - monthlyBase: 복지부 배정 시간만 (서울시·지역구 제외)
 * - 잔여 < 0.5h → 0으로 처리 (버림)
 * - 1월(연초) → 0h (연초 리셋)
 */
export function calcActiveSupportCarryover(
  clientId: string,
  monthlyBase: number,
  historicalSchedules: Schedule[],
  targetYear: number,
  targetMonth: number,
): number {
  let balance = 0;
  for (let m = 1; m < targetMonth; m++) {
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
