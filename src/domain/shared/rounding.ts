// src/domain/shared/rounding.ts
// 반올림 한 곳 — 소수 자릿수(`Math.round(n × 10^k) / 10^k` 한 벌)와 30분 격자.
//
// 같은 식이 domain·화면 25곳 남짓에 인라인이거나 이름만 다른 로컬 함수(round2·roundHours·roundHoursToOneDecimal)로
// 흩어져 있었다(B2-009). 식이 **글자 그대로 같은 곳만** 이것으로 바꿨다 — `Math.round(min * 10 / 60) / 10`처럼
// 곱셈 순서가 다른 식은 부동소수 결과가 달라질 수 있어 그대로 둔다.

/** 소수 둘째 자리 반올림 — `Math.round(n * 100) / 100`. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 소수 첫째 자리 반올림 — `Math.round(n * 10) / 10`. */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * 분을 30분 격자로 반올림 — `Math.round(minutes / 30) * 30`. 활동지원·자부담(능력표 `usesHalfHourRounding`)의
 * 실근무·가산 기준시간 **저장값**과 달력 카드 표시가 같은 격자를 쓴다(`schedule/workCalculation`·`schedule/workHoursDisplay`).
 */
export function roundMinutesToHalfHour(minutes: number): number {
  return Math.round(minutes / 30) * 30;
}
