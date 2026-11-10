// src/domain/client/dayActivityExtendedDeduction.ts
// 주간활동 확장형 차감 시간(월) — 해마다 정해지는 값의 표.
//
// 업무 결정(2026-11-10, A2-002): '주간활동 확장형'을 체크한 대상자는 활동지원 **복지부** 월 배정에서
// 해마다 정해지는 시간을 뺀다. 대상자 설정에 입력한 확장형 이용 시간과는 무관하다.
// 대상자에게 적용하는 규칙(복지부에서만·체크 판정)은 clientLimits.ts에 있다.
//
// ⚠️ **해마다 1월에 그 해 값을 이 표에 넣는다**(개발자 작업 — docs/운영-연말전환-체크리스트.md 8번).
// 넣지 않으면 아래 규칙대로 직전 해 값이 쓰인다.
// 표를 따로 둔 이유: 테스트가 연도별 값을 바꿔 연도 경계를 확인할 수 있게 하려고(같은 모듈 안의 호출은
// vi.mock이 닿지 않는다).

/** 연도 → 확장형 월 차감 시간(h). 모르는 해의 값을 지어내 넣지 않는다. */
export const DAY_ACTIVITY_EXTENDED_DEDUCTION_HOURS_BY_YEAR: Readonly<Record<number, number>> = Object.freeze({
  2026: 20,
});

/**
 * 그 해의 확장형 월 차감 시간.
 *
 * 표에 없는 해는 **그 해보다 앞선 가장 최근 해**의 값을 쓴다(새 해 값을 아직 넣지 않은 1월 등 —
 * 0으로 두면 차감이 사라져 한도와 이월이 부푼다). 표의 첫 해보다 이른 해는 첫 해 값을 쓴다
 * (그 해 값을 모르므로 지어내지 않는다).
 */
export function getDayActivityExtendedDeductionHours(
  year: number,
  table: Readonly<Record<number, number>> = DAY_ACTIVITY_EXTENDED_DEDUCTION_HOURS_BY_YEAR,
): number {
  const years = Object.keys(table).map(Number).sort((a, b) => a - b);
  if (years.length === 0) return 0;
  const applicable = years.filter((known) => known <= year);
  const picked = applicable.length > 0 ? applicable[applicable.length - 1] : years[0];
  return table[picked];
}
