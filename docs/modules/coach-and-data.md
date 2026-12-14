# 주거코치·데이터 접근 명세

- 버전: 1.2.2
- 코드: `src/domain/coach`, `src/services`, `src/lib/firestore.ts`
- 소유 데이터: `houseCoachShifts`, `settings/houseCoachConfig`(근무 코드 — 관리자·사회복지사·주거코치가 읽는다), `settings/houseCoachPayroll`(코치별 급여 파라미터 — 관리자만, 설계 D3-06), `staffAttendance`

주거코치 근무는 월~일 주의 실근로 52시간 상한을 자동배치와 서버 API가 함께 강제한다. 수정 시 기존
근무를 주 합계에서 제거한 뒤 새 근무를 포함해 검증하며 겸직 지원인력 일정과의 시간 겹침도 검사한다.

주거코치 근무 저장·삭제(`/api/house-coach-shifts`)는 근무 저장과 **같은 date-* 락**을 잡는다. 같은 날짜를 여럿이 동시에 저장해
락 경합이 SDK 재시도를 넘기면 근무 저장처럼 409 `schedule-busy`다(1.2.0, 사용자 결정 2026-11-18 — 예전에는 500 `Internal server error`).
화면(근무 창·근무표 칸·연차 자동배치·근무표 가져오기)은 `scheduleErrorMessage`로 "잠시 후 다시 시도해 주세요"를 보이고 **자동으로 다시
보내지 않는다**. 근무표 가져오기는 200칸 묶음마다 독립 요청이라, 앞 묶음이 들어간 뒤 실패하면 등록된 건수를 알리고 다시 누를 때 남은 칸만 보낸다.

근태 구독은 선택 직원과 선택 연도의 날짜 범위로 제한한다. Firestore 브라우저 캐시는 읽기 비용 때문에
**기본이 멀티탭 IndexedDB 영속 캐시**이고 로그아웃해도 지우지 않는다(`src/lib/firestore.ts` — 1.2.2부터 Auth만 남은 `src/lib/firebase.ts`에서
옮겼다. 서비스가 정적으로 싣고, 로그인 상태 확정은 사용자 문서를 읽을 때 `import()`로 부른다 — U01). 공유 PC가 있는
배포는 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0`(메모리 캐시)과 `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`을
설정한다 — 상세는 `docs/deployment/firebase-vercel-release.md`의 "Environment Contract".

관리 › 주거코치 근무표(`features/settings/components/HouseCoachRosterPanel.tsx`)는 엮기만 한다 — 보는 달·구독·칸 메뉴 상태·칸 지정
(근무 코드는 `shiftFieldsFromPreset`으로 휴게 0분도 키째, 주휴·연차는 00:00 마커) 저장과 삭제는 `coach/useHouseCoachRoster.ts`,
표는 `coach/RosterGrid.tsx`, 칸 메뉴는 `coach/RosterCellMenu.tsx`(2026-11 3-3, 동작 불변). 연차 자동배치는 근무표가 넘긴 이번 달 근무로
계획하고 원래 근무 삭제를 저장과 한 요청(`deleteIds`)으로 보낸다.

주요 회귀 테스트: `coachAutoRoster.test.ts`, `houseCoachValidation.test.ts`, `coachPayroll.test.ts`,
`features/settings/components/HouseCoachRosterPanel.behaviour.test.tsx`·`features/settings/components/HouseCoachRosterPanel.test.tsx`(근무표를 나누기 전에 고정한 구독·칸 표시·칸 메뉴 저장 묶음·
schedule-busy·근무표에서 연 자동배치의 deleteIds 한 요청),
`server/routes/house-coach-shifts.test.ts`(락 경합 409 포함), `tests/integration/houseCoachShifts.route.test.ts`(에뮬레이터 — 락 경합 뒤 다시 보내면 저장).
