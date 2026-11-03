# 주거코치·데이터 접근 명세

- 버전: 1.1.0
- 코드: `src/domain/coach`, `src/services`, `src/lib/firebase.ts`
- 소유 데이터: `houseCoachShifts`, `settings/houseCoachConfig`, `staffAttendance`

주거코치 근무는 월~일 주의 실근로 52시간 상한을 자동배치와 서버 API가 함께 강제한다. 수정 시 기존
근무를 주 합계에서 제거한 뒤 새 근무를 포함해 검증하며 겸직 지원인력 일정과의 시간 겹침도 검사한다.

근태 구독은 선택 직원과 선택 연도의 날짜 범위로 제한한다. Firestore 브라우저 캐시는 읽기 비용 때문에
**기본이 멀티탭 IndexedDB 영속 캐시**이고 로그아웃해도 지우지 않는다(`src/lib/firebase.ts`). 공유 PC가 있는
배포는 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0`(메모리 캐시)과 `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`을
설정한다 — 상세는 `docs/deployment/firebase-vercel-release.md`의 "Environment Contract".

주요 회귀 테스트: `coachAutoRoster.test.ts`, `houseCoachValidation.test.ts`, `coachPayroll.test.ts`.
