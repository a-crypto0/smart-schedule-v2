# 대상자 한도·현황 도메인 명세

- 버전: 1.0.0
- 코드: `src/domain/client`, `src/domain/voucher`
- 소유 데이터: `clients`(한도·바우처 설정)

대상자 문서의 한도 설정이 **바우처 계산 전체의 입력**이다. 같은 값을 네 곳이 읽는다 —
현황 패널·바우처 제안·근무 저장 검증·이월 계산. 한 곳만 고치면 화면끼리 어긋난다.

## 규칙

- **빈 칸은 0이 아니라 삭제**다(`clientEditorForm`의 `deleteFields`). 남겨두면 예전 한도가
  계속 적용된다.
- 활동지원 월 한도는 직접 입력이 아니라 **복지부+서울시+지역구 합계**다. 복지부만 이월된다.
- 현황 표의 배정은 순서대로 결정된다(`clientMonthSummary`):
  ①확장형 차감 → ②시니어 회차·평일 공휴일 자동 차감 → ③복지부 이월 → ④서울시 명절 추가 →
  ⑤유효 한도 → ⑥다음달 이월 예상(12월은 없음) → ⑦돌봄코치 연간.
- 돌봄코치 유효 잔여 = `min(월 59h − 월 사용, 연간 잔여)`. 월 60시간 "미만"이 하드 경계라
  실무 상한을 59h로 둔다.

## 구성

| 파일 | 담당 |
| --- | --- |
| `client/clientEditorForm.ts` | 편집 폼 → 저장 요청(변경/삭제) |
| `client/clientMonthSummary.ts` | 대상자별 월 현황(배정·사용·잔여·비용) |
| `client/clientLimits.ts` · `clientLimitFields.ts` | 유효 한도 헬퍼 · 서비스 묶음 |
| `client/carryover.ts` | 복지부 이월 · 돌봄코치 연간 통계 |
| `voucher/voucherUsage.ts` | 바우처 3종의 배정·사용·잔여(현재 상태) |
| `voucher/voucherPricing.ts` | 장기요양 단가 조회(금액 규칙 단일 출처) |
| `voucher/voucherAutoFill.ts` | 조정 제안(추가·전환·축소) — 상태가 아니라 "무엇을 할까" |

주요 회귀 테스트: `clientEditorForm.test.ts`, `clientMonthSummary.test.ts`, `clientLimits.test.ts`,
`carryover.test.ts`, `voucherAutoFill.test.ts`.
