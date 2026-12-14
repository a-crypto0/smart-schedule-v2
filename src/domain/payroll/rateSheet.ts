// src/domain/payroll/rateSheet.ts
// 월별 시급(단가) 스냅샷의 값 해석 — 급여/자부담 공용
import { round2 } from "@/domain/shared/rounding";
import { PAYROLL_SERVICES } from "@/domain/service/serviceRegistry";
import { HOUSE_COACH_SHIFT_LABEL } from "@/constants";

export interface RateSheetValues {
  defaultRate: number;                 // 개별 시급 미설정 시 적용
  /** 키 → 시급. 급여는 `인력 id`(옛 키 — 모든 급여 종류) 또는 `payRateKey(인력 id, 급여 종류)`, 자부담은 대상자 id */
  rates: Record<string, number>;
}

/**
 * 급여 시급 키 — 인력 × 급여 종류(설계 D6-09 — 겸직자의 시급은 바우처마다 다르다). 문서 id에 들어갈 수 없는 `/`로 이어
 * 인력 id와 섞이지 않는다. 급여 종류는 급여 기록의 서비스 이름(돌봄코치·일용근로·주거코치 근무)이다.
 */
export const PAY_RATE_KEY_SEPARATOR = "/";

/** 급여 종류 — 급여 기록의 서비스 이름. 순서는 급여 표의 줄 순서다. */
export const PAYROLL_PAY_TYPES: readonly string[] = [...PAYROLL_SERVICES, HOUSE_COACH_SHIFT_LABEL];

export function payRateKey(workerId: string, payType: string): string {
  return `${workerId}${PAY_RATE_KEY_SEPARATOR}${payType}`;
}

/** 시급 키를 인력 id와 급여 종류로 — 옛 키(인력 id만)는 종류가 없다. */
export function splitPayRateKey(key: string): { id: string; payType?: string } {
  const at = key.indexOf(PAY_RATE_KEY_SEPARATOR);
  return at < 0 ? { id: key } : { id: key.slice(0, at), payType: key.slice(at + 1) };
}

function rateAt(sheet: RateSheetValues, key: string): number | undefined {
  const value = sheet.rates[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * 시급 — 급여 종류를 주면 `인력/종류` 키 → 옛 인력 키(모든 종류의 기본값) → 기본 시급, 안 주면(자부담) id 키 → 기본 시급.
 * 0도 정한 값이다.
 */
export function resolveRate(id: string, sheet: RateSheetValues, payType?: string): number {
  return (payType === undefined ? undefined : rateAt(sheet, payRateKey(id, payType)))
    ?? rateAt(sheet, id)
    ?? sheet.defaultRate;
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
