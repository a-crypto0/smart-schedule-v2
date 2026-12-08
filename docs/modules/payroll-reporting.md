# 급여·보고서 도메인 명세

- 버전: 1.2.0
- 코드: `src/domain/payroll`, `src/server/cache/reportCache.ts`, `src/server/routes/reports`
- 소유 데이터: `monthlyRates`, `unitPrices`, `reportCaches`, `reportSources`(이름의 정본 `src/server/cache/reportCacheStore.ts`)

급여는 실근로 기준으로 기본·연장·야간·휴일 가산을 계산한다. 공통 휴게는 시간 구간에 비례 안분한다.
자부담 보고서는 전월 말일과 익월 첫날 문맥까지 읽어 가산을 배분한 후 요청 월 시작 문서만 출력한다.

캐시는 원본 종류·월/연도별 증가 버전과 스키마 버전이 모두 일치할 때만 반환한다. 일정·주거코치·공휴일
쓰기와 버전 증가는 같은 트랜잭션 또는 배치에 포함한다.

## 구성 (1.2.0에서 분해)

| 파일 | 담당 |
| --- | --- |
| `payroll.ts` | 급여 계산. 시간 산수는 `domain/schedule/timeMath`, 야간·휴일 가산은 `workCalculation`의 `getStatutoryPremiumSegments`(능력표의 가산 방식·일요일 배수를 본다 — calcWork 가산과 같은 식)를 공유한다 |
| `payrollCsv.ts` | 급여명세서 CSV 출력 — 계산이 아니라 표현 |
| `coachPayroll.ts` | 주거코치 격일제 8개 항목(주휴 174h 캡·근무 단위 반올림 등 엑셀 산식 재현). 야간대는 timeMath `nightMinutesOnSpan`(일요일 가산 없음 — 공휴일만, 시작일 귀속) |
| `selfPay.ts` | 자부담 청구. 저장값이 아니라 `calcWork` **실시간 재계산**이라 규칙 변경이 즉시 반영된다 |
| `rateSheet.ts` | 시급 해석 + `roundHours`(급여 시간 2자리 반올림의 단일 출처) |

⚠️ 자부담 명세서가 실시간 재계산이라는 점 때문에, 계산 규칙을 바꾸면 **현황 패널(저장값 사용)과
명세서(재계산)가 마이그레이션 전까지 어긋나 보인다.** 규칙 변경 시 백필을 함께 돌린다.

주요 회귀 테스트: `payroll.test.ts`, `selfPay.test.ts`, `coachPayroll.test.ts`, `reportCache.test.ts`,
`surchargeProperty.test.ts`(가산 속성 — 급여 = 근무 계산의 근로기준법 가산, 주거코치 옛 식 동치·일요일 무가산, 활동지원·자부담 30분 격자·일 4h 공유 캡·활동지원 우선).
