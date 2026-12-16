# 대상자 한도·현황 도메인 명세

- 버전: 1.1.0
- 코드: `src/domain/client`, `src/domain/voucher`
- 소유 데이터: `clients`(한도·바우처 설정)

대상자 문서의 한도 설정이 **바우처 계산 전체의 입력**이다. 같은 값을 네 곳이 읽는다 —
현황 패널·바우처 제안·근무 저장 검증·이월 계산. 한 곳만 고치면 화면끼리 어긋난다.

## 규칙

- **빈 칸은 0이 아니라 삭제**다(`clientEditorForm`의 `deleteFields`). 남겨두면 예전 한도가
  계속 적용된다.
- 활동지원 월 한도는 직접 입력이 아니라 **복지부+서울시+지역구 합계**다(재원 코드 `national`·`metro`·`district` — `domain/client/activitySupportFunds.ts`). 복지부만 이월된다.
- **주간활동 확장형**(업무 결정 2026-11-10, A2-002)은 그 해 정해진 시간(연도별 표
  `client/dayActivityExtendedDeduction.ts`, 2026년 20h)을 활동지원 **복지부**에서 뺀다. 입력한 이용 시간
  (`dayActivityExtendedHours`)은 차감과 무관하고, 키가 있으면 체크다(`isDayActivityExtended`).
  한도(①)뿐 아니라 이월(③·⑥·`computeActivityLimitParts`)의 월 배정도 `복지부 − 확장형`
  (`getWelfareAllocationAfterExtended`)이고 달마다 **그 달의 해** 값을 쓴다. 혼합 재원도 복지부에서만 빼고,
  복지부보다 크면 0에서 멈춘다(서울시·지역구로 넘기지 않는다). 재원 구분이 없는 레거시 문서는 활동지원 한도
  전체에서 뺀다. ⚠️ 표는 **해마다 1월에 개발자가** 그 해 값을 넣는다 — 없는 해는 직전 해 값을 쓴다
  (`docs/운영-연말전환-체크리스트.md` 8번).
- 현황 표의 배정은 순서대로 결정된다(`clientMonthSummary`):
  ①확장형 차감 → ②시니어 회차·평일 공휴일 자동 차감 → ③복지부 이월 → ④서울시 명절 추가 →
  ⑤유효 한도 → ⑥다음달 이월 예상(12월은 없음) → ⑦돌봄코치 연간.
- 돌봄코치 유효 잔여 = `min(월 59h − 월 사용, 연간 잔여)`. 월 60시간 "미만"이 하드 경계라
  실무 상한을 59h로 둔다.

## 구성

| 파일 | 담당 |
| --- | --- |
| `client/clientEditorForm.ts` | 문서 → 편집 폼 초기값(`clientEditorFieldsFromClient`) · 편집 폼 → 저장 요청(변경/삭제). 화면 쪽 폼 상태는 `features/settings/components/client/useClientEditorForm.ts` 하나 |
| `client/clientMonthSummary.ts` | 대상자별 월 현황(배정·사용·잔여·비용) |
| `client/clientLimits.ts` · `clientLimitFields.ts` | 유효 한도 헬퍼(확장형 체크·복지부 차감 포함) · 서비스 묶음 |
| `client/activityLimit.ts` | 활동지원 유효 월 한도 정본 `computeActivityLimitParts`(①확장형 차감 + ③복지부 이월 + ④명절 추가 — 현황 표·바우처 상태가 함께) |
| `client/dayActivityExtendedDeduction.ts` | 확장형 연도별 차감 시간 표(해마다 1월 갱신) |
| `client/carryover.ts` | 복지부 이월(돌봄코치 연간 통계는 `schedule/careCoachLimit.ts`) |
| `voucher/voucherUsage.ts` | 바우처 3종의 배정·사용·잔여(현재 상태) |
| `service/voucherPricing.ts` | 장기요양 금액 규칙 단일 출처 — 단가 조회·금액 가산 배수(`ltcVisitSurchargeFactor`)·근무 한 건 금액 `ltcAmountOf`(현황·바우처 상태·조정·패턴 예산·지원인력 요약이 함께 쓴다) |
| `service/ltcMonthlyLimit.ts` | 장기요양 월 한도액 정본 `ltcMonthlyLimitParts` — 단가표의 등급별 한도액 행 + 데이케어 가산(1~2등급 10%·3~5등급 20%, 대상자 `longTermCareDaycareBonus`). 대상자에는 금액을 두지 않는다(사용자 결정 2026-12-16). 단가표 화면의 한도액 칸 → 쓰기 `planLtcMonthlyLimitSave` |
| `voucher/voucherAutoFill.ts` | 조정 제안(추가·전환·축소) — 상태가 아니라 "무엇을 할까". 2인 동시 지원 근무는 초과분 처리에서 빼고, 그 때문에 남은 초과는 건수로 알린다(1.1.0, A2-006). 전환은 다시 저장이라 표시를 바꿀 서비스도 2인 지원이 될 때만 싣는다(`schedule/scheduleWriteInput.ts`의 `serviceChangedWriteInput`) |

주요 회귀 테스트: `clientEditorForm.test.ts`, `ClientInlineEditor.test.tsx`(화면이 보내는 저장 요청), `clientMonthSummary.test.ts`, `clientLimits.test.ts`,
`carryover.test.ts`, `activityLimit.test.ts`, `voucherRuleEquivalence.test.ts`(금액식·한도식 소비처 동치), `voucherAutoFill.test.ts`, `dayActivityExtendedDeduction.test.ts`,
`dayActivityExtendedYearBoundary.test.ts`(확장형 이월·연도 경계), `ltcMonthlyLimit.test.ts`(등급별 월 한도액·데이케어 가산).
