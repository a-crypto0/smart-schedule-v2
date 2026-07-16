# 급여·보고서 도메인 명세

- 버전: 1.1.0
- 코드: `src/domain/payroll`, `src/lib/reportCache.ts`, `src/app/api/reports`
- 소유 데이터: `monthlyRates`, `unitPrices`, `reportCaches`, `reportSources`

급여는 실근로 기준으로 기본·연장·야간·휴일 가산을 계산한다. 공통 휴게는 시간 구간에 비례 안분한다.
자부담 보고서는 전월 말일과 익월 첫날 문맥까지 읽어 가산을 배분한 후 요청 월 시작 문서만 출력한다.

캐시는 원본 종류·월/연도별 증가 버전과 스키마 버전이 모두 일치할 때만 반환한다. 일정·주거코치·공휴일
쓰기와 버전 증가는 같은 트랜잭션 또는 배치에 포함한다.

주요 회귀 테스트: `payroll.test.ts`, `selfPay.test.ts`, `coachPayroll.test.ts`, `reportCache.test.ts`.
