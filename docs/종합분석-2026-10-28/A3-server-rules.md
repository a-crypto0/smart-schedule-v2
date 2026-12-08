# A3 server·rules

> **기록(2026-10-29) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`와 `docs/설계-체계/`가, 발견 id의 처리는 `docs/종합분석-2026-10-28/발견사항-목록.md`가 정본이다.

> 측정: 2026-10-29 · 기준 커밋 `79ae384`(앱 코드는 master `35a8ee4`와 같음 — `src`·rules·indexes 차이 0)
> 구성: 읽기 3묶음(에이전트 3명, Sonnet — 절감 모드: ① 근무 저장 경로·캐시 ② 나머지 서버 라우트 ③ rules·indexes·인증·인프라) + 검증 2명(A3·A4 공용: 일반 검증 1 · Critical 전용 1) + 정리 1명
> 읽은 방식: `src/server` 소스 56개(6,405줄)와 `firestore.rules`·`firestore.indexes.json`, `src/app/api` 어댑터 36개를 모두 **정독**했다. 테스트는 **제목만** 봤다(발견을 확인할 때만 일부 본문 열람).
> 재현은 저장소 밖 세션 임시 폴더(`scratchpad/a3/`)에서 했다 — ① firebase-admin 로컬 경로 해석(네트워크 없음) ② Firestore 에뮬레이터(쓰기 600건 트랜잭션·mergeFields 병합·중첩 delete) ③ domain 순수 함수(`repro.ts`). 저장소 파일은 고치지 않았다.
> 검증: Critical 후보 1건은 두 검증자가 모두 확정해 **Critical 1**이다. Important 후보 14건은 확정 7 · 하향 6(전부 Minor) · 중복 1 · 기각 0으로 판정됐다.
> Minor·Info는 읽기 담당의 판정이고 검증을 거치지 않았다. 세 묶음이 같은 문제를 따로 적은 것은 하나로 합쳤다(§3 기각·중복).

## 1. 범위와 읽은 방식

| 묶음 | 범위 | 소스 파일 | 줄 | 테스트(제목만) | 재현 |
| --- | --- | ---: | ---: | --- | --- |
| ① 근무 저장 경로·캐시 | `routes/schedules.ts` · `schedules/*` · `cache/*` · `routes/schedules/*`(by-clients·by-workers·mine·worker-summary) · `routes/reports/*` | 16 | 2,097 | `reportCache.test` · `scheduleMonthGate.test` · `worker-summary.test` · `tests/integration` 2개 | firebase-admin 문서 경로 해석 |
| ② 나머지 서버 라우트 | clients · clients/search · directories/rebuild · holidays · house-coach-config · house-coach-shifts · monthly-rates · patterns(+active) · schedule-scenarios · staff-attendance · team-config · todos(+done) · unit-prices · worker-availability | 16 | 2,340 | `tests/integration` · rules 테스트 · `rebuildDerivedDocs.test` · `clientMutation.test` | 에뮬레이터 3건 |
| ③ rules·indexes·인증·인프라 | `firestore.rules` · `firestore.indexes.json` · `firebase/` · `security/` · `access/` · `http/` · `directory/` · `monitoring/` · `ai/` · `routes/admin/*` · `account/` · `setup` · `signup` · `routes/ai/*` | 24 + 설정 2 | 1,968 + 427 | rules 테스트 44개 제목(+ 시드·청크·디렉터리·users 구간) · server 단위 테스트 | domain 순수 함수 |
| `src/app/api` 어댑터 | `route.ts` 36개 | 36 | 106 | 아키텍처 테스트 | — |
| **합계** | | **서버 56 + 설정 2 + 어댑터 36** | **6,405 + 427 + 106** | server 단위 테스트 11개 · 통합 2개 · rules 1개 | |

- **읽지 못한 범위 소스 파일: 없음.** `src/server`의 `.ts` 56개가 세 묶음에 빠짐없이 들어갔다(`directories/rebuild.ts`는 ②·③이 함께 읽음).
- **테스트는 제목만 봤다.** 본문은 `scheduleMonthGate.test.ts` 17-60, `tests/integration/schedules.route.test.ts` 639-700, rules 테스트의 시드(131-153)·청크·디렉터리·users 구간만 열었다. 에뮬레이터 테스트·vitest는 이 단계에서 다시 돌리지 않았다(A0 전체 실행에서 통과).
- **재현하지 않은 것**: 에뮬레이터에서의 동시성(락 직렬화·ABORTED 재시도). A3-001은 가드 통과를 순수 함수 재현과 정독으로 확인했다. 라우트를 실행해 끝까지 탈취하는 재현은 하지 않았다.
- **범위 밖 부분 읽기**(호출 계약 확인용): domain(`roles`·`scheduleMutation`·`scheduleValidation`·`overlap` 2인 지원 부분·`auditLog`·`apiErrorStatus`·`clientMutation`·`houseCoachValidation`·`nameSearch`·`voucherPricing`·`staffAttendance`·`dataReset`·`accountConsistency`·`signup`),
  services(`monthly-usage`·`schedule` 270-312·`house-coach`·`pattern`·`settings`), features 일부(`useCalendarData`·`CalendarCommandBar`·`UnifiedCalendar`·`useClientCsvImport`·`CoachAutoRosterPanel`·`StaffAttendancePanel`·`EditAccountModal`·`RateTablePanel`·`AppShell`·`auditLogView`).
- **읽지 않은 것**: `typeABonusAllocation`·`workCalculation`·`coachAutoRoster`·`teamConfig`·`availability` 본문(A2 범위 — 호출 방식만 확인),
  `scripts/role-smoke-core.js`·`check-roles-data.js` 본문, Vercel 배포 설정(x-forwarded-for 덮어쓰기·maxDuration·WAF), Firestore TTL 정책의 실제 활성 여부, `users.memo`의 실제 내용.

## 2. 영역별 평가

점수는 읽기 담당이 매긴 10점 만점이다. 묶음마다 매긴 사람이 달라 영역 간 비교는 참고용이다.
검증에서 하향된 내용(조회 라우트의 한도 소진 → A3-009 Minor 등)은 점수에 반영돼 있지 않다.

| 영역 | 설계 | 정확성 | 보안 | 테스트 | 점수 |
| --- | --- | --- | --- | --- | ---: |
| ① 근무 저장·삭제 트랜잭션 (`routes/schedules.ts`·`schedules/scheduleTransaction.ts`) | 읽기 → 계산 → 쓰기 3단계와 근무자·대상자 축 ±2일 조회가 견고하다. POST 323줄 단일 함수, POST·DELETE 무효화 블록 복붙, 락 인라인 복제(A3-040) | 읽기가 모두 쓰기 앞이고, 수정 전 문서·형제가 게이트·신호에 같은 트랜잭션으로 들어간다. 쓰기 수 날짜/월 혼동(A3-022)·순서 의존(A3-023)·중복 id(A3-042)·감사 가산 값 부재(A3-018) | 편집자 게이트와 staff 담당 검사가 신규·기존 대상자 양쪽에 걸리고 id 형식·본문 크기·레이트리밋이 있다. 형제 갱신의 담당 밖 수정(A3-050)·원문 노출(A3-013) | 형제 재배분·공휴일 색인·자정 분할·2인 지원·게이트·신호를 덮는다. 연간 한도·시니어·429·409·공백·staff 수정·삭제·동시성은 없다(A3-007) | 7.5 |
| ① 캐시 게이트·신호 (`scheduleMonthGate`·`scheduleVersions`·소스 키) | 대상자 맵·trackedVersion·월별 카운터와 "version − trackedVersion" 안전장치가 일관된다. 캐스팅 반복만 아쉽다 | 소스 키 규칙이 읽기·쓰기 양쪽에서 같고, 버전을 데이터보다 먼저 읽어 경합 때 재계산 쪽으로 기운다 | 서버 전용(rules 차단), 신호는 admin·staff만 읽는다 | 단위 8건·통합 4건이 핵심 불변식을 고정한다 | 8.5 |
| ① 보고서·월 사용량·월 근무 캐시 (`reportCache`·`monthlyUsageCache`·`reportSourceQueries`·`reportCacheStore`) | 미스 때 필요한 축만 읽는 조회와 폴백, 월 분할이 읽기 예산에 충실하다. 월 근무 캐시에 singleFlight가 없고(A3-037) 공휴일이 공통 게이트다(A3-004) | "증분 = 전체"를 통합 테스트가 고정한다. 인덱스 누락 폴백은 (service,date) 한 곳뿐 | 응답 시점에 인가하는 구조는 올바르다. 없는 id에도 캐시를 쓴다(A3-009) | 월 사용량·근무자 월 캐시·공휴일 색인은 풍부. 대상자 월·payroll·selfPay 히트/미스 없음 | 7.5 |
| ① 조회 라우트 (by-clients·by-workers·mine·worker-summary·monthly-usage·payroll·self-pay) | 서버가 인가·필드 축소를 맡는 경계가 명확하고 주석이 근거를 적는다. parsePeriod 5벌·id 위생 불균일(A3-042) | monthly-usage 코치 분기 도달 불가와 코치·지원인력 403(A3-003), worker-summary 공휴일 소스 상이(A3-041) | 식별자 제거·팀 밖 익명화·담당∪팀 필터는 올바르다. 임의 id 캐시 쓰기·GET 한도 없음(A3-009) | worker-summary만 있다(A3-006) | 6.5 |
| ② 대상자 라우트 (`clients`·`clients/search`·`directories/rebuild`) | staff는 담당 대상자의 서비스 설정만, 생성·삭제는 admin. deleteFields·디렉터리를 같은 트랜잭션에서 갱신 | 빈 칸 = 삭제·중복 id 거부·디렉터리 정리를 확인했다. 200건 × 3쓰기(A3-026)·담당 배열 통째 교체(A3-031)·파생 문서 잔존(A3-044)·재생성 경합(A3-032) | 인가는 올바르나 검색의 열거 방지가 약하다(A3-011) | 라우트 테스트 0건 | 6.5 |
| ② 관리자 설정 라우트 (holidays·house-coach-config·monthly-rates·team-config·unit-prices·staff-attendance) | requireAdmin + 같은 batch·트랜잭션 감사 로그 + 색인·reportSources 같은 batch가 일관된다 | 단가 구간 겹침(A3-029)·중복 근태(A3-030)·lost update(A3-031)·GET 프록시 오류 처리(A3-033) | 문제 없음(전부 admin, apiConfig는 admin만 읽음) | 라우트 테스트 0건 | 7.5 |
| ② 주거코치 근무 (`house-coach-shifts`) | 락 공유·겸직 교차 검사·마커 규칙까지 챙긴 트랜잭션 | 52h·겹침·자기 문서 제외는 올바르다. 겸직 시간 미합산(A3-025)·쓰기 수 가드 없음(A3-026)·순서 의존(A3-023)·52h 초과 500(A2-042) | admin 전용 + 레이트리밋 | 라우트 테스트 0건 — 이 묶음 최대 공백 | 7 |
| ③ `firestore.rules` | 기본 거부·문서별 읽기 범위 명시·클라이언트 쓰기 전면 금지, get() 1회 판정으로 20회 상한 준수 | 담당·팀 판정과 10명 청크 예산을 테스트가 고정. 레거시 폴백이 users get·list에는 없다 | 코치 차단·workerAvailability·auditLogs 제한이 일치. users 문서 전체 공개(A3-012) | 44개. 비활성·users 쓰기·레거시 공백(A3-021) | 8 |
| ③ `firestore.indexes.json` | 21개가 쿼리와 거의 1:1, (service,date)는 폴백까지 | 누락 인덱스 없음, 미사용 2개(A3-039) | 해당 없음 | 자동 대조 없음(에뮬레이터는 복합 인덱스를 강제하지 않음) | 9 |
| ③ 인증·권한 판정 (`firebase/admin.ts`·`access/`) | users 1건으로 활성·역할·팀을 얻고 점검 플래그를 10초 캐시 | isActive로 즉시 차단. checkRevoked 없음·mustChangePassword 서버 미강제(A3-015) | 토큰 오류를 정규화한다. 세션 무효화가 약점 | 단위 테스트 없음(A3-005) | 6 |
| ③ admin·account 라우트 | 보상 래퍼·같은 배치 감사·스코프 레이트리밋이 일관된다 | data-reset 경합(A3-017)·본인·마지막 admin(A3-016)·null 500(A3-014)·중복 아이디 500(A3-034) | reset-password 겸직 대상 우회(**A3-001 Critical**) | 라우트 테스트 0건 | 5 |
| ③ setup·signup (무인증 경계) | setup은 시크릿·상수시간 비교·트랜잭션 잠금·stale TTL·롤백. signup은 이중 한도 + 승인 대기 | setup 검증 오류가 500 | signup 쓰기 증폭(A3-002) | 테스트 없음 | 6 |
| ③ AI 경계 (`geminiClient`·`routes/ai`) | 서버 전용 키·헤더 전달·시스템/사용자 분리·구조화 출력 + knownIds 검증·저장 안 함·사용자별 한도 | 타임아웃·거절·부분 JSON 처리가 꼼꼼하다. parse-roster 감사 우회(A3-020) | 원문·키 비노출, `redirect: "error"`. 이름 보간 불일치(A3-054) | geminiClient 15 · 라우트 각 8~9 | 9 |
| ③ directory (파생 요약) | merge 깊은 병합을 FieldValue.delete로 명시, complete는 전체 재작성에만 | 증분과 재생성의 경합(A3-032) | clients 요약은 서버 전용, workers 요약은 memo 포함으로 coach에 열림(A3-012) | 재생성 5·증분 4. 경합·전수성 없음 | 8 |
| ③ monitoring (`read-usage`) | Firestore를 읽지 않고 Monitoring REST로 센다. 후보 지표 폴백, 1분 캐시·실패 비캐시 | 400·404 삼킴(A3-035) | 원문 비노출, admin 전용 | 12개(400 본문 사례 없음) | 8 |
| ③ http·security (`apiErrorResponse`·`jsonBody`·`rateLimit`) | 공용 오류 계약·UTF-8 바이트 크기 제한·스코프 레이트리밋 트랜잭션이 단순하고 재사용된다 | null 본문·테스트용 text() 분기(A3-014) | 모든 Error.message 노출(A3-013), 읽기 경로 한도 인프라 없음 | jsonBody 1 · apiErrorResponse 3 | 6 |
| ③ `src/app/api` 어댑터 36개 | 전부 1~3줄 re-export(합 106줄), runtime 선언 통일(team-config만 누락) | 메서드 export가 구현과 일치 | 어댑터에 우회 경로 없음 | 아키텍처 테스트가 구조를 강제 | 9.5 |

## 3. 발견

Critical 1 · Important 7 · Minor 41 · Info 9 (합 58). 검증에서 하향된 6건은 상태 칸에 "하향"으로 적었다.

| ID | 심각도 | 태그 | 위치 | 요약 | 제안 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| A3-001 | Critical | 보안·정확성·테스트 | `src/server/routes/admin/reset-password.ts:44-51, 67, 81` · `admin/accounts.ts:55` · `admin/users/[uid].ts:38` | staff의 "담당 지원인력 비밀번호 재설정" 가드가 `hasRole(target, "worker")`와 담당 공유만 본다. 역할은 합집합이라 worker를 겸한 admin·staff 계정도 통과하고, 새 임시 비밀번호가 응답 본문에 평문으로 나간다 — staff가 admin 계정을 탈취할 수 있다 | 비 admin 행위자는 대상이 admin·staff를 하나라도 가지면 403(`hasAnyRole(target, ["admin","staff"])`). 겸직 대상을 포함한 역할 매트릭스 라우트 테스트 추가. 임시 비밀번호 전달 방식 재검토 | 확정(검증 2명) · B5 |
| A3-002 | Important | 보안·최적화 | `src/server/routes/signup.ts:11-40, 46-74` · `src/server/security/rateLimit.ts:35-38` | 무인증 `/api/signup`은 IP당 5회/분·전역 30회/분뿐이고 일일 상한·대기 건수 상한·CAPTCHA가 없다. 가입 1건이 쓰기 4건이라 IP 하나로 하루 ≈28,800 쓰기(Spark 20,000 초과)가 된다. 한도 초과 요청도 읽기 1건씩 쓰고, 전역 한도는 정상 가입을 막는 수단이 된다 | 대기 신청 상한·일일 가입 상한, App Check 또는 Turnstile, 플랫폼 보증 IP 헤더와 IPv6 /64 집계, 레이트리밋 문서 TTL | 확정(쓰기·읽기 수) · 헤더 동작 미확인 · B5 |
| A3-003 | Important | 정확성·청소·주석 | `src/server/routes/reports/monthly-usage.ts:31-33, 38, 54-59` · `src/services/monthly-usage.service.ts:13-24` · `src/features/calendar/components/CalendarCommandBar.tsx:268-278, 298` · `useCalendarData.ts:179-219` | monthly-usage의 "주거코치는 명시한 대상자만" 분기는 38행 게이트(admin 또는 staff만)에 막혀 실행될 수 없고 클라이언트는 clientIds를 보내지 않는다. 화면은 역할과 무관하게 현황을 열어 지원인력·순수 주거코치는 매번 403과 "지난 근무를 불러오지 못해…" 토스트를 본다. 주석 "admin·coach는 전체"도 낡았다 | 코치·지원인력에게 이월이 필요 없으면 분기·주석을 지우고 UI에서 현황 로드를 막는다. 필요하면 게이트·클라이언트를 고친다. 역할별 응답 라우트 테스트로 고정 | 확정 · A4·A5 |
| A3-004 | Important | 최적화 | `src/server/cache/monthlyUsageCache.ts:56-69, 129-168, 177-187` · `src/server/routes/holidays.ts:168, 204` | 현황 이월 캐시가 콜드·공휴일 수정·대상자 미상 변경 때 창의 모든 달(10~13개월)을 `Promise.all`로 동시에 전체 재조회한다. 공휴일 소스가 창 전체의 공통 게이트라 공휴일 1건 수정이 전 달을 식힌다. 월 ≈6,000건이면 한 요청이 6~8만 읽기로 일일 한도를 넘을 수 있다 | 공휴일 무효화를 바뀐 날짜의 월로 좁히고, 전체 재계산 월을 요청당 상한·순차로 처리. refresh 제한, maxDuration 명시, 단일 요청 읽기 상한 로그 | 확정(동작) · 규모 추정 · B4 |
| A3-005 | Important | 테스트·보안 | `src/server/routes/admin/*` · `account/password.ts` · `setup.ts` · `signup.ts` · `directories/rebuild.ts` · `src/server/firebase/admin.ts` | 인증·계정 경계 라우트의 테스트가 0건이고 `requireActiveUser`·`requireAdmin`·`requireScheduleEditor`와 점검 모드 캐시의 단위 테스트도 없다. A3-001이 이 공백에서 살아남았다 | Admin 모킹 라우트 단위 테스트: reset-password 역할×담당×겸직, setup 409·stale 잠금, signup 429·login-id-taken, data-reset 동시 시작·재개, 보상 실패, requireActiveUser 표 | 확정 · A7 |
| A3-006 | Important | 테스트·보안 | `src/server/routes/schedules/by-clients.ts`·`by-workers.ts`·`mine.ts` · `src/server/routes/reports/monthly-usage.ts`·`payroll.ts`·`self-pay.ts` | rules를 우회하는 조회 라우트 6개의 인가·필드 축소에 라우트 테스트가 없다(worker-summary만 있음). by-workers의 "대상자 식별자 제거"처럼 라우트를 열어 둔 근거가 테스트로 고정되지 않았다 | worker-summary.test 방식으로 역할×대상자 표, 31명 거부, 응답 키 허용 목록 단언, mine 담당 해제 필터, monthly-usage 역할별, payroll·self-pay admin 외 403 | 확정 · A7 |
| A3-007 | Important | 테스트 | `tests/integration/schedules.route.test.ts` ↔ `src/server/routes/schedules.ts:171-188, 213-218, 279-297, 508-512` | 저장 트랜잭션의 서버 분기 일부에 통합 테스트가 없다: 돌봄코치 연간 한도, 시니어 일 한도 거부, 429, 쓰기 상한 409, 공백 근무, staff의 타 대상자 근무 수정·삭제, 없는 id 400, 동시 저장 락 | 위 8개 사례를 통합 테스트로 추가. 인덱스 누락은 에뮬레이터가 강제하지 않으므로 정적 대조로 둔다 | 확정 · A7 |
| A3-008 | Important | 테스트 | `src/server/routes/` clients · clients/search · holidays · house-coach-config · house-coach-shifts · monthly-rates · patterns · schedule-scenarios · staff-attendance · team-config · todos · unit-prices · worker-availability · directories/rebuild | 나머지 14개 라우트에 핸들러 테스트가 없다. house-coach-shifts 트랜잭션(주 52h·겹침·락·겸직), clients의 staff 허용 필드·deleteFields, 시나리오 소유자, worker-availability 병합 같은 위험 분기가 모두 무검증이다 | `schedules.route.test` 하네스를 재사용해 house-coach-shifts → clients → scenarios → worker-availability → todos·patterns → holidays 순으로 추가 | 확정 · A7 |
| A3-009 | Minor | 보안·최적화 | `src/server/routes/schedules/by-workers.ts:48-54` · `by-clients.ts:36-40, 76-96` · `worker-summary.ts:28-52` · `src/server/cache/reportCache.ts:268-311` · `reportCacheStore.ts:53-64` | 조회 라우트가 id의 형식·존재를 검증하지 않고 캐시 미스마다 `reportCaches`에 문서를 쓴다(by-workers는 형식 검사도 없음, by-clients는 admin 경로 존재 확인 없음, worker-summary는 존재 확인 없음). `/`가 든 id는 의도하지 않은 하위 경로 문서를 만들거나 SDK 오류 원문을 500으로 낸다. GET 라우트에는 레이트리밋도 없다 | id를 `isValidFirestoreDocumentId`로 400 처리, 존재하는 인력·대상자만 캐시 쓰기, year 범위 축소. 읽기 한도 대책은 B5에서 전역으로 | 확정 · 하향(Important→Minor) · B5 |
| A3-010 | Minor | 최적화·보안 | `src/server/routes/patterns.ts:111-130` · `todos.ts:82-98` · `staff-attendance.ts:70-85` · `clients.ts:64-79` · holidays · unit-prices · monthly-rates · schedule-scenarios · team-config · house-coach-config | 쓰기 라우트 대부분(레이트리밋은 schedules·house-coach-shifts·worker-availability뿐)에 사용자별 한도가 없어 요청 1건이 최대 ≈400 읽기를 쓸 수 있다. 다만 편집자는 SDK로도 직접 반복 조회할 수 있어 라우트 한도만으로는 한도 소진을 막지 못한다 | 편집 라우트 공용 `consumeMutationRateLimit` 헬퍼(클라이언트 재시도 루프 방어), 배치 id 수 상한 축소, 읽기 전 형식 검증 | 추정 · 하향(Important→Minor) · B4·B5 |
| A3-011 | Minor | 보안·주석 | `src/server/routes/clients/search.ts:25-39` · `src/domain/shared/nameSearch.ts:47-52` · `src/domain/access/clientDirectory.ts:79-81` | 주석은 "너무 짧은 질의는 전체 열거라 거부한다"인데 `MIN_QUERY_LENGTH = 1`이고 초성 질의·횟수 제한이 없어, 주거코치가 1글자 질의를 반복해 전 대상자의 이름·팀·id를 모을 수 있다(바우처·금액은 아님). 최소 길이를 올려도 부분일치 검색이라 열거를 완전히 막지는 못한다 | 주석과 상수를 맞추고 사용자별 검색 한도. 열거 방지를 보장할 수 없으면 CLAUDE.md의 "열거를 막고"를 "대량 열거를 어렵게 한다"로 | 확정 · 하향(Important→Minor) · B5 |
| A3-012 | Minor | 보안 | `firestore.rules:81-98, 108-110` · `src/domain/access/workerDirectory.ts:9-12` | users list·get 규칙이 staff·coach에게 활성 worker·coach 문서 **전체**(loginId·email·memo·organizations)를 연다. 디렉터리를 "화면이 쓰는 필드만"으로 줄인 의도가 규칙에서는 실현되지 않고, coach가 읽는 `directories/workers`에도 memo가 있다 | 디렉터리가 complete인 환경에서 non-admin의 users list·get을 닫거나, memo를 admin·staff 전용 문서로 분리 | 확정 · B5 |
| A3-013 | Minor | 보안·정확성 | `src/server/http/apiErrorResponse.ts:5-21` · `src/server/routes/setup.ts:126` | `apiErrorResponse`가 모든 `Error.message`를 응답 본문에 싣는다. 인덱스 누락(콘솔 URL·프로젝트 id), SDK 경로 오류, `NOT_FOUND … /databases/…`, 자격증명 미설정 문구가 무인증 `/api/signup`까지 그대로 나간다. setup은 검증 실패도 500이다 | 코드 형식(`^[a-z][a-z0-9-]*$`) 메시지만 통과시키고 그 외는 일반 문구 + 서버 로그. setup은 공용 상태 매핑 사용 | 확정 · B5 |
| A3-014 | Minor | 정확성 | `src/server/http/jsonBody.ts:10-22` → `account/password.ts:13` · `admin/*` 5곳 · `clients.ts:64` · `holidays.ts` PUT · `patterns/[id]/active.ts` · `todos/[id]/done.ts` | `readJsonBody`가 `any`를 돌려주고 본문 `null`을 거르지 않아 구조 분해하는 라우트가 400이 아니라 TypeError 500을 낸다. `request.text`가 없을 때의 `request.json()` 분기는 크기 제한과 `invalid-json` 변환을 우회한다 | 비객체 본문을 400으로 거르는 `readJsonObject`, unknown 기반 반환 타입, text() 부재 분기는 테스트 주입으로 | 확정 |
| A3-015 | Minor | 보안 | `src/server/firebase/admin.ts:94-101` · `src/server/routes/account/password.ts:10-34` · `src/features/app-shell/AppShell.tsx:67, 82` | ID 토큰을 `checkRevoked` 없이 검증하고 `revokeRefreshTokens`를 부르지 않는다. `mustChangePassword`는 UI 리다이렉트로만 강제되고, 비밀번호 변경에 현재 비밀번호·최근 로그인 확인이 없다 | 민감 경로만 `verifyIdToken(token, true)`, 초기화·비활성화 때 토큰 폐기, 변경 시 `auth_time` 확인, 임시 비밀번호 상태의 API 제한 | 확정 · B5 |
| A3-016 | Minor | 정확성·보안 | `src/server/routes/admin/users/[uid]/active.ts:16-47` ↔ `admin/users/[uid].ts:41` | 관리자가 자기 자신이나 마지막 활성 관리자를 비활성화하는 것을 서버가 막지 않는다(역할 제거는 본인만 막고 "admin 0명"은 막지 않는다). 전원이 잠기면 setup도 409라 콘솔로만 복구한다 | 본인 비활성화 400, 비활성화·admin 제거 모두 트랜잭션 안에서 "활성 admin ≥ 1" 확인 | 확정 · A6(UI 가드) |
| A3-017 | Minor | 정확성·보안 | `src/server/routes/admin/data-reset.ts:37-83, 131-161` | 두 요청이 동시에 idle을 읽으면 진 쪽은 재시도에서 `data-reset-in-progress`를 던지지만 첫 시도에서 대입된 `operationId`가 남아, catch가 이긴 쪽 문서를 `failed`로 덮는다 → 점검 모드가 풀린 채 삭제가 계속된다. 버튼이 진행 중 비활성이라 두 관리자의 거의 동시 실행에서만 난다 | 트랜잭션 반환값으로 operationId를 받고 커밋 성공 뒤에만 실패 기록, 잠금 충돌은 항상 409 | 추정 · 하향(Important→Minor) |
| A3-018 | Minor | 정확성·주석 | `src/domain/audit/auditLog.ts:63-90` · `src/server/schedules/scheduleTransaction.ts:148-173` · `src/server/routes/schedules.ts:378-387` | 근무 감사 로그 summary에 bonusHours가 없고 변경 전 값도 없어, 형제 재배분(가산 변경) 감사 문서가 변경 전후가 같은 요약으로 남는다. 주석은 "급여·청구에 영향이 있는 값이라 기록한다"고 한다 | summary에 bonusHours·hasWarning을, update·형제 갱신에 before 값을 넣고 주석을 실제에 맞춘다 | 확정 · 하향(Important→Minor) |
| A3-019 | Minor | 보안·정확성 | `src/server/routes/clients.ts:110-121` · `src/domain/audit/auditLog.ts:92-113` | 대상자 수정 감사 로그가 바뀐 필드·이전 값을 남기지 않아 바우처 시간·이월·장기요양 금액을 누가 바꿨는지 답할 수 없다. 비활성화와 완전 삭제가 같은 `client.delete`다 | summary에 changedFields와 한도·바우처 시간 전후 값, delete에 mode(soft·hard) | 확정 · A2-050 관련 |
| A3-020 | Minor | 정확성·모듈화 | `src/server/routes/ai/parse-roster.ts:79-83` · `src/domain/audit/auditLog.types.ts:21, 228-237` · `src/features/settings/components/auditLogView.ts:31, 106-109` | parse-roster는 감사 로그를 빌더 없이 인라인으로 써서 액션 `ai-roster-parse`가 유니온·라벨에 없고 요약 키가 달라, 변경 이력 화면에 "해석 undefined건"이 나온다 | `buildAiRosterParseAuditLog`와 액션 `ai.parseRoster`를 유니온·라벨·요약 렌더에 등록 | 확정 |
| A3-021 | Minor | 테스트·보안 | `tests/firestore/firestore.rules.test.ts:131-153, 749-780` ↔ `firestore.rules:16-27, 81-98` | rules 테스트에 비활성 사용자 거부, users 직접 쓰기(자기 roles 승격) 거부, 레거시 role 폴백 단언이 없다(`legacy-worker`는 시드만 된다) | 세 사례 테스트 추가 | 확정 · 하향(Important→Minor) · A7 |
| A3-022 | Minor | 정확성 | `src/server/routes/schedules.ts:99, 108, 372-376, 392` ↔ `498-506` | POST의 커밋 전 쓰기 수 검사가 월 게이트를 **날짜 수**(`affectedMonthDates.size`)로 세고 형제의 달은 빠뜨린다(DELETE는 월 수로 정확). 한 달 31일에 걸친 150건 배치는 실제 452쓰기인데 482로 계산돼 409가 난다. 콜백이 바깥 변수를 변이해 재시도에 안전하지 않다 | DELETE와 같은 `monthKeysFromDates` 헬퍼 공유, 변수를 콜백 지역으로, 이름을 `affectedDates`로 | 확정 |
| A3-023 | Minor | 정확성 | `src/server/routes/schedules.ts:220-253` · `house-coach-shifts.ts:122-173` | 한 요청 안의 수정 항목은 자기 옛 문서만 비교에서 빠져 검증이 순서 의존적이다. 두 근무의 시간·근무자를 맞바꾸는 교환은 어떤 순서로도 통과하지 못한다. 2인 지원의 "짝을 먼저" 제약과 시나리오 반영·코치 자동 편성의 "삭제 선행"도 같은 원인의 우회다 | 배치 시작 때 수정 대상의 옛 문서를 모두 빼고 최종 상태로 검사. 바꾸기 전에 교환·2인 지원 통합 테스트부터 추가 | 확정 · A4·A5 |
| A3-024 | Minor | 정확성 | `src/domain/schedule/scheduleMutation.ts`(`getScheduleMutationErrorStatus`) · `src/server/routes/schedules.ts:405, 534` · `src/domain/shared/apiErrorStatus.ts:24-39` | `/api/schedules` 전용 상태 매핑이 `maintenance-mode`·`request-too-large`를 500으로 돌려준다(공용 매핑은 503·413). 락 경합이 재시도를 넘기면 `10 ABORTED…` 원문이 500으로 나간다 | 공용 매핑을 먼저 위임하고 schedules 전용 예외만 덮어쓴다. ABORTED는 `schedule-busy`로 정규화 | 확정 · A2-042 관련 |
| A3-025 | Minor | 정확성 | `src/server/routes/house-coach-shifts.ts:84-109, 199` | 주거코치 주 52시간 서버 가드가 겸직자의 지원인력 근무(schedules) 시간을 합치지 않는다(겹침만 교차 검사). `/api/schedules`에는 52시간 가드 자체가 없어(A1-017) 겸직 합산은 어디에도 없다 | 정책 확인 뒤 겸직 코치의 해당 주 schedules를 합산하거나 "코치 근무만 센다"를 문서화 | 추정 · 업무 확인 |
| A3-026 | Minor | 정확성 | `src/server/routes/clients.ts:83-122` · `src/domain/client/clientMutation.ts:8` · `src/features/settings/components/useClientCsvImport.ts:31-34` · `src/server/routes/house-coach-shifts.ts:30, 194-217` | 배치 상한 200이 커밋 쓰기 500건 한도와 맞지 않는다. 대상자는 건당 3쓰기라 200건 청크(CSV 기본)가 600쓰기이고, 주거코치 근무도 건당 2쓰기 + 락 삭제 + 신호다. schedules와 달리 쓰기 수 가드가 없고, 에뮬레이터는 600쓰기도 통과시켜 테스트로 잡히지 않는다 | clients 상한 160 이하 또는 쓰기 수 계산 가드(409), CSV 청크 150, 공용 쓰기 수 헬퍼 | 추정(운영 한도 미확인) |
| A3-027 | Minor | 정확성·주석 | `src/server/routes/worker-availability.ts:82-88, 188-219` | FieldPath 주석은 "점·백틱이 섞여도 안전"이라 하지만 id에 `.`이 있으면 SDK가 실패한다(에뮬레이터 재현). DELETE는 인력 존재를 확인하지 않아 임의 키를 전 인력 공유 문서에 쌓을 수 있다 | DELETE도 활성 worker·coach 확인 또는 기존 키만 비움, 주석 정정, id 형식 제한 | 확정 · A2-023 관련 |
| A3-028 | Minor | 정확성 | `src/server/routes/patterns.ts:99-104, 136-137, 195-197` · `patterns/[id]/active.ts:11-16, 42` | 비활성화된 대상자의 패턴은 admin도 삭제·수정·끄기를 할 수 없다(세 경로가 모두 대상자 활성을 요구). 대상자 비활성화는 패턴을 정리하지 않는다 | 삭제·끄기는 비활성 대상자도 허용하고 생성·수정만 활성 요구. 또는 비활성화 때 패턴을 함께 끔 | 확정 |
| A3-029 | Minor | 정확성 | `src/server/routes/unit-prices.ts:18-52, 68-98` · `src/domain/voucher/voucherPricing.ts:20-34` | 장기요양 단가표에 같은 (연·서비스·등급) 구간의 중복·겹침 검사와 basePrice 상한이 없다. 조회는 첫 일치 행을 써서 가격이 다른 겹침이 생기면 금액이 조용히 바뀐다 | 트랜잭션에서 구간 겹침 거부(수정 때 자기 제외), 상한, 가져오기는 자연키 upsert | 확정 |
| A3-030 | Minor | 정확성 | `src/server/routes/staff-attendance.ts:59-63, 87-91` · `src/domain/payroll/staffAttendance.ts:19-45` · `src/features/settings/components/StaffAttendancePanel.tsx:67-70` | 같은 직원·같은 날 근태 중복을 막지 않아 연차가 이중 차감될 수 있다. 화면은 비활성 직원을 고르게 하지만 서버는 활성만 허용해 퇴사자 기록 정정이 막힌다 | (staffId, date) 유일성(문서 id 고정), 수정·삭제는 비활성 직원도 허용 | 확정 · A6 |
| A3-031 | Minor | 정확성 | `src/server/routes/clients.ts:105-110` · `src/features/settings/components/account/EditAccountModal.tsx:94-106` · `src/server/routes/monthly-rates.ts:67-82` · `house-coach-config.ts:111-114` · `holidays.ts:96` | "통째 교체" 쓰기(담당 배열·한도 맵·월 시급·코치 설정·apiConfig)에 낙관적 동시성 검사가 없어 마지막 저장이 앞선 저장을 덮는다. worker-availability의 mergeFields 처리와 대조된다 | 담당 변경은 추가·제거 델타로 받고 그 밖은 updatedAt 비교. apiConfig는 merge로 | 추정 |
| A3-032 | Minor | 정확성 | `src/server/directory/rebuildDerivedDocs.ts:53-86` · `src/server/routes/directories/rebuild.ts:22-26` | 파생 요약 재생성이 비트랜잭션 "전체 읽기 → 통째 덮어쓰기 + complete"라, 그 사이 커밋된 증분 갱신(승인·메모·대상자 수정)이 사라진 채 완전으로 굳고 폴백도 하지 않는다. 재생성 중 동시 편집이 있어야 해 드물다 | 문서 1건이므로 get+set을 한 트랜잭션으로, 또는 updatedAt 재검증. force에 단일 플라이트 | 추정 |
| A3-033 | Minor | 정확성 | `src/server/routes/holidays.ts:37-83` | 공휴일 GET 프록시의 `decodeURIComponent`·설정 읽기가 try 밖이고, 인증 실패를 모두 403으로 뭉개며, 외부 fetch에 타임아웃·`res.ok` 검사가 없고 year·month를 검증하지 않는다 | 표준 `apiErrorResponse` 패턴, year·month 검증, 8초 타임아웃 | 확정 |
| A3-034 | Minor | 정확성 | `src/server/routes/admin/accounts.ts:66-68` ↔ `signup.ts:83` | 관리자 계정 생성에서 아이디 중복이 Firebase 영문 원문 500으로 나간다(signup은 `login-id-taken` 409) | `isEmailAlreadyExists` 변환을 공용으로 올려 적용 | 확정 · A2-045 관련 |
| A3-035 | Minor | 정확성 | `src/server/monitoring/firestoreUsage.ts:91` | Monitoring 400·404를 모두 "지표 없음"으로 삼켜, 요청이 잘못되거나 API가 바뀌어도 읽기 카드가 `ok`·0건으로 보인다 | 지표 미존재 본문만 found:false로, 그 외 400은 error + 로그 | 추정 |
| A3-036 | Minor | 최적화·정확성 | `src/server/schedules/scheduleTransaction.ts:52-107` · `src/server/routes/schedules.ts:175-186, 462-470` | 날짜 락(`date-YYYY-MM-DD`)이 조직 전체 단위이고 트랜잭션 안의 읽기가 청크·연도별로 직렬(`for…await`)이라 락 보유가 길다. 경합 때 재시도마다 검증 조회 전체를 다시 읽는다 | 독립 읽기를 `Promise.all`로 병렬화. 락 입도 분리는 판정 축 검증과 함께 별도 설계. 경합 소진 오류 정의 | 추정 · A1-015 · B4 |
| A3-037 | Minor | 최적화 | `src/server/cache/reportCache.ts:268-369` · `src/server/routes/schedules/by-clients.ts:57-59` | 근무자·대상자 월 근무 캐시에는 singleFlight가 없고 대상자마다 버전 getAll → 캐시 get을 따로 한다. 저장 직후 같은 대상자를 보던 N명이 동시에 미스하면 같은 쿼리가 N번 나간다 | cacheId 단위 singleFlight, by-clients는 버전·캐시 문서를 한 번의 getAll로 | 추정 · B4 |
| A3-038 | Minor | 최적화 | `src/server/routes/house-coach-shifts.ts:63-96` | 같은 코치·대부분 겹치는 날짜 범위의 houseCoachShifts를 두 번 조회한다(±1일 충돌용, 주 52h용). 월 단위 저장에서 읽기가 거의 두 배다 | 두 범위의 합집합으로 한 번 읽고 메모리에서 나눈다 | 확정 · B4 |
| A3-039 | Minor | 최적화·청소 | `firestore.indexes.json:47-55, 105-112` | 복합 인덱스 21개 중 `schedules (workerId, date, startTime)`는 쓰는 쿼리가 없고 `users (role, isActive)`는 `where('role')` 쿼리가 0건이다. 누락 인덱스는 발견하지 못했다 | 콘솔 사용량 확인 뒤 삭제 후보. role 인덱스는 check:roles 0건 증적 뒤(A1-019) | 추정 · A1-019 |
| A3-040 | Minor | 모듈화·정확성 | `src/server/routes/schedules.ts:85-407, 357-398 ↔ 488-529` · `house-coach-shifts.ts:58-61, 210, 251-254, 266` · `src/server/cache/reportCache.ts:109` · `cache/scheduleMonthGate.ts:46` · `schedules/scheduleVersions.ts:46` | POST 핸들러가 323줄 단일 함수이고 캐시 무효화·쓰기 수 블록이 POST·DELETE에 복붙돼 있다(쓰기 수 식만 서로 다름 — A3-022). house-coach-shifts는 락 헬퍼를 쓰지 않고 인라인 복제하며, `(writer as WriteBatch).set` 캐스팅이 세 곳에 있다 | `buildCacheBumpPlan`·`queueCacheBumps`를 두 경로가 공유, POST 분할, 락 헬퍼 치환, `Pick<WriteBatch, "set">` 공용 타입 | 확정 |
| A3-041 | Minor | 모듈화·최적화 | `src/server/routes/schedules/worker-summary.ts:13, 51-52, 92-100` · `src/architecture/architecture-boundaries.test.ts:133` | worker-summary만 공휴일을 holidayIndex 없이 holidays 범위 쿼리로 읽고(C-020의 예외), `FieldPath`를 `firebase-admin/firestore`에서 직접 import한다. 아키텍처 테스트는 `app/api`만 검사해 `server/routes`의 직접 import를 못 막는다 | `fetchHolidaySet` 재사용, import를 `@/server/firebase/firestore`로, 테스트 규칙 확장, 중복 filter 제거 | 확정 · A7 |
| A3-042 | Minor | 청소 | `src/server/routes/reports/payroll.ts:8-18` · `self-pay.ts:8-18` · `schedules/by-clients.ts:22-34` · `by-workers.ts:36-46` · `mine.ts:17-27` · `src/server/routes/schedules.ts:415-417` | 같은 `parsePeriod`가 5곳, id 목록 파서가 여러 곳에 복붙돼 있고 미사용·별칭 export가 있다. DELETE의 잘못된 id가 `invalid-schedule-batch-size`로 보고되고, POST·DELETE 모두 중복 id를 거르지 않는다(감사 로그 중복·쓰기 수 이중 계산) | `server/http/reportParams.ts`에 parsePeriod·parseIdList, DELETE 오류 코드 `invalid-schedule-ids`, 중복 id는 400 | 확정 |
| A3-043 | Minor | 모듈화·청소 | `src/server/routes/` clients·holidays·house-coach-shifts·patterns·staff-attendance·todos·unit-prices의 DELETE · `patterns.ts:99` ↔ `patterns/[id]/active.ts:11` · `todos.ts:54` ↔ `todos/[id]/done.ts:28-33` | 라우트마다 보일러플레이트가 복사돼 있다 — id 배치 파싱 7벌, `assertEditorClient` 2벌, 할일 담당 검사 2벌, map*Doc 6벌, admin 감사 actor 변환 20여 곳. 규칙이 한쪽만 고쳐질 위험이 있다(A3-028) | `routes` 공용 모듈에 parseIdBatch·assertEditorOwnsClient·감사 actor 헬퍼를 두고 동작 변경 없이 추출 | 확정 |
| A3-044 | Minor | 청소 | `src/server/routes/clients.ts:157-181` | 대상자 완전 삭제가 `scheduleVersions/{id}`·`reportSources/schedulesClient-{id}-*`·`reportCaches/clientMonth-{id}-*`를 남긴다(기능 영향 없음, 문서 누적) | hard 삭제 트랜잭션에서 scheduleVersions 삭제, 월별 문서는 정리 스크립트로 | 확정 |
| A3-045 | Minor | 청소 | `src/server/routes/schedule-scenarios.ts:24-26, 140, 188` · `src/server/http/jsonBody.ts:3` | 시나리오의 800KB 첫 검사는 본문 상한 512KB 때문에 사실상 도달 불가이고, 항목 상한 1,000건보다 먼저 ≈900건에서 413이 난다 | 첫 검사 제거 또는 본문 상한 명시로 한도 체계를 통일하고 관계를 테스트로 고정 | 확정 |
| A3-046 | Minor | 주석·테스트 | `src/server/cache/reportCache.test.ts:434-436` · `reportCache.ts:39-40` · `src/server/routes/schedules.ts:98, 394` | 테스트 제목 "공백 근무는 근무자 축이 없다"와 달리 공백 근무는 `vacant` 키로 게이트를 올린다. SELF_PAY 스키마 v3 사유가 주석에 없고, `affectedMonthDates`는 날짜 집합인데 주석은 월 집합처럼 적는다 | 제목·주석 정정, vacant 케이스를 명시 테스트로(A3-051 결정 뒤) | 확정 |
| A3-047 | Minor | 주석·문서 | `src/server/routes/house-coach-config.ts:2` · `team-config.ts:2` · `schedule-scenarios.ts:1` · `src/architecture/architecture-boundaries.test.ts:253` · `src/server/directory/rebuildDerivedDocs.ts:104` | 경로 주석 3건이 옛 `src/app/api/…` 경로다. `schedule-scenarios.ts:1`은 뒤의 "(실제 구현)" 때문에 구조 테스트 정규식에 걸리지 않아 불일치가 검출되지 않는다. rebuild 읽기 수 주석은 2건(실제 3건)이다 | 주석 정정, 구조 테스트 정규식 완화, 읽기 수를 3건으로 | 확정 · A7 |
| A3-048 | Minor | 문서·청소 | `src/server/routes/admin/accounts.ts:18-45` · `docs/modules/access-operations.md:9` | 계정 불일치 점검 `GET /api/admin/accounts`를 부르는 화면이 없어 `account-consistency-repair-required`가 나면 복구 절차가 사실상 API 직접 호출뿐이다(호출당 Auth 전체 + users 전체 읽기) | 설정 › 시스템에 수동 점검 버튼을 두거나 문서에 "화면 없음"을 명시 | 확정 · A6 |
| A3-049 | Minor | 정확성·테스트 | `src/services/schedule.service.ts:285-304` | `saveSchedulesBatch`는 청크가 실패해 throw하면 앞 청크로 이미 반영된 달의 이월 세션 캐시를 지우지 않아, 같은 세션의 현황에 반영분이 빠진 옛 이월이 나온다 | try/finally로 모은 달을 항상 무효화. `deleteSchedulesBatch`도 확인 | 확정 · A4 이관 |
| A3-050 | Info | 보안·문서 | `src/server/routes/schedules.ts:337-355, 378-387` · `src/server/schedules/scheduleTransaction.ts:152-173` | 가산 재배분의 형제 갱신은 staff가 담당하지 않는 대상자의 근무(bonusHours)도 staff 요청의 트랜잭션으로 고친다. 가산 캡 공유상 필요하지만 인가 모델 문서에 없고 감사에 변경 값도 없다(A3-018) | CLAUDE.md 서버 API 경계 절에 한 줄 추가, 감사에 triggeredBy | 확정 · B5 |
| A3-051 | Info | 최적화 | `src/server/routes/schedules.ts:71-78` · `src/server/cache/reportCacheStore.ts:53-64` | 공백 근무 저장마다 없는 `users/vacant` 읽기 1건과 `schedulesWorker-vacant-*` 게이트 쓰기 1건이 생기고, `by-workers?workerIds=vacant`는 전 대상자 공백 근무 캐시를 만든다. reportCaches에 정리(TTL·상한) 정책이 없다 | 공백을 근무자 축 읽기·키에서 제외, reportCaches 정리 스크립트나 TTL | 확정 · B4 |
| A3-052 | Info | 보안 | `src/server/routes/schedule-scenarios.ts:153-185` | 시나리오 경계는 소유자·크기·형식만 검증하고 스냅샷 내용(담당 밖 대상자 id·baseline)은 신뢰한다. 읽기는 본인·admin뿐이고 반영은 `/api/schedules`가 다시 검증해 노출·우회는 없다. ownerId 없는 레거시 문서는 아무 편집자나 가져갈 수 있다 | 레거시 문서에 ownerId 채우기, "시나리오는 권한 증명이 아니다"를 머리 주석에 | 확정 · A1-016 관련 |
| A3-053 | Info | 보안 | `src/server/routes/directories/rebuild.ts:22-27` | admin의 강제 재생성(force=1)은 센터 전 요약을 다시 쓰는데 감사 로그가 없고, 비관리자의 force=1은 오류 없이 무시된다 | force 재생성에 감사 로그 1건 | 확정 |
| A3-054 | Info | 보안 | `src/server/routes/ai/parse-availability.ts:70-71` ↔ `parse-roster.ts:52-53` | parse-availability는 후보 이름을 이스케이프 없이 시스템 프롬프트에 넣고 parse-roster는 `JSON.stringify`를 쓴다. 결과를 저장하지 않고 id·스키마를 검증하므로 영향은 낮다 | availability도 JSON.stringify, 이름 개행 제거 | 확정 |
| A3-055 | Info | 보안·모듈화 | `src/server/routes/admin/users/[uid].ts:75-78` | staff는 담당과 무관하게 worker 역할을 가진 모든 계정(admin·staff 겸직 포함)의 소속·메모를 편집할 수 있다. reset-password와 기준이 다르고 CLAUDE.md("사회복지사 열람")와도 어긋난다 | 담당 한정 여부를 정하고 A3-001과 같은 겸직 대상 제한 적용, 문서 정정 | 확정 · B5 |
| A3-056 | Info | 청소·모듈화 | `src/server/routes/account/password.ts:15` · `src/server/directory/clientDirectory.ts:34` · `src/app/api/team-config/route.ts:1` · `src/server/routes/admin/reset-password.ts:12` | 소소한 정리: 비밀번호 길이 리터럴 중복, `(writer as WriteBatch)` 단언, team-config 어댑터만 `runtime` 선언 없음(Next 기본이 nodejs라 동작은 같음), `isValidFirestoreDocumentId`가 `domain/schedule`에 있는데 admin·AI 라우트가 씀 | 상수 재사용, 공용 타입, runtime 한 줄, 검증 함수를 `domain/shared`로 | 확정 |
| A3-057 | Info | 보안 | `src/server/routes/setup.ts:27-50` | 부트스트랩 시크릿 추측에 레이트리밋이 없다. 최초 관리자 생성 전에만 의미가 있고 이후는 hasAnyUser·bootstrap 문서가 막는다. 시크릿 불일치가 GET 404·POST 403으로 달라 존재 여부를 구분할 수 있다 | 첫 관리자 생성 뒤 `SETUP_BOOTSTRAP_SECRET` 제거를 배포 체크리스트에 유지 | 확정 · B5 |
| A3-058 | Info | 보안·문서 | `src/server/routes/admin/accounts.ts:54-57` · `admin/users/[uid].ts:36-44` · `admin/users/[uid]/approval.ts:28-33` · `signup.ts:59-60` · `setup.ts:96-97` | A2-059의 선결 확인: 계정을 쓰는 모든 라우트가 `normalizeRoles`(빈 결과는 `invalid-roles`)나 고정 배열을 써서 `{role: "admin", roles: []}` 같은 문서를 만들지 않는다. 남은 위험은 콘솔 직접 편집뿐이다 | A2-059를 "라우트 경로 확인 완료"로 갱신, check:roles 유지 | 확정 · A2-059 갱신 |

### Critical·Important 근거

**A3-001 (Critical) — 겸직 대상 비밀번호 재설정으로 admin 탈취**
- 근거: `reset-password.ts` 44-51행은 행위자가 admin이 아니면 ① `hasRole(target, "worker")` ② 내 담당 대상자의 assignedStaffIds에 대상 uid가 있는가, 둘만 본다. `hasRole`은 `getUserRoles(user).includes(role)`라 `["admin","worker"]`도 true다. 통과하면 67행 `adminAuth.updateUser(uid, {password})`, 81행 `{success: true, newPassword}` 평문 응답이다.
  겸직은 UI가 공식 지원한다(`EditAccountModal` "여러 개 선택 가능 — 겸직 지원", `accounts.ts:55`·`users/[uid].ts:38`의 `normalizeRoles`). 재현: `normalizeRoles(['admin','worker'])` → `["admin","worker"]`, `hasRole(target,'worker')`·`hasRole(target,'admin')` 모두 true(scratchpad `a3/rules/repro.ts`).
- 공격 시나리오: 사전조건은 admin(센터장 등)이 worker를 겸하고 admin이 그 계정을 staff와 같은 대상자에 배정한 상태다(staff는 `assignedStaffIds`를 못 바꾸므로 스스로 만들 수 없다). staff는 공유 대상자 문서의 assignedStaffIds나 `directories/workers`에서 uid를 얻는다.
  rules users get·list(84-96)로 그 계정의 loginId를 읽고, `POST /api/admin/reset-password`로 평문 비밀번호를 받아 로그인한다. 이어 `mustChangePassword` 화면에서 자기 비밀번호로 바꾸면 admin 권한을 얻는다. staff+worker 동료 계정도 같은 방식으로 수평 탈취된다.
- 악의 없는 경로: 사회복지사 홈의 '연결된 지원인력' 카드(`src/features/dashboard/useDashboardOverview.ts:146-153`)에 admin+worker 센터장이 나타나고, `EditWorkerProfileModal`의 재설정이 바로 실행돼 실수 한 번으로 admin이 잠긴다.
- 영향: 전체 대상자·급여·계정 관리·데이터 초기화 권한 탈취. 감사 로그(`admin.password.reset`)는 남지만 admin은 계정을 잃는다. reset-password 테스트는 0건이다(A3-005). 검증자 2명 모두 확정했다.

**A3-002 (Important) — 무인증 가입의 쓰기·읽기 증폭**
- 근거: 성공 1회 = IP 레이트리밋 트랜잭션 쓰기 1 + 전역 1 + users·auditLogs batch 2 = 쓰기 4, Auth disabled 계정 1(`signup.ts:35-40, 66-74`). 한도를 넘긴 요청도 `consumeScopedRateLimit` 트랜잭션이 문서 1건을 읽은 뒤 던진다(`rateLimit.ts:35-38`).
  인증이 필요한 라우트는 `verifyIdToken` 실패 때 Firestore를 읽지 않으므로, 이 경로가 무인증 읽기 소모의 고유 통로다.
- 공격 시나리오: IP 하나가 5회/분으로 가입을 반복하면 하루 7,200회 ≈ 28,800 쓰기로 Spark 20,000을 넘는다. IP 6개로 전역 30회/분을 채우면 정상 가입을 막는다. IP 키는 `x-forwarded-for` 첫 값이고 IPv6를 /64로 묶지 않는다. 레이트리밋 문서는 TTL 없이 IP마다 쌓인다.
- 영향: 쓰기 한도 소진 시 전 사용자의 저장이 태평양 자정까지 막히고 승인 화면에 스팸 신청이 쌓인다. Vercel의 XFF 덮어쓰기·WAF는 확인하지 못했다.

**A3-003 (Important) — 현황 이월의 코치·지원인력 403과 죽은 분기**
- 근거: `monthly-usage.ts:38`은 admin도 staff도 아닌 사용자를 모두 막는다. coach+admin은 50행에서 반환되고, coach+staff는 54행 조건에서 빠지고, coach 단독·coach+worker는 38행에서 막힌다. 그래서 54-59행은 실행될 수 없다. 주석 32행 "(admin·coach는 전체…)"는 `canReadAllClients`=admin(`roles.ts`)과 맞지 않고 `fetchMonthlyUsage`는 clientIds를 보내지 않는다.
- 재현 경로: `CalendarCommandBar.tsx:268-278`(데스크톱)·298(모바일 더보기)의 '현황'은 역할로 막히지 않는다. `UnifiedCalendar.tsx:121-125` → `useCalendarData.ts:179-219`는 역할 확인 없이 fetch한다. `SummaryPanel`이 worker 단독 사용자를 `WorkerSummaryPanel`로 보내도 fetch는 그대로 나간다(검증자 확인).
- 영향: 지원인력·순수 주거코치가 현황을 열 때마다 403과 "지난 근무를 불러오지 못해 이월을 계산할 수 없습니다" 토스트가 뜬다. 실행되지 않는 권한 분기가 남아 리뷰어를 오도한다.

**A3-004 (Important) — 현황 이월 캐시의 전 기간 동시 재조회**
- 근거: `computeMonthlyUsage`가 `months.map(async …)`을 `Promise.all`로 돌리고, 달 캐시가 무효면 월 전체 `fetchSchedules`를 부른다(145-147). `changedClientsOf`(177-187)는 `holidays-{year-1}`·`holidays-{year}` 버전이 다르면 null(전체 재계산)이고, 이 공휴일 소스는 창의 모든 달이 공유한다(59-69, 주석 56-57이 인정).
  `holidays.ts:168·204`가 저장·삭제마다 이 버전을 올린다. 다른 트리거는 스키마 상수 변경·데이터 초기화·맵 없이 오른 version·admin `?refresh=1`이다.
- 재현 조건: UI는 through=당월로 부르므로 10월이면 전년 12월~9월 10개월이다. 현황 패널은 사회복지사 데스크톱에서 기본으로 열려 있어(`docs/firestore-read-reduction-plan-2026-10-15.md:133`) 공휴일 수정 뒤 첫 진입에서 바로 일어난다. singleFlight는 인스턴스 안에서만 묶는다.
- 영향(규모 추정): 월 ≈6,000건 × 10~13개월이면 한 요청이 6~8만 읽기로 일일 50,000을 한 번에 넘을 수 있다. 라우트에 maxDuration이 없어 시간 제한으로 끊기면 읽기는 소비된 채 일부 달만 캐시된다. 실제 규모는 데이터가 있는 달 수에 달려 있다.

**A3-005 (Important) — 인증·계정 경계 테스트 0건**
- 근거: admin·account·setup·signup·directories/rebuild·read-usage를 import하는 테스트가 0건이다. `src/server`의 테스트는 ai·worker-summary·cache·http·directory·monitoring뿐이고 `requireActiveUser`는 `worker-summary.test.ts:16`에서 mock으로만 나온다. 역할 smoke(`smoke:remote:roles`)는 실계정이 필요해 CI에서 돌지 않는다.
- 영향: A3-001 가드, A3-017 경합, 보상 래퍼, 부트스트랩 잠금(setup-in-progress·stale 10분), 가입 이중 한도, mustChangePassword, 점검 모드 TTL이 모두 무검증이다. 권한 경계의 회귀가 배포 전에 잡히지 않는다.

**A3-006 (Important) — 조회 라우트 인가·필드 축소 테스트 0건**
- 근거: API 라우트를 import하는 테스트는 `tests/integration/schedules.route.test.ts` 하나뿐이다. by-clients·by-workers·mine·monthly-usage·payroll·self-pay를 경로·이름으로 참조하는 테스트는 rules·service·hook·roles 테스트뿐이다. `reportCache.route.test.ts`는 캐시 함수를 직접 불러 인가를 보지 않는다.
- 영향: staff 담당∪팀 필터·coach 활성 대상자 허용·worker 403·admin 무검증 통과·30명 상한·mine의 현재 담당 필터·by-workers 응답 필드가 회귀해도 CI가 통과한다. Admin SDK로 rules를 우회하는 경계라 회귀가 곧 개인정보 노출이다. A3-003 같은 역할 분기 결함도 이 공백에서 나왔다.

**A3-007 (Important) — 저장 트랜잭션 분기의 통합 테스트 공백**
- 근거: 통합 테스트 제목·키워드에서 annual-limit·daily-limit(시니어)·rate-limit/429·batch-writes·not-found·vacant 사례가 0건이다(annual은 주거코치 연차 마커 사례 하나만 일치). staff 담당 검사는 생성 경로 사례만 있고 수정(213-218)·DELETE(508-512) 경로는 없다. 연간 한도 코드(171-188, 279-297)는 통합 테스트로 덮이지 않는다.
- 정정(검증): "(clientId,service,date) 인덱스 누락 시 실패를 확인하는 테스트"는 만들 수 없다 — 인덱스는 있고 에뮬레이터는 복합 인덱스를 강제하지 않는다. 인덱스↔쿼리는 §4.3 같은 정적 대조로 지킨다.
- 영향: 과거 버그 4건이 나온 경로에서 서버 조립(읽기 범위·키·락 목록)이 바뀌어도 한도·권한 분기의 회귀를 못 잡는다. A3-022(쓰기 수 계산 불일치)도 테스트가 없어 남았다.

**A3-008 (Important) — 나머지 14개 라우트 테스트 0건**
- 근거: 테스트에서 `@/app/api/`·`@/server/routes/`를 import하는 파일은 `schedules.route.test.ts`뿐이고 `tests/integration`은 2개뿐이다. rules 테스트는 "직접 쓰기 거부"만 본다.
- 위험 분기: house-coach-shifts 트랜잭션(주 52h·겹침·하루 유형 충돌·락 삭제·겸직 교차), clients의 staff 허용 필드·deleteFields·담당, scenarios 소유자, worker-availability mergeFields 병합, todos·patterns 담당 스코프, holidays 색인 같은 batch, search 인가.
- 영향: 에뮬레이터는 커밋 쓰기 500건 한도를 강제하지 않아(재현) A3-026 같은 문제도 통합 테스트로는 잡히지 않는다 — 쓰기 수 계산 가드의 단위 테스트가 따로 필요하다.

### 기각·중복

기각은 0건이다. 아래는 싣지 않았거나 다른 항목에 합친 것이다.

| 원래 후보 | 묶음 · 원래 심각도 | 처리 | 이유 |
| --- | --- | --- | --- |
| 읽기 전용 API에 레이트리밋이 없다(rebuild 호출당 읽기 4·worker도 호출 가능) | ③ · Important | **중복 → A3-009** | 검증 판정 중복. "GET 라우트에 레이트리밋이 없다"는 A3-009가 이미 담는다. 같은 반박(rules가 허용하는 문서는 SDK로 직접 반복 조회 가능)이 적용된다. rebuild는 완전 상태면 읽기 4건으로 끝나고 쓰기가 없다 |
| worker-summary 익명 행에 shiftIds·금액이 실린다 | ① · Info | **중복 → A2-057** | A2-057과 같은 내용. CLAUDE.md 서술을 "이름·id·등급 없이(근무 id·금액은 포함)"로 바로잡자는 제안만 §8로 넘긴다 |
| by-clients id 무검증·admin 경로 정크 캐시 | ① · Minor | A3-009에 합침 | by-workers와 같은 입력 위생 문제 |
| apiErrorResponse 원문 노출 | ① ② ③ · Minor 각 1 | A3-013에 합침 | 세 묶음이 같은 공통 모듈을 지적 |
| JSON 본문 `null` → TypeError 500 | ② ③ · Minor | A3-014에 합침 | 같은 원인(`readJsonBody`) |
| 검색 1글자·초성 열거 | ② Important · ③ Minor | A3-011에 합침 | ②는 검증에서 Minor로 하향 |
| 파생 요약 재생성 경합 | ② ③ · Minor | A3-032에 합침 | 같은 함수 |
| house-coach-shifts 요청 안 순서 의존 | ② · Info | A3-023에 합침 | schedules와 같은 패턴 |

이미 기록돼 다시 싣지 않은 것: A0-004(rules 테스트 42/44), A1-016(시나리오 읽기 규칙의 staff 조건 — C-032), A1-017(52시간·월 배정 서버 가드 없음 — C-037), A2-023(문서 id `.`·초장문 → 500 — 이 범위의 모든 `doc(id)` 호출에 해당), A2-042(`coach-weekly-hour-limit-exceeded` → 500 — `house-coach-shifts.ts:199` 라우트 경로로도 확인).

검증에서 정정된 서술:
- A3-018: 읽기 담당의 "isOvernightEnd가 없어 22:00–06:00을 같은 날과 구분하지 못한다"는 예시는 성립하지 않는다. 저장 검증 `isConsistentTimeRange`(`scheduleMutation.ts:61`)가 야간이면 start > end, 아니면 start < end를 요구하므로 isOvernightEnd는 시각만으로 복원된다. bonusHours·변경 전 값 부재는 그대로다.
- A3-010: "요청당 ≤600 읽기"는 가짜 id로 달성되지 않는다 — patterns getAll 직후 `pattern-not-found`를 던져(`patterns.ts:117-118`) clients·users를 읽지 않는다. 최대는 id 없이 보낼 때 ≈400이다.
- A3-003: 읽기 담당이 "추정"으로 둔 지원인력 UI 영향은 검증자가 코드 경로로 확인했다. A3-002의 "한도 초과 요청도 읽기 1건 소모"는 검증자가 보탰다.

## 4. 읽기 담당이 만든 표

### 4.1 라우트 × 역할 인가표

역할은 보유 역할의 합집합으로 판정한다(예: coach+staff는 staff 열, coach+worker는 by-clients에서 coach 열). 무토큰 401, 비활성·역할 없음 403이다. 점검 중 `maintenance-mode`는 공용 매핑에서 503, `/api/schedules`에서는 500이다(A3-024).

| 라우트·메서드 | 게이트 | admin | staff | coach | worker | 한도·비고 |
| --- | --- | --- | --- | --- | --- | --- |
| POST `/api/schedules` | requireScheduleEditor | 전 대상자 | 담당 대상자만(수정 시 기존 대상자도 담당) | 403 | 403 | 30/분(주거코치 쓰기와 공유), 150건, 날짜폭 45일. 형제 갱신은 담당 밖 문서도 수정(A3-050) |
| DELETE `/api/schedules` | requireScheduleEditor | 전체 | 담당 대상자 근무만(쓰기 직전 검사) | 403 | 403 | id 형식 검증, 150건, 중복 id 미처리(A3-042) |
| GET `/api/schedules/by-clients` | requireActiveUser + 순수 지원인력 거부 | 임의 id 통과(형식·존재 검증 없음, A3-009) | 담당∪팀 + 활성만(거부 대신 필터) | 활성 대상자면 id만 알면 전부 | 403 | 30명, 원본 clients 문서로 인가 |
| GET `/api/schedules/by-workers` | requireScheduleEditor | 임의 workerId | 임의 workerId(타 팀 인력 포함) | 403 | 403 | 응답 8필드(id·date·workerId·start·end·isOvernightEnd·service·hours), 30명 |
| GET `/api/schedules/mine` | requireActiveUser | 본인 | 본인 | 본인 | 본인 | 본인 근무 ∩ 현재 담당 대상자 |
| GET `/api/schedules/worker-summary` | requireActiveUser + admin·staff | 전 대상자 이름 | 담당∪팀 이름, 그 외 "다른 팀 대상자 A" | 403 | 403 | 익명 행에도 shiftIds·amount(A2-057) |
| GET `/api/reports/payroll`·`self-pay` | requireAdmin | 허용(refresh=1) | 403 | 403 | 403 | 급여 대상 서비스만 / 자부담 + 같은 근무자 type A만 |
| GET `/api/reports/monthly-usage` | requireActiveUser + admin 또는 staff | 전체(refresh는 admin만) | 담당∪팀 | 403(코치 분기 도달 불가, A3-003) | 403 | through로 당월 제외 |
| POST `/api/clients` | requireScheduleEditor | 생성·모든 필드 | 담당 대상자의 서비스 설정 필드만 | ✗ | ✗ | data·deleteFields 키 모두 허용 집합 검사, 200건, 한도 없음 |
| DELETE `/api/clients` | requireScheduleEditor + admin | soft·hard | ✗ | ✗ | ✗ | hard는 근무·할일·패턴 0건일 때만 |
| GET `/api/clients/search` | requireActiveUser + coach·admin | ✓ | ✗ | ✓ | ✗ | `{id,name,team}` 20건, 1글자부터, 한도 없음(A3-011) |
| POST `/api/directories/rebuild` | requireActiveUser | ✓(force=1) | ✓ | ✓ | ✓ | 완전하면 읽기 4건(인증 포함), force는 admin만(아니면 무시), 한도 없음 |
| `/api/holidays` GET·PUT·POST·DELETE | requireAdmin | ✓ | ✗ | ✗ | ✗ | GET은 외부 API 프록시, PUT은 API key |
| PUT `/api/house-coach-config` | requireAdmin | ✓ | ✗ | ✗ | ✗ | 프리셋 ≤50·코치 파라미터 ≤200 |
| POST·DELETE `/api/house-coach-shifts` | requireAdmin | ✓ | ✗ | ✗ | ✗ | 레이트리밋, 주 52h·겹침·락 |
| POST `/api/monthly-rates` · PUT `/api/team-config` · `/api/unit-prices` · `/api/staff-attendance` | requireAdmin | ✓ | ✗ | ✗ | ✗ | 월 시급·팀 목록은 통째 set(A3-031), 단가 겹침 검사 없음(A3-029), 근태 중복 미검사(A3-030) |
| `/api/patterns` POST·DELETE · PATCH `[id]/active` | requireScheduleEditor | 활성 대상자 전체 | 담당 대상자만(기존 패턴의 대상자도) | ✗ | ✗ | 비활성 대상자의 패턴은 admin도 변경 불가(A3-028) |
| `/api/schedule-scenarios` POST·DELETE | requireScheduleEditor | 모든 시나리오 | 본인 시나리오만 수정·삭제, 생성 자유 | ✗ | ✗ | ownerless 레거시는 편집자 소유로 간주(A3-052) |
| `/api/todos` POST·DELETE · PATCH `[id]/done` | requireScheduleEditor | 전체(센터 공통 가능) | 담당 대상자 할일만 | ✗ | ✗ | POST는 활성 대상자만, done은 활성 무관 |
| `/api/worker-availability` GET·PUT·DELETE | requireScheduleEditor | ✓ | ✓(담당 무관, 모든 인력) | ✗ | ✗ | PUT·DELETE 레이트리밋, DELETE는 대상 미검사(A3-027) |
| `/api/setup` GET·POST | 무인증 + `x-setup-secret` | — | — | — | — | hasAnyUser 409, 부트스트랩 잠금(stale 10분), 한도 없음(A3-057) |
| POST `/api/signup` | 무인증 | — | — | — | — | IP 5/분 + 전역 30/분, disabled + pending worker 고정(A3-002) |
| POST `/api/account/password` | requireActiveUser(본인) | 본인 | 본인 | 본인 | 본인 | 5/분, 6~128자, 재확인 없음(A3-015) |
| `/api/admin/accounts` GET·POST | requireAdmin | ✓ | ✗ | ✗ | ✗ | POST 120/분·보상 래퍼, GET은 화면 없음(A3-048) |
| `/api/admin/data-reset` GET·POST | requireAdmin(점검 허용) | ✓ | ✗ | ✗ | ✗ | 확인 문구, 3/분, 잠금·재개, 동시 시작 경합(A3-017) |
| GET `/api/admin/read-usage` | requireAdmin(점검 허용) | ✓ | ✗ | ✗ | ✗ | 1분 인스턴스 캐시 |
| POST `/api/admin/reset-password` | requireScheduleEditor | ✓ | worker 역할 + 담당 공유 대상(**겸직 대상 우회, A3-001**) | ✗ | ✗ | 10/분, 임시 비밀번호 평문 응답 |
| PATCH `/api/admin/users/[uid]` | requireScheduleEditor | 이름·역할·팀 | worker 역할 대상의 소속·메모(담당 무관, A3-055) | ✗ | ✗ | 본인 admin 제거만 차단 |
| PATCH `/api/admin/users/[uid]/active` · POST `[uid]/approval` | requireAdmin | ✓ | ✗ | ✗ | ✗ | 본인·마지막 admin 가드 없음(A3-016), 승인은 pending만 |
| `/api/ai/parse-availability`·`parse-roster` | requireScheduleEditor | ✓ | ✓ | ✗ | ✗ | 10/분·5/분, 저장 안 함, parse-roster 본문 64KB |

### 4.2 컬렉션 × 역할 (firestore.rules)

모든 규칙은 `isActive()`를 거친다(users 본인 get만 예외). 클라이언트 create·update·delete는 전 컬렉션 금지(false)이고 서버 Admin SDK만 쓴다.

| 컬렉션 (rules 줄) | admin | staff | coach | worker |
| --- | --- | --- | --- | --- |
| users (81-98) | get·list 전체 | 본인 get · 활성 worker·coach 문서 전체(A3-012) | 같음 | 본인 get만 |
| directories/workers (108-111) | 읽기 | 읽기 | 읽기 | 불가 |
| directories/그 외(clients 등) | 불가(서버 전용) | 불가 | 불가 | 불가 |
| clients (112-124) | 전체 | 담당 ∪ 팀 | **불가** | 담당만 |
| schedules (125-133) | 전체 | 담당 ∪ 팀 대상자 | **불가** | 본인 workerId ∧ 담당 |
| scheduleVersions (139-144) | 전체 | 담당 ∪ 팀 | 불가 | 불가 |
| todos (145-154) | 전체 | clientId 없음 ∨ 담당 ∨ 팀 | **불가** | clientId 있음 ∧ 담당 |
| houseCoachShifts (155-158) | 읽기 | 읽기 | 읽기 | 불가 |
| patterns (159-163) | 전체 | 담당 ∪ 팀 | 불가 | 불가 |
| holidays · holidayIndex · unitPrices (164-174, 192-195) | 읽기 | 읽기 | 읽기 | 읽기 |
| settings/{id} — apiConfig·staffLeaveEntitlements (175-178) | 읽기 | 불가 | 불가 | 불가 |
| settings/houseCoachConfig (183-186) | 읽기 | 읽기 | 읽기 | 불가 |
| settings/teamConfig (188-191) | 읽기 | 읽기 | 읽기 | 읽기 |
| monthlyRates · staffAttendance (196-203) | 읽기 | 불가 | 불가 | 불가 |
| workerAvailability (212-215) | 읽기 | 읽기 | 불가 | 불가 |
| scheduleScenarios (218-225) | 전체 | 본인 ownerId만 | 불가 | 불가 |
| auditLogs (232-235) | 읽기 | 불가 | 불가 | 불가 |
| scheduleMutationLocks · RateLimits · reportCaches · reportSources (226-242) | 불가 | 불가 | 불가 | 불가 |
| systemOperations 등 규칙 없는 컬렉션 | 기본 거부 | 기본 거부 | 기본 거부 | 기본 거부 |

### 4.3 인덱스 ↔ 쿼리 대조 (firestore.indexes.json 21개)

"누락 시"는 서버 쿼리만 확인했다. 에뮬레이터는 복합 인덱스를 강제하지 않아 CI가 이 대조를 대신하지 못한다.

| # | 인덱스 | 대표 쿼리 | 누락 시(서버) | 판정 |
| ---: | --- | --- | --- | --- |
| 1 | schedules (date, startTime) | `schedule.service.ts:200` 날짜 범위 + orderBy | — | 사용 |
| 2 | schedules (clientId, date, startTime) | `client-month-schedules.service.ts:61` | — | 사용 |
| 3 | schedules (clientId, date) | `scheduleTransaction.ts:62` · `reportSourceQueries.ts:60` · `reportCache.ts:353` · `schedule-queries.service.ts:75, 293` | 저장 실패 · by-clients 미스 실패 | 사용 |
| 4 | schedules (workerId, clientId, date, startTime) | `schedule.service.ts:61` | — | 사용 |
| 5 | schedules (workerId, clientId, date) | `schedule-queries.service.ts:277` | — | 사용 |
| 6 | schedules (workerId, date, startTime) | 해당 쿼리 없음 | — | **미사용 추정**(A3-039) |
| 7 | schedules (workerId, date) | `scheduleTransaction.ts:62` · `schedules.ts:465` · `reportCache.ts:295` · `house-coach-shifts.ts:105` | 저장·삭제 실패 · 월 근무 캐시 미스 실패 | 사용 |
| 8 | schedules (clientId, service, date) | `schedules.ts:179` · `schedule-queries.service.ts:224` | **폴백 없음 → 돌봄코치 저장 실패(원문 500)** | 사용 |
| 9 | schedules (service, date) | `reportSourceQueries.ts:39` · measure 스크립트 | 폴백(전체 범위 후 필터) | 사용 |
| 10 | clients (assignedStaffIds CONTAINS, isActive) | `settings.service.ts:69` | — | 사용 |
| 11 | clients (team, isActive) | `settings.service.ts:87` | — | 사용 |
| 12 | todos (clientId, date) | `todo.service.ts:95, 109` | — | 사용 |
| 13 | users (role, isActive) | `where('role', …)` 0건 | — | **레거시·미사용**(A3-039, A1-019) |
| 14 | users (roles CONTAINS, isActive) | `settings.service.ts:204, 259, 277` · measure 스크립트 | — | 사용 |
| 15 | patterns (clientId, isActive) | `pattern.service.ts:36` | — | 사용 |
| 16 | houseCoachShifts (date, startTime) | `house-coach.service.ts:53-56` | — | 사용 |
| 17 | houseCoachShifts (coachId, date) | `scheduleTransaction.ts:91` · `house-coach-shifts.ts:77, 91` | 저장 실패 | 사용 |
| 18 | unitPrices (year, service, minMinutes) | `unit-price.service.ts:18, 31` | — | 사용 |
| 19 | staffAttendance (staffId, date) | `staff-attendance.service.ts:36` | — | 사용 |
| 20 | scheduleScenarios (year, month, updatedAt desc) | `scenario.service.ts`(admin) | — | 사용 |
| 21 | scheduleScenarios (ownerId, year, month, updatedAt desc) | `scenario.service.ts`(staff) | — | 사용 |

누락 인덱스는 발견하지 못했다. 단일 필드·documentId 범위·array-contains 단독 쿼리는 자동 인덱스다(clients 완전 삭제의 `clientId ==` limit(1) 3종, `unitPrices year ==`, holidays 문서 id 범위 등).

### 4.4 저장 트랜잭션 단계 (POST — 읽기가 모두 쓰기 앞)

| 단계 | 연산 | 위치 |
| --- | --- | --- |
| R1 | getAll(수정 대상 schedules) | `schedules.ts:102-109` |
| R2 | getAll(clients) → getAll(users) | `readReferencedDocs` 66-83 |
| R3 | getAll(scheduleMutationLocks: date-D[, date-D+1], annual-Y-clientId) | `acquireMutationLocks` |
| R4 | query(schedules workerId in [10] ∧ 날짜 ±2) → query(clientId in [10] ∧ 범위) | `readScopedSchedules` |
| R5 | query(houseCoachShifts coachId in ∧ 범위), dayType=work만 | `readCoachShiftSlots` |
| R6 | getAll(holidayIndex/{YYYY}) [+ holidays/{date} 폴백] | `readHolidaySet` |
| R7 | query(schedules clientId ==, service == 돌봄코치, 날짜 범위) — 연·대상자 키마다 | `schedules.ts:175-186` |
| C | 검증·겹침·정원·일일/연간 한도·calcWork·가산 재배분(순수) | 202-355 |
| W1 | set(schedules) + set(auditLogs) 항목마다 | 378-386 |
| W2 | update(형제 bonusHours) + set(auditLogs) | `applySiblingBonusUpdates` |
| W3 | delete(락) | `releaseMutationLocks` |
| W4 | reportSources `schedules-{월}` · `schedulesWorker-*` · `schedulesClient-*` · `scheduleVersions/{clientId}` (merge + increment) | 395-398 |

DELETE: getAll(schedules) → getAll(clients) → 락 getAll → (type A면) 근무자 축 쿼리·공휴일 읽기 → 삭제·감사·형제 갱신·락 삭제·게이트 쓰기.

### 4.5 캐시 게이트·신호 소스 키

| 소스 문서 | 올리는 곳(같은 transaction·batch) | 읽는 곳(게이팅 대상) |
| --- | --- | --- |
| `reportSources/schedules-{YYYY-MM}`: version + `clients.{id}` + trackedVersion | schedules POST·DELETE(항목·수정 전·형제의 시작일 월), migrationRunner | payroll·selfPay(version), monthlyUsage(대상자 맵·untracked) |
| `reportSources/schedulesWorker-{wid}-{YYYY-MM}` | 같은 곳(근무자별) | workerMonth 캐시 → mine·by-workers·worker-summary |
| `reportSources/schedulesClient-{cid}-{YYYY-MM}` | 같은 곳(대상자별) | clientMonth 캐시 → by-clients |
| `scheduleVersions/{clientId}`: version · trackedVersion · `months.{YYYY-MM}` | 같은 곳 | 브라우저 onSnapshot(admin·staff만 읽기) |
| `reportSources/houseCoachShifts-{YYYY-MM}` | house-coach-shifts(transaction) | payroll |
| `reportSources/holidays-{YYYY}` | holidays POST(batch)·DELETE(transaction) | payroll·selfPay·monthlyUsage(창 전 달 공통 — A3-004) |
| `reportSources/clientNames-all` | clients 이름 변경(transaction) | selfPay |

읽기 게이트 범위: workerMonth·clientMonth·selfPay는 전월·당월·익월 3개, payroll은 당월 schedules + 당월 houseCoachShifts + 연 holidays, monthlyUsage(월 M)는 M·M−1 schedules + 공휴일 두 해.

### 4.6 라우트 공통 속성 (묶음 ②)

| 라우트 | 감사 로그 같은 tx·batch | 파생·캐시 갱신 | 레이트리밋 | 쓰기/건 · 배치 상한 | 최대 읽기/요청(개략) |
| --- | --- | --- | --- | --- | --- |
| clients POST | ✓ | directories/clients ✓, 이름 변경 시 clientNames ✓ | ✗ | 3(+1) · 200 | ≤200 |
| clients DELETE | ✓ | directories/clients ✓ | ✗ | 2~3 · 200 | hard: 200 + 쿼리 600 |
| holidays POST·DELETE | ✓ | holidayIndex ✓ + reportSources ✓ | ✗ | 2 + 연도 문서 + bump · 200 | DELETE ≤200 |
| house-coach-shifts POST | ✓ | reportSources ✓ | ✓ | 2 + 락 삭제 + bump · 200 | 락 ≤400 + 범위 질의 2회 + 겸직 schedules |
| patterns POST | ✓ | 없음(소비 캐시 없음) | ✗ | 2 · 200 | ≈400(검증 정정) |
| todos · staff-attendance POST | ✓ | 없음 | ✗ | 2 · 200 | ≤400 |
| unit-prices · monthly-rates · team-config · house-coach-config | ✓ | 없음(worker-summary는 단가를 매번 읽음) | ✗ | 2 · 200 또는 1건 | ≤200 |
| schedule-scenarios | ✓(batch) | 없음 | ✗ | 2 · 1건 | 1 |
| worker-availability | ✓ | 없음 | ✓ | 2 · 1건 | 1~2 |
| directories/rebuild | ✗(A3-053) | 문서 3건 재생성 | ✗ | 최대 3 | 완전하면 3, 아니면 users·clients·holidays 전체 |

## 5. 테스트 공백

**인증·계정 경계 (A3-005)**
- reset-password 역할×담당×겸직 대상(admin+worker·staff+worker·coach+worker), setup 재호출 409·stale 잠금, signup 6번째 429·`email-exists` → `login-id-taken`, data-reset 동시 시작·재개·실패, 계정 보상 실패 경로.
- `requireActiveUser`·`requireAdmin`·`requireScheduleEditor`: 비활성·roles 없음·점검 모드·10초 TTL·invalidate.

**조회 라우트 (A3-006)**
- by-clients 역할×대상자·31명 거부·비활성 대상자 필터·슬래시 id 400·없는 id의 캐시 쓰기 금지. by-workers 응답 키가 허용 목록과 정확히 같은지(clientId·clientName·note·workerName 부재). mine의 담당 해제 대상자 숨김. monthly-usage 역할별 응답·refresh 권한. payroll·self-pay admin 외 403.

**저장 트랜잭션 (A3-007)**
- 돌봄코치 연간 한도(전년 12/31 쿼리·mutatingIds 제외·같은 배치 누적·연말 야간 익년 귀속), 시니어 하드 거부와 그 외 일 한도 hasWarning 저장, 429, 409 쓰기 상한(날짜/월 계산 — A3-022), 공백 근무(근무자 검증 생략·가산 유지·게이트 키).
- staff의 담당 밖 대상자 근무 수정·삭제, `schedule-not-found`·중복 id, 대상자 변경(c1→c2) 시 수정 전 대상자의 신호·clientMonth 게이트 단언.
- 동시 저장 락 직렬화·ABORTED 재시도, 배치 안 교환(A3-023), 형제 갱신 감사의 bonusHours 전후(A3-018), `maintenance-mode`·`request-too-large`의 503·413(A3-024).

**나머지 라우트 (A3-008)**
- house-coach-shifts: 주 52h 경계(월~일·수정 때 자기 제외·주 경계를 넘는 배치), 같은 코치 겹침, 하루 유형 충돌, 겸직 schedules 교차 겹침, `/api/schedules`와의 날짜 락 직렬화, 52h 초과 HTTP 상태.
- clients: staff의 admin 전용 필드·생성 거부, 미담당 403, deleteFields 반영·data와 겹침 거부, clientNames 신호·디렉터리 같은 트랜잭션, 완전 삭제의 `client-has-records`.
- clients/search: coach·admin만, 질의 길이·초성·20건 절단, 디렉터리 미완성 시 자가 치유.
- schedule-scenarios: 타인 수정·삭제 403, admin 예외, ownerless 레거시, baseline·scopeClientIds 고정, 413.
- worker-availability: 교차 PUT 보존, 통째 교체, DELETE의 빈 값(미설정 ≠ 불가), 점·백틱 id, 없는 인력 id.
- todos·patterns: 담당 밖 403, 센터 공통 할일은 admin만, 비활성 대상자의 패턴 삭제·전환. holidays: 같은 batch·complete 미표시·GET 오류 경로. 단가·근태 입력 경계. rebuild: 비관리자 force 무시·완전 시 3건·경합.

**캐시·인프라**
- `getOrComputeClientMonthSchedules`·payroll·selfPay의 히트/미스 단위 테스트, singleFlight 테스트.
- jsonBody의 잘못된 JSON·null·배열·chunked 본문, apiErrorResponse가 내부 메시지를 일반화하는지(현재는 노출), 디렉터리 선택 필드 목록의 전수성(필드 추가 시 FieldValue.delete 누락을 못 잡음), rebuild와 증분 갱신의 경합, firestoreUsage의 400 본문.

**rules (A3-021)**
- isActive=false 사용자 거부, users 직접 create·update·delete 거부, 레거시 role 폴백 단언. scheduleVersions·patterns의 worker·coach 거부는 제목상 일부만 확인됐다.

**에뮬레이터가 대신하지 못하는 것**
- 커밋 쓰기 500건 한도(에뮬레이터에서 600쓰기 트랜잭션이 성공 — A3-026)와 복합 인덱스 강제. 쓰기 수 계산 가드의 단위 테스트와 인덱스↔쿼리 정적 대조(§4.3)가 필요하다.

## 6. A1 주장 대조 결과

`A1-주장목록.md`의 A3 절 26건과, 읽기 담당이 함께 확인한 CLAUDE.md 서술 9건을 대조했다.

| 구분 | 일치 | 부분 일치 | 불일치 | 확인 불가 | 합계 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A1 표 (C-019~C-044) | 21 | 5 | 0 | 0 | 26 |
| CLAUDE.md 추가 서술 | 6 | 2 | 1 | 0 | 9 |
| **합계** | **27** | **7** | **1** | **0** | **35** |

부분 일치·불일치 목록:
- C-020 부분 일치 → A3-041 — 공휴일 색인 complete 판정은 저장·보고서 경로에서 맞지만 worker-summary만 색인 없이 holidays 범위 쿼리를 쓴다.
- C-021 부분 일치 → A3-022 — 임계가 500이 아니라 `MAX_SCHEDULE_TRANSACTION_WRITES = 480`이고, POST는 월 게이트를 날짜 수로 세며 형제의 달은 빠뜨린다.
- C-032 부분 일치(A1-016) — 서버 소유자·admin 분기는 맞고, rules에 staff 조건이 더 있다(이미 A1-016).
- C-038 부분 일치 → A3-025 — 주 52h 강제·자기 제외·겸직 겹침은 맞지만 주 합계에 겸직 schedules 시간이 없다.
- C-040 부분 일치 — 모든 쓰기 경계가 공통 검사를 거치지만 야간 조건이 문서의 "start ≥ end"가 아니라 start > end다(문서 표현 차이라 발견으로 올리지 않음).
- CLAUDE.md "worker-summary는 이름·id·등급 없이" 부분 일치 — 익명 행에 근무 id·금액이 포함된다(A2-057).
- CLAUDE.md "users list는 활성 worker/coach 디렉터리 조회로 축소" 부분 일치 → A3-012 — 행 범위는 맞지만 필드는 줄지 않는다.
- CLAUDE.md "rules 테스트 42 tests" 불일치 — 실제 44개. 이미 A0-004로 기록돼 다시 싣지 않는다.

CLAUDE.md 추가 서술 중 일치: by-workers의 대상자 식별자 제거·30명, by-clients 30명·대상자별 게이팅, 2인 동시 지원의 서버 순서 검사, `directories/{id}`의 `id == "workers"` 고정, auditLogs 클라이언트 쓰기 금지(parse-roster만 빌더 우회 — A3-020), 어댑터 6줄 이내(36개 모두 1~3줄).

## 7. 예비 점수 (A3 범위, 100점)

최종 점수는 A8에서 전 단계를 합쳐 정한다. 아래는 이 단계 발견만 본 예비값이다.

| 축 | 예비 점수 | 이유 |
| --- | ---: | --- |
| 보안 | 60 | rules의 기본 거부·코치 완전 차단·클라이언트 쓰기 전면 금지, 감사 로그 동일 배치, AI 경계, setup 잠금이 잘 돼 있다. 그러나 staff → admin 계정 탈취 경로가 있고(A3-001 Critical) 무인증 가입이 한도를 소진시킬 수 있다(A3-002). 사용자 문서 전체 공개(A3-012)·오류 원문 노출(A3-013)·토큰 폐기 없음(A3-015)·검색 열거(A3-011)가 겹친다 |
| 데이터 관리 | 74 | 읽기 → 쓰기 순서, 게이트·신호·감사를 원본과 같은 트랜잭션에 두는 설계, FieldValue.delete로 깊은 병합 잔존을 막은 파생 요약, 락 해제가 일관된다. 감사 로그에 변경 값이 없고(A3-018·019), 통째 교체 lost update(A3-031)·재생성 경합(A3-032)·배치 상한 vs 500쓰기(A3-026)·파생 문서 잔존(A3-044)·reportCaches 정리 부재(A3-051)가 있으며, 한 요청이 일일 읽기 한도를 넘을 수 있는 재계산 경로(A3-004)가 있다 |
| 기능·정확성 | 76 | A1 주장 26건이 불일치 0(부분 5)으로 저장 경로의 핵심 불변식이 문서와 맞는다. 코치·지원인력의 현황 403(A3-003), 쓰기 수 계산 불일치(A3-022), 순서 의존(A3-023), 상태 매핑 500(A3-024), 비활성 대상자 패턴·단가 겹침·중복 근태(A3-028~030)가 감점이다 |
| 테스트 | 55 | 저장 통합 테스트(형제·자정 분할·2인 지원·게이트·신호)와 rules 44개, AI 테스트는 촘촘하다. 그러나 서버 라우트 대부분이 무테스트이고(Important 4건: A3-005~008) rules 공백(A3-021)이 있으며, 에뮬레이터가 쓰기 500건·복합 인덱스를 강제하지 않는데 이를 보완하는 단위 가드가 없다. Critical이 테스트 공백에서 나왔다 |

## 8. 다음 단계로 넘기는 것

- **B5 보안 — 깊게 볼 것**
  - A3-001: 수정과 함께 `hasRole(target, …)`로 대상을 판정하는 곳을 전수 점검한다(겸직 합집합 함정 — A3-055 포함). 임시 비밀번호를 응답으로 주는 방식 자체도 검토한다.
  - A3-002·A3-057: 무인증 경계(가입·setup)의 한도·CAPTCHA·IP 헤더. Vercel XFF·WAF 실제 설정 확인.
  - A3-009·A3-010·A3-011: 라우트 레이트리밋만으로는 내부자의 읽기 한도 소진을 막지 못한다(rules가 허용하는 SDK 직접 조회). 전역 대책(일일 읽기 가드·App Check)을 정책으로 정한다.
  - A3-012(users 문서 전체 공개·memo의 coach 노출), A3-013(오류 원문), A3-015(토큰 폐기·mustChangePassword), A3-050(형제 갱신의 담당 밖 수정 문서화), A0-001·A0-002 의존성.
  - A2-057·A2-059 갱신: 익명 행 서술 정정 제안, 계정 라우트의 normalizeRoles 경로 확인(A3-058).
- **B4 최적화**: A3-004(공휴일 게이트 분리·재계산 상한), A3-036(트랜잭션 안 읽기 병렬화·락 입도), A3-037(singleFlight), A3-038(이중 조회), A3-039(미사용 인덱스), A3-051(reportCaches 정리). `measure:read-budget`가 A3-004 같은 단일 요청 폭증을 모델에 넣는지 확인한다.
- **A4 services**: A3-049(`saveSchedulesBatch` 부분 실패 캐시 무효화, `deleteSchedulesBatch`도 같은지), A3-003의 클라이언트 쪽(`fetchMonthlyUsage`가 clientIds를 보내지 않음), A3-023 호출부(시나리오 반영·끌기 이동·실행 취소가 배치 수정을 어떻게 만드는지).
- **A5 calendar**: A3-003 UI(`CalendarCommandBar` 현황 버튼·`useCalendarData`의 역할 무관 fetch), A3-023의 2인 지원 "짝을 먼저" 순서.
- **A6 화면**: A3-016(본인·마지막 admin 비활성화 UI 가드), A3-030(`StaffAttendancePanel`의 비활성 직원 선택), A3-048(계정 정합성 점검 화면), A3-020(변경 이력의 undefined 표시). 확인 못 한 후보: team-config에서 팀을 지울 때 `clients.team`·`users.teams` 사용 여부를 검사하지 않아 고아 문자열이 남을 수 있다(영향 미확인).
- **A7 scripts·tests·CI**: 테스트 공백 A3-005~008·A3-021, 구조 테스트 정규식(A3-047)과 `server/**`의 firebase-admin 직접 import 규칙(A3-041), 에뮬레이터가 못 잡는 쓰기 500건·복합 인덱스의 정적 점검, 마이그레이션 스크립트가 `queueScheduleMonthGateBumps` 경로를 쓰는지(C-024)와 A2에서 넘긴 `.js` 미러 대조.
- **문서**: CLAUDE.md의 worker-summary 서술(A2-057), users list 서술(A3-012), "검색으로만 열람 = 열거를 막고" 표현(A3-011), 형제 갱신 인가(A3-050), users/[uid] 메모 "사회복지사 열람"(A3-055).
