// src/domain/schedule/workHoursDisplay.ts
// 근무 시간 표시 — 달력 카드의 시간·가산 자릿수와 계산 결과 라벨("기본 8h + 가산 1h = 총 9h").
// 저장값을 만드는 계산은 `workCalculation.ts`이고 이 파일은 이미 계산된 값을 보이는 모양만 정한다(B1-004에서 나눴다).
import { hasNoBonus, usesHalfHourRounding } from "@/domain/service/serviceRegistry";
import { round1, roundMinutesToHalfHour } from "@/domain/shared/rounding";

/**
 * 달력 카드 표시용 시간.
 * - 활동지원·자부담: 30분 단위 반올림. 저장값도 같은 격자라 보통은 값이 그대로지만,
 *   자부담 규칙이 바뀌기 전에 저장된 근무(마이그레이션 미실행분)는 여기서 격자에 맞춘다.
 * - 그 외: 소수점 1자리 반올림
 *
 * 반올림 규칙이 없는 서비스가 원값을 그대로 돌려주던 탓에 카드에
 * `0.9166666666666666h`가 노출됐다. 기본값을 1자리로 둬서 다른 표시 경로
 * (fmtMinutesAsHours·summaryShared.fmt)와 자릿수를 맞춘다.
 */
export function getCalendarDisplayHours(service: string, hours: number): number {
  if (!usesHalfHourRounding(service)) return roundHoursToOneDecimal(hours);
  return roundMinutesToHalfHour(Math.round(hours * 60)) / 60;
}

/**
 * 달력 카드 표시용 가산 시간. 가산은 근로시간이 아닌 파생 수치라 서비스별 30분 규칙을
 * 따르지 않고 항상 소수점 1자리로 표시한다(현황 패널·인쇄 머리글과 동일 자릿수).
 */
export function getCalendarDisplayBonusHours(bonusHours: number): number {
  return roundHoursToOneDecimal(bonusHours);
}

export function roundHoursToOneDecimal(hours: number): number {
  return round1(hours);
}

/** 분 → "Xh" 또는 "X.Yh" (소수점 1자리) */
function fmtMinutesAsHours(min: number): string {
  const h = Math.round(min * 10 / 60) / 10;
  return h % 1 === 0 ? `${h}h` : `${h.toFixed(1)}h`;
}

/**
 * 계산 결과 라벨 — `calcWork`와 가산 배분 반영(`applyTypeADayBonusContext`)이 같은 문구를 만든다.
 * 가산이 있으면 "기본 8h + 가산 1h = 총 9h", 없거나 가산 없는 서비스면 "8h".
 */
export function buildWorkLabel(effectiveMinutes: number, bonusMinutes: number, service: string): string {
  const hasBonus = bonusMinutes > 0 && !hasNoBonus(service);
  return hasBonus
    ? `기본 ${fmtMinutesAsHours(effectiveMinutes)} + 가산 ${fmtMinutesAsHours(bonusMinutes)} = 총 ${fmtMinutesAsHours(effectiveMinutes + bonusMinutes)}`
    : fmtMinutesAsHours(effectiveMinutes);
}
