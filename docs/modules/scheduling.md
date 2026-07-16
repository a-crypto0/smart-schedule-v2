# 일정 도메인 명세

- 버전: 1.1.0
- 코드: `src/domain/schedule`, `src/app/api/schedules`, `src/services/schedule.service.ts`
- 소유 데이터: `schedules`, `scheduleMutationLocks`, `scheduleMutationRateLimits`

서버가 입력 시간·overnight 불변식, 대상자/지원인력 배정, 동일 인력·대상자 겹침, 서비스별 일일 한도,
돌봄코치 연간 한도와 활동지원·자부담 가산 배분을 최종 판정한다. 야간 근무는 자정 기준으로 월·연도에
분할 귀속하며, 보고서 소스 버전은 원본 쓰기와 같은 트랜잭션에서 증가한다.

클라이언트 계산은 빠른 피드백용이며 권한·한도의 신뢰 경계가 아니다. 과거 일정 캐시는 15분 TTL과
버전 스키마를 사용하고 일정 저장/삭제 직후 제거한다.

주요 회귀 테스트: `scheduleValidation.test.ts`, `scheduleMutation.test.ts`, `monthlyAttribution.test.ts`,
`workCalculation.test.ts`, `tests/integration/schedules.route.test.ts`.
