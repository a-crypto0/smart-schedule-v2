// src/utils/rateSheet.ts
// 월별 시급(단가) 스냅샷의 값 해석 — 급여/자부담 공용
import type { MonthlyRateScope } from "@/types";

export interface RateSheetValues {
  defaultRate: number;                 // 개별 시급 미설정 시 적용
  rates: Record<string, number>;       // id(직원/대상자) → 시급
}

/** id에 개별 시급이 있으면 그 값을, 없으면 기본 시급을 반환 */
export function resolveRate(id: string, sheet: RateSheetValues): number {
  const specific = sheet.rates[id];
  return typeof specific === "number" && Number.isFinite(specific) ? specific : sheet.defaultRate;
}

/** 시간 × 시급 → 원 단위(반올림) */
export function calcAmount(hours: number, rate: number): number {
  return Math.round(hours * rate);
}

/** 문자열 입력을 시급 숫자로 파싱. 빈 값/음수/비정상은 null */
export function parseRateInput(raw: string): number | null {
  const trimmed = raw.replace(/,/g, "").trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

export const RATE_SCOPE_LABELS: Record<MonthlyRateScope, string> = {
  payroll: "급여",
  selfPay: "자부담",
};
