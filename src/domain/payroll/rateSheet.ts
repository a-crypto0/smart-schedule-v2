// src/domain/payroll/rateSheet.ts
// 월별 시급(단가) 스냅샷의 값 해석 — 급여/자부담 공용
import { round2 } from "@/domain/shared/rounding";

export interface RateSheetValues {
  defaultRate: number;                 // 개별 시급 미설정 시 적용
  rates: Record<string, number>;       // id(직원/대상자) → 시급
}

/** id에 개별 시급이 있으면 그 값을, 없으면 기본 시급을 반환 */
export function resolveRate(id: string, sheet: RateSheetValues): number {
  const specific = sheet.rates[id];
  return typeof specific === "number" && Number.isFinite(specific) ? specific : sheet.defaultRate;
}

/**
 * 급여 표시·합산용 시간 반올림(소수 2자리). 분 단위 계산을 시간으로 옮길 때마다
 * 부동소수 잔재(0.30000000000000004)가 붙어 합계가 어긋나는 것을 막는다.
 * 예전에는 payroll·selfPay가 같은 함수를 각자 들고 있었다.
 */
export function roundHours(hours: number): number {
  return round2(hours);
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
