# A4 services·lib·types·constants·utils

> **기록(2026-11-03) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`와 `docs/설계-체계/`가, 발견 id의 처리는 `docs/종합분석-2026-10-28/발견사항-목록.md`가 정본이다.

> 측정: 2026-10-29 · 기준 커밋 `79ae384`(앱 코드는 master `35a8ee4`와 같음)
> 구성: 읽기 1묶음(에이전트 1명, Sonnet — 절감 모드) + 검증 2명(A3·A4 공용: 일반 검증 1 · Critical 전용 1) + 정리 1명
> 읽은 방식: 범위 소스 48개(4,300줄)를 모두 **정독**했다. 테스트 15개는 **제목만** 봤다(client-month-schedules·holiday 테스트는 일부 본문 열람).
> 재현은 코드와 Firebase Auth SDK 소스(`node_modules`) 읽기로 대신했다. 앱·vitest·에뮬레이터는 돌리지 않았고(읽기 전용 단계) 저장소 파일은 고치지 않았다.
> 검증: Critical 후보가 0건이라 Critical 전용 검증은 대상이 없었다. Important 후보 5건은 확정 2 · 하향 3(전부 Minor) · 기각 0으로 판정됐다.
> Minor·Info는 읽기 담당의 판정이고 검증을 거치지 않았다. A3와 함께 돌려 읽기 담당은 A3 결과를 보지 못했다. 정리 단계에서 앞 단계 발견과 같은 3건을 그쪽 ID로 합쳤다(§3 기각·중복).

## 1. 범위와 읽은 방식

| 디렉터리 | 소스 파일 | 줄 | 테스트 파일(제목만) | 비고 |
| --- | ---: | ---: | ---: | --- |
| `src/services` | 25 | 3,101 | 8 | 테스트가 있는 서비스는 7개(settings는 테스트 파일 2개) |
| `src/lib` | 2 | 212 | 0 | `auth-context.tsx`·`firebase.ts` |
| `src/types` | 9 | 507 | 0 | 타입 전용(tsc가 검증) |
| `src/constants` | 6 | 246 | 2 | glossary·serviceColorStyles |
| `src/utils` | 6 | 234 | 5 | |
| **합계** | **48** | **4,300** | **15** | 계획 §4 집계(약 50 / 4,300)와 같다 |

<details>
<summary>읽은 소스 파일 목록 (48)</summary>

- **services (25)**: api-client · client-month-cache · client-month-schedules · schedule-queries · schedule · settings · holiday · todo · pattern · staff-attendance · house-coach · directory · worker-availability · ai-parse · ai-roster · unit-price · monthly-rate · scenario · team-config · report · audit-log · monthly-usage · signup · client-search · firestore-usage
- **lib (2)**: auth-context · firebase
- **types (9)**: index · common · client · payroll · user · scenario · availability · coach · schedule
- **constants (6)**: index · collections · labels · services · colors · glossary
- **utils (6)**: subscriptionError · reportError · navigation · fontScale · operationError · scheduleHistoryCache

</details>

- **읽지 못한 소스 파일: 없음.** 범위의 48개를 모두 끝까지 읽었다.
- **테스트는 제목만 봤다.** 본문은 `client-month-schedules.service.test.ts:1-160`과 `holiday.service.test.ts:30-86`만 열었다.
- **범위 밖 읽기**(호출 계약·권한 확인용)
  - 전체: `domain/schedule/clientMonthSignal.ts` · `domain/shared/inQueryChunk.ts` · `server/routes/schedules/by-clients.ts` · `server/http/apiErrorResponse.ts` · `firestore.indexes.json`.
  - 일부: `domain/access/permissions.ts:100-260` · `roles.ts:50-80` · `firestore.rules:139-215` · `useCalendarData.ts:55-215` · `useDashboardOverview.ts:30-110` ·
    `LoginPage.tsx:1-90` · `PayrollPanel.tsx:30-100` · `HolidayPanel.tsx:20-70` · `useMonthDelete.tsx:20-135` · `CoachAutoRosterPanel.tsx:60-100` ·
    `server/routes/clients.ts:60-160` · `holidays.ts:1-60` · `domain/client/clientMutation.ts:1-60` · `architecture-boundaries.test.ts:1-60, 240-275`.
  - grep: `AppShell.tsx` · `apiErrorStatus.ts` · `holidayIndex.ts` · `rebuildDerivedDocs.ts` · `docs/module-index.md` · `docs/changelog.md`.
  - Firebase Auth SDK `node_modules/firebase/node_modules/@firebase/auth/dist/esm/index-907e9a1a.js:2690-2710, 3076-3085`(같은 uid 재로그인 때 리스너 재발화 여부).
- **읽지 않은 것**: 범위 밖 호출처의 나머지(`useCoachClientLookup`·`useCalendarPreferences`·`StaffAttendancePanel`·`HouseCoachRosterPanel` 등은 호출 여부만 grep),
  `src/utils`·`src/constants` 테스트 본문. 브라우저·IndexedDB·에뮬레이터 실행과 vitest·tsc·lint 실행은 하지 않았다.
- **이미 기록된 것은 다시 올리지 않았다**: A0-001·002·008, A1-001·015·016·017, A2 발견은 관련 항목으로만 연결했다.
  대시보드의 admin "오늘 하루" 무스코프 구독과 admin 전용 users·clients 전체 구독은 문서화된 의도로 보고 결함으로 올리지 않았다.

## 2. 영역별 평가

점수는 읽기 담당이 매긴 10점 만점이다. 검증에서 하향된 내용(A4-003·A4-004·A4-005, Important → Minor)은 점수에 반영돼 있지 않다.

| 영역 | 설계 | 정확성 | 보안 | 테스트 | 점수/10 |
| --- | --- | --- | --- | --- | ---: |
| services · 구독·캐시 (`client-month-*`·`schedule*`·settings 구독) | 신호 + 도장 + 브라우저 캐시 + 30명 청크 + 폴백 범위 제한이 일관되고 읽기 예산 규칙이 코드·테스트로 고정돼 있다. 청크 구독 5곳의 부분 emit(A4-009), 범위 구독의 신호 중복(A4-016), 취소·청크 실패 때 응답 폐기(A4-017)가 약점 | 도장 판정·직전 도장 기록·pending 재조정·권한 밖 삭제가 올바르다. 낡은 화면 경로는 nosignal 도장 재사용(A4-007, 겸직·rules 미배포 한정)과 fromCache 첫 스냅샷(A4-026)뿐. 모든 쿼리에 인덱스가 있다(§4.2) | 담당 밖 대상자는 서버가 걸러 내고 rules 거부 때 안전하게 실패한다. IndexedDB의 만료 항목 미삭제·평문 보관이 공유 PC 노출 면이다(A4-006, A1-001) | client-month-schedules·queries·settings 스코프 테스트는 좋다. client-month-cache(A4-005)·`saveSchedulesBatch`·스코프 분기 다수가 무테스트 | 7.5 |
| services · 변경 API 래퍼 (todo·pattern·holiday·house-coach·settings·attendance·unit-price 등) | 얇은 래퍼라 읽기 쉽지만 인증 fetch·오류 해석·청크 상한이 파일마다 복제돼 이미 갈라졌다(json 보호 16곳 vs 비보호 20곳, 청크 있음/없음 — A4-011·A4-012) | 공휴일 월 실패 삼킴(A4-002), 배치 저장 200건 미청크(A4-004), 주거코치 설정 오류 삼킴 → 급여 기본값 계산(A4-003) | 토큰은 헤더로만 보내고 API 키를 쿼리에 싣지 않는다(테스트 고정). 서버 오류 원문이 화면까지 간다(A3-013) | 공휴일 성공 1건과 AI 서비스 외에는 거의 없다(A4-018) | 5.5 |
| lib (`auth-context`·`firebase`) | `firebase.ts`는 에뮬레이터·영속 캐시·SSR 분기가 명료하다. auth-context는 lib → services 역의존(A4-024)이 있고, 로그인 뒤 사용자 로드를 리스너 재발화에 기댄다 | 사용자 문서 로드 실패·부재 때 같은 uid 재로그인으로 복구되지 않는 막다른 길(A4-001), 아이디 trim 누락(A4-010) | isActive 확인·로그아웃 캐시 정책은 있다. 비활성화 처리 때 캐시를 비우지 않고(A4-006) 세션 중 역할 변경이 반영되지 않는다(A4-025) | auth-context·firebase 테스트 없음 | 6 |
| types | 도메인별 분할과 배럴, "미설정 ≠ 불가"·"식별자 의도적 부재" 같은 불변식이 타입 주석에 담겨 있다. Client·Schedule 필드는 서버 `clientMutation` 허용 목록·`scheduleMutation` 계약과 어긋남이 발견되지 않았다 | `Client.updatedAt` 등 서버가 쓰는 일부 필드가 타입에 없고 미사용 타입(`WorkerAvailabilityWriteInput`, A4-020)이 남았다. 영향은 미미 | `WorkerAxisShift`·`WorkerMonthSummary`가 대상자 식별자를 의도적으로 뺀 설계는 적절하다 | 타입 전용(tsc가 검증) | 8 |
| constants | 배럴과 서비스 단일 표(능력표는 domain) 구조가 좋다. 색·약어·설명이 서비스별 병렬 표라 테스트로 동기화하고, 요청 상한 상수의 위치가 흩어졌다(A4-023) | glossary·색 스타일은 테스트로 서비스 전체 커버를 강제한다. `SERVICE_ABBR`만 검증이 없다 | 해당 없음 | glossary·serviceColorStyles 양호(ABBR 제외) | 7.5 |
| utils | 목적이 다른 6개 파일이 섞였고 `subscriptionError`가 UI 토스트를 서비스 계층에 끌어들인다(A4-024). `scheduleHistoryCache`의 월 범위 무효화 설계는 좋다 | 무효화는 끝까지 성공한 배치에서만 일어나고(A3-049) read 쪽 저장소 예외 처리가 빠졌다(A4-014) | `reportError`가 서버 원문을 그대로 보여 준다(A3-013에 합침) | 파일별 단위 테스트는 충실하나 저장소 예외·부분 실패는 없다 | 7 |

## 3. 발견

Critical 0 · Important 2 · Minor 22 · Info 4 (합 28). 검증에서 하향된 3건은 상태 칸에 "하향"으로 적었다. 같은 심각도 안에서는 하향 건을 먼저, 나머지는 영향 순으로 놓았다.

| ID | 심각도 | 태그 | 위치 | 요약 | 제안 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| A4-001 | Important | 정확성·테스트 | `src/lib/auth-context.tsx:37, 49-51, 59-62` · `src/features/app-shell/AppShell.tsx:62-66` · `src/features/access/LoginPage.tsx:23-26, 38-39` | 사용자 문서(`users/{uid}`)를 못 읽거나(네트워크·권한 오류) 문서가 없으면 `user = null`로 두고 Firebase 세션은 살려 둔다. 같은 uid로 다시 로그인해도 `onAuthStateChanged`가 다시 불리지 않아 /login ↔ /dashboard를 오가고, 새로고침 전까지 들어갈 수 없다. auth-context 테스트는 0건 | 로드 실패·문서 없음을 `authError` 상태로 노출하고 "다시 시도" 단추(또는 signOut + 사유 안내). `login()`이 signIn 뒤 사용자 문서 로드를 직접 await해 리스너 재발화에 기대지 않게. 일시 오류는 2~3회 재시도. auth-context 테스트(getDoc 실패·문서 없음·isActive=false·로그아웃 순서) | 확정 · A6 |
| A4-002 | Important | 정확성 | `src/services/holiday.service.ts:133-160`(특히 :142) · `src/features/settings/components/HolidayPanel.tsx:39-47` | 공휴일 불러오기가 월별 API 실패를 `if (!res.ok) continue;`로 삼킨다. 일부 달이 빠진 채 저장되고 "○건을 가져왔습니다" 성공으로 끝나며, 저장된 API 키가 틀려 12개월이 모두 실패해도 "0건을 가져왔습니다" 성공 토스트가 뜬다 | 실패 월을 모아 하나라도 있으면 저장 전에 중단(전부 성공할 때만 저장)하거나, 저장하되 "N월 실패" 목록을 돌려줘 토스트에 표시. 일부 실패·전부 실패 테스트 추가 | 확정 · A6 |
| A4-003 | Minor | 정확성 | `src/services/house-coach.service.ts:16-24` · `staff-attendance.service.ts:78-89` · `src/features/settings/components/PayrollPanel.tsx:32, 53, 64-68, 74-85` · `src/domain/payroll/coachPayroll.ts:104` | 주거코치 설정 구독(`subscribeHouseCoachConfig`)의 오류가 `console.error`뿐이고 콜백도 부르지 않는다. 급여명세서는 null 설정(미로드·실패·문서 없음 구분 없음)을 "설정 없음"으로 읽어 기본 파라미터(소정 8h·주휴 대상)로 코치 월급여와 CSV를 계산한다. `subscribeStaffLeaveEntitlements`도 오류가 콘솔뿐이라 부여 연차가 0일로 보인다 | 구독 오류는 `notifySubscriptionError`로 알리고, 미로드(undefined)와 문서 없음(null)을 구분해 미로드·실패 때는 코치 급여 표와 CSV를 막는다. 문서가 없어 기본값을 쓸 때는 화면에 표시 | 확정 · 하향(Important→Minor) · A6 |
| A4-004 | Minor | 정확성 | `src/services/todo.service.ts:146-162` · `src/server/routes/todos.ts:82` · `src/features/calendar/components/useMonthDelete.tsx:107-115` · `src/services/house-coach.service.ts:74-90` · `src/features/settings/components/CoachAutoRosterPanel.tsx:81-85` · `src/services/settings.service.ts:175-181` | 배치 저장의 청크 책임이 비대칭이다. 삭제는 서비스가 200건씩 나누지만 `saveTodosBatch`·`saveHouseCoachShiftsBatch`·`saveClientsBatch`는 서버 상한(200)을 호출부에 맡긴다. 이달 삭제 "되돌리기"가 할 일을 청크 없이 보내 200건을 넘으면 `invalid-todo-batch`로 할 일 복구가 실패한다(근무는 복구됨). 코치 연차 자동배치도 200건을 넘으면 통째로 거부된다 | 저장 함수가 내부에서 200건씩 나누고(삭제와 같은 규칙), 상한을 서비스·서버 공용 상수로. 호출부 자체 청크(`HouseCoachRosterImportPanel`의 `SAVE_CHUNK`) 제거 | 확정 · 하향(Important→Minor) · A3-026 관련 |
| A4-005 | Minor | 테스트·보안·정확성 | `src/services/client-month-cache.ts`(전체) · `src/services/client-month-schedules.service.test.ts:51-52, 67-70` | 브라우저 대상자-월 캐시(메모리 + IndexedDB)에 전용 테스트가 없다. jsdom에는 indexedDB가 없어 기존 테스트는 메모리 경로만 지난다. 24시간 만료·300건 prune·uid 분리·`forgetCachedClient` 범위·IndexedDB 타임아웃/blocked 폴백을 아무도 검증하지 않는다 | `fake-indexeddb`(devDependency)로 `client-month-cache.test.ts` — 만료 무시·삭제, 301번째 prune(메모리·IDB), 다른 uid 비노출, forget 접두 범위, open 타임아웃/blocked 폴백, `clearClientMonthCache({persistent})` | 확정 · 하향(Important→Minor) · A1-001 · A7 |
| A4-006 | Minor | 보안 | `src/services/client-month-cache.ts:10, 82-115, 127-130, 141-158` · `src/lib/auth-context.tsx:42, 64-74` | 대상자-월 IndexedDB 캐시의 "최대 24시간"은 읽을 때 무시하는 기준일 뿐 삭제 기준이 아니다. 만료 항목은 300건 상한에 걸릴 때만 밀려나, 대상자명·근무 시간·메모가 든 근무 문서가 기본 설정(로그아웃 때 안 비움)에서 디스크에 무기한 남는다 | 만료 항목을 읽기·쓰기 때 함께 삭제. 로그아웃·비활성화 처리에서 현재 uid 항목은 정책과 무관하게 삭제. 주석·문서를 "읽기 기준 24시간"으로 | 확정 · A1-001 · B5 |
| A4-007 | Minor | 정확성 | `src/services/client-month-schedules.service.ts:116-129, 163-168, 206-212, 216-220, 228-233` | 신호 구독이 실패한 대상자의 도장 `nosignal:${refreshToken}`은 세션마다 0에서 시작하는데 그대로 IndexedDB에 저장된다. 다음 세션에서 신호가 또 실패하면 저장된 `nosignal:0`이 신선으로 판정돼, 최대 24시간 전 화면이 첫 탭 복귀까지 그려진다. 신호 정상 경로에서는 생기지 않는다 | nosignal 도장은 캐시에 쓰지 않거나, 도장에 세션 고유값(세션 시작 시각)을 넣는다 | 확정 |
| A4-008 | Minor | 정확성 | `src/services/client-month-schedules.service.ts:38-44, 108-109, 195-213` · `firestore.rules:139-144` · `src/server/routes/schedules/by-clients.ts:84-87` | `canReadScheduleVersions`는 역할(admin·staff)만 보고 신호를 구독하지만 rules는 staff를 담당 ∪ 팀 대상자로 제한한다. coach+staff 겸직이 담당 밖 대상자를 고르면(by-clients는 coach라 허용) 그 `in` 청크 10명 전체가 거부돼 오류 토스트가 뜨고, 같은 청크의 담당 대상자도 신호 없는 경로로 떨어진다 | 신호 구독 대상을 rules상 읽을 수 있는 대상자(담당 ∪ 팀)로 좁히고 나머지는 처음부터 신호 없음으로. 겸직(coach+staff) 서비스 테스트 | 추정 · A1-051 · C-048 |
| A4-009 | Minor | 정확성 | `src/services/schedule.service.ts:45-74` · `client-month-schedules.service.ts:47-72` · `todo.service.ts:79-117` · `pattern.service.ts:21-48` · `settings.service.ts:62-99` | 청크로 나눈 구독 5곳이 첫 청크 스냅샷만 와도 그 시점의 부분 합집합으로 콜백한다. client-month 쪽이 "모든 대상자가 모이기 전에는 그리지 않는다"(테스트 고정)를 지키는 것과 다르다. 홈(`useDashboardOverview.ts:65-72`)은 첫 콜백에서 로딩을 꺼, 담당이 10명을 넘으면 부분 값이 잠깐 그려진다 | 공용 `subscribeInChunks`가 모든 청크가 한 번씩 도착한 뒤 콜백하도록(한 청크 오류는 부분 결과로 진행) 하고 5곳이 공유. todo·pattern의 중복 `chunk()`도 정리 | 확정 |
| A4-010 | Minor | 정확성 | `src/lib/auth-context.tsx:59-62` · `src/features/access/LoginPage.tsx:31, 38` | 로그인 아이디를 trim하지 않고 `${loginId}@center.local`로 보낸다. LoginPage는 `trim()`을 빈 값 검사에만 쓴다. 모바일 자동완성이 붙이는 끝 공백 하나로 `auth/invalid-email`이 되고, 화면에는 "아이디 또는 비밀번호가 올바르지 않습니다"로 보인다 | `login()`에서 아이디를 trim해 정규화(가입·계정 생성 경로의 정규화와 맞춤)하고 invalid-email은 공백 확인 안내로 분기 | 확정 · A6 |
| A4-011 | Minor | 정확성·모듈화 | `src/services/` holiday(:35, 177, 201) · house-coach(:40, 87, 105) · pattern(:121, 144, 163) · settings(:359, 424, 441) · staff-attendance(:71, 103, 121) · todo(:159, 181, 198) · unit-price(:64, 83) | 오류 본문을 `const error = await response.json();`으로 보호 없이 읽는 곳이 7개 파일 20곳이다(11개 파일 16곳은 `.json().catch(() => ({}))`). 본문이 JSON이 아니면(Vercel 413·502·504) 원래 상태·메시지 대신 SyntaxError 문구가 사용자에게 보인다 | 공용 `readErrorBody(response, fallback)`(또는 api-client의 `apiJson`)로 일원화해 json 실패 때 상태 기반 메시지. A4-012와 함께 | 확정 |
| A4-012 | Minor | 모듈화 | `src/services/api-client.ts:1-10` · `src/services/*.service.ts`(fetch를 쓰는 21개 파일) | api-client는 `getRequiredIdToken`만 단일화했다. 인증 헤더 조립·오류 본문 해석·401/403 처리·배치 상한(리터럴 200이 services 16곳)은 파일마다 복제돼 이미 갈라졌다(A4-004·A4-011). 401을 사용자 말로 바꾸는 곳이 두 곳뿐이라 토큰 폐기·비활성화 뒤에는 `invalid-token` 같은 코드가 토스트에 그대로 뜨고, `getRequiredIdToken`은 영어 "User not authenticated"를 던진다 | api-client에 `authedFetch`·`apiJson<T>`(오류 해석, 401/403 공통 문구 + 선택적 로그아웃 유도). `MAX_BATCH_SIZE`를 domain 상수로 올려 서버·서비스가 공유. `chunked(items, size, send)` 헬퍼 | 확정 · A3-015 관련 |
| A4-013 | Minor | 최적화·청소 | `src/services/schedule.service.ts:148-168` · `todo.service.ts:40-56` · `src/features/calendar/components/useCalendarData.ts:72, 90` | 월 구독 함수(`subscribeSchedulesByMonthForUser`·`subscribeTodosByMonthForUser`)에 clientScope = null이면 센터 전체 월(≈6,000건)을 구독하는 분기가 남아 있다. 달력은 null을 주지 않아 지금은 도달할 수 없지만, 읽기 예산 규칙 1을 지키는 것이 호출부의 암묵적 약속 하나뿐이다 | 월 구독은 `string[]`만 받도록 시그니처를 좁히고 null 분기 삭제(또는 throw). 대시보드의 오늘 하루 무스코프는 별도 이름의 함수로 | 확정 · C-045 · B4 |
| A4-014 | Minor | 정확성 | `src/utils/scheduleHistoryCache.ts:14-37` · `src/features/calendar/components/useCalendarData.ts:187` | `readHistoricalScheduleCache`의 `storage.getItem`이 try 밖이고 호출부도 `sessionStorage` 접근을 try 없이 한다(쓰기·무효화는 try로 감쌌다). 저장소가 차단된 브라우저에서 접근 자체가 SecurityError를 던지면 현황 이월 effect가 예외로 끝난다 | read 함수 전체를 try로 감싸고 호출부의 저장소 접근을 안전 헬퍼로. 저장소가 던지는 경우의 테스트 | 추정 · A5 |
| A4-015 | Minor | 최적화 | `src/features/calendar/components/useCalendarData.ts:88-96` · `CalendarCell.tsx:176` · `AgendaView.tsx:66-67` | 달력의 "할 일" 레이어 토글은 렌더만 가리고 todos 구독은 유지한다. 읽기 예산 규칙 1(그리지 않는 것은 구독하지 않는다)을 코치 레이어(:99-107)에만 적용했다 | todo 구독을 `layers.todo`로 게이트(다른 소비처 확인 후) | 추정 · A5 · B4 |
| A4-016 | Minor | 최적화 | `src/services/client-month-schedules.service.ts:109, 133-140, 195-213, 263-287` | 범위 구독(`subscribeClientRangeSchedules`)은 걸친 달마다 월 구독을 따로 열어 신호 리스너·IndexedDB 읽기를 달 수만큼 중복한다. API 실패 폴백도 요청 범위가 아니라 월 단위로 읽고, 주거코치의 폴백은 rules가 늘 거부해 오류 토스트만 한 번 더 뜬다 | 신호 리스너를 한 번만 열어 달별 부분 구독이 공유. 폴백은 요청 범위로. canSignal=false(코치)는 폴백을 시작하지 않음 | 추정 · B4 |
| A4-017 | Minor | 최적화 | `src/services/client-month-schedules.service.ts:81-92, 154-168, 173-178` | 받은 응답을 버리는 경로가 둘이다. 구독 취소 뒤 도착한 응답은 캐시에도 쓰지 않고(`if (cancelled) return;`이 캐시 쓰기 앞), 30명 청크 중 하나만 실패해도 `Promise.all`이 성공한 청크 결과까지 버리고 폴백으로 간다 | 취소 뒤에도 받은 결과는 캐시에 쓰고, 청크는 `Promise.allSettled`로 성공분을 반영 | 추정 · B4 |
| A4-018 | Minor | 테스트 | `src/services/`(todo·pattern·scenario·house-coach·staff-attendance·unit-price·monthly-rate·team-config·worker-availability·report·monthly-usage·directory·client-search·signup·api-client) · `schedule.service.ts` · `schedule-queries.service.ts` · `src/lib/firebase.ts` | 서비스 25개 중 테스트가 있는 것은 7개다. 권한 스코프 분기와 저장 경로가 비었다: scenario의 ownerId 제약(빠지면 staff 쿼리가 rules에 통째로 거부됨), todo의 센터 공통 할 일 분기, patterns 역할 분기, `fetchSchedulesByDateRangeForUser`, `saveSchedulesBatch`·`deleteSchedulesBatch`(청크·onProgress), `fetchSchedulesByWorkers`(30명 초과), directory 세션 1회 플래그. 같은 구독 테스트가 두 파일에 중복돼 있다 | mock Firestore·fetch로 서비스 계약 테스트를 위 순서로 추가하고 중복 구독 테스트는 한 파일로 | 확정 · A7 |
| A4-019 | Minor | 청소·모듈화 | `src/services/schedule.service.ts:37-40` · `schedule-queries.service.ts:19-22, 31-41` · `todo.service.ts:15-21` · `pattern.service.ts:13-19` | 이미 있는 공용 헬퍼를 서비스가 다시 정의한다: `isWorkerScoped` 2벌(`roles.ts`의 `isWorkerOnlyUser`와 같은 식), todo·pattern의 `IN_QUERY_CHUNK_SIZE = 10`·`chunk()`(`inQueryChunk.ts`와 같음), `previousDate`·`nextDate`(`dateHelpers.ts`의 `shiftDate(date, ±1)`와 같음). rules get() 예산(10) 같은 안전 상수가 복제본에서 따로 바뀔 수 있다 | 공용 헬퍼를 import하고 로컬 정의 삭제. 날짜·정렬 헬퍼는 domain으로 옮겨 client-month-schedules가 queries 서비스를 import하지 않게 | 확정 |
| A4-020 | Minor | 청소 | `src/services/holiday.service.ts:40-44` · `worker-availability.service.ts:75-77` · `directory.service.ts:14-16` · `src/types/availability.ts:58-65` · `src/lib/firebase.ts:34` · `src/services/schedule.service.ts:189` | 호출처가 없는 코드: `subscribeHolidays`(공휴일 전 컬렉션 구독 — 읽기 예산 지뢰), `clearWeeklyAvailability`, `resetDerivedDocRebuildRequest`("테스트 전용"이라 적었지만 부르는 테스트 없음), `WorkerAvailabilityWriteInput`, `firebaseConfig` export, 사실상 실행되지 않는 `subscribeSchedulesForClients` 분기(:189) | 삭제하거나 쓰임을 문서화 | 확정 · A2-053 계열 |
| A4-021 | Minor | 청소·모듈화 | `src/services/ai-parse.service.ts:47, 55-87` · `ai-roster.service.ts:35-54` | 두 AI 서비스가 Gemini 제공자 오류 코드 9개를 거의 같은 문구로 각자 매핑한다. `parseRosterInstruction`은 응답을 재검증하지만 `parseAvailabilityText`는 `as ParseResult` 캐스팅뿐이다(사람 검토·서버 재검증이 있어 위험은 작다) | `aiProviderErrorMessage(code, suffix)` 공용 함수, parse 결과도 domain 스키마 검증 | 확정 |
| A4-022 | Minor | 주석·문서 | `src/services/staff-attendance.service.ts:21` · `schedule-queries.service.ts:43-47` · `schedule.service.ts:41-44, 165, 217-222, 264-265` · `client-month-cache.ts:10` · 1행 경로 주석이 없는 5개 파일 | 낡거나 어긋난 주석: staff-attendance의 "단일 필드 자동 인덱스"(실제는 복합 인덱스 `staffAttendance (staffId, date)`가 필요하고 있다), JSDoc 첫 문장 소실, ScheduleEditorApi·saveSchedulesBatch 계약 주석이 다른 선언 위에 붙음, "무스코프는 이제 나오지 않는다" 바로 아래 무스코프 분기, "최대 보관 24시간"(읽기 기준). `ai-roster.service`·`audit-log.service`·`staff-attendance.service`·`scheduleHistoryCache`·`subscriptionError`에 1행 경로 주석이 없다(구조 테스트는 있을 때만 검사) | 위 주석을 정정하고, 경로 주석은 일괄 추가하거나 구조 테스트를 "반드시 있음"으로 | 확정 · A7 |
| A4-023 | Minor | 모듈화·청소 | `src/constants/collections.ts:4-25` · `src/services/audit-log.service.ts:18` · `src/lib/auth-context.tsx:36` · `src/constants/colors.ts:14-52` · `constants/services.ts:16` · `src/lib/firebase.ts:23, 30` ↔ `src/services/client-month-cache.ts:40-41` | constants·lib 정리 거리: `MAX_WORKERS_PER_REQUEST`(30)는 collections.ts에, 짝인 `BY_CLIENTS_MAX_PER_REQUEST`(30)는 domain에 있다. `COLLECTIONS`에 auditLogs·directories·holidayIndex 등이 없어 `"auditLogs"`·`"users"`가 리터럴이다. `SERVICE_COLORS`와 `SERVICE_COLOR_STYLES.accent`가 같은 hex를 이중 선언(테스트로 동기화). `SERVICE_ABBR`는 커버리지 검증 없이 소비처가 `?? s.service`로 누락을 가린다. 캐시 정책 환경 변수 2종을 두 모듈이 따로 파싱한다 | 요청 상한은 domain 한 곳, 캐시 정책 플래그는 `lib/cachePolicy.ts`로 모아 두 곳이 import, `SERVICE_ABBR` 커버리지 테스트 | 확정 |
| A4-024 | Minor | 모듈화 | `src/utils/subscriptionError.ts:4` · `src/utils/navigation.ts:4-26` · `src/lib/auth-context.tsx:12` · `src/features/app-shell/navigation.ts` | 계층 위치가 어긋난 모듈: `utils/subscriptionError.ts`가 react-hot-toast(UI)를 import하고 services 전체가 이에 의존한다(구조 테스트는 services → `@/features`·`@/components`만 막아 못 잡는다). `utils/navigation.ts`는 `features/app-shell/navigation.ts`와 이름·정의가 이중이다. `lib/auth-context`가 `services/client-month-cache`를 import해 lib → services 역의존이다 | 서비스가 `onError`를 받거나 구독 오류를 순수 emitter로 올리고 토스트는 features가 구독. 로그아웃 정리는 등록형(`registerLogoutCleanup`)으로 | 확정 · A7 |
| A4-025 | Info | 정확성 | `src/lib/auth-context.tsx:31-45, 76-91` · `src/features/access/ChangePasswordPage.tsx:50` · `src/services/settings.service.ts:62-101` | 사용자 문서(역할·팀·isActive)는 로그인 때 한 번만 읽는다(`refreshUser` 호출처는 비밀번호 변경 화면뿐). 관리자가 팀·역할을 바꾸면 rules는 즉시 새 값을 적용하는데 화면의 스코프 쿼리(`team in user.teams`)는 낡은 값이라 permission-denied 토스트가 나고 새로고침이 필요하다. 비활성화된 사용자도 세션 중에는 오류 토스트만 받는다 | `users/{uid}`를 onSnapshot으로 구독(읽기 1건)하거나 오류 토스트에 "권한이 바뀌었을 수 있습니다" 안내 | 추정 · B5 |
| A4-026 | Info | 정확성·최적화 | `src/services/client-month-schedules.service.ts:195-205` | 신호 리스너가 `snap.metadata.fromCache`를 보지 않는다. 영속 캐시(기본 켜짐)에서는 첫 스냅샷이 로컬 캐시에서 먼저 와 도장이 일치하면 낡은 월 근무를 먼저 그리고, 서버 스냅샷이 다르면 곧 다시 받는다. 최종 상태는 올바르고 오프라인에서는 오히려 낫다 | 의도라면 주석으로 남기고, 아니면 온라인일 때 fromCache 스냅샷은 판정에 쓰지 않음 | 추정 |
| A4-027 | Info | 보안 | `src/services/ai-roster.service.ts:22` · `src/services/ai-parse.service.ts:31-41` | AI 경로가 대상자·지원인력 실명(id + name)과 사용자가 붙여 넣은 자유 텍스트(근무 불가 사유 — 건강·가족 사정일 수 있음)를 서버 경유로 Gemini에 보낸다. 근무 원본은 보내지 않는다. 고지·데이터 처리 조건이 운영 문서에 없다 | 입력 화면에 외부 전송 고지, 후보 이름을 가명으로 바꿔 보내고 서버에서 되돌리는 방안 검토, API 데이터 처리 조건을 운영 문서에 기록 | 추정 · B5 |
| A4-028 | Info | 최적화 | `src/services/schedule-queries.service.ts:238-246` | `fetchCareCoachAnnualSchedulesForClients`가 대상자 수만큼 단건 쿼리를 동시성 제한 없이 병렬로 보낸다. 복합 인덱스(clientId, service, date)가 있어 `clientId in`(10명)으로 묶으면 요청 수가 1/10이 된다(읽기 건수는 같다) | `chunkForInQuery`로 묶고 동시성 상한 | 추정 · B4 |

### Important 근거·재현·영향

**A4-001 (Important) — 사용자 문서 로드 실패 뒤 재로그인 불가 루프**
- 근거: `auth-context.tsx:37`의 `if (snap.exists())`에 else가 없어 문서가 없으면 user·세션이 그대로 남고, 49-51행 catch는 `setUser(null)`만 한다(signOut·오류 상태 없음).
  `AppShell.tsx:62-66`은 `!user`면 /login으로 보내고, `LoginPage.tsx:23-26`은 user가 있어야 다음 화면으로 보낸다. `login()`(59-62)은 signIn만 하고 `LoginPage.tsx:39`가 곧바로 /dashboard로 이동한다.
- 재현(코드·SDK 읽기): Firebase Auth SDK의 `notifyAuthListeners`(`index-907e9a1a.js:3076-3085`)는 `lastNotifiedUid !== currentUid`일 때만 상태 리스너를 부른다.
  세션이 살아 있는 같은 uid로 다시 로그인하면 콜백이 오지 않아 user가 null로 남고, /dashboard → /login → (로그인) → /dashboard → /login이 반복된다. 앱을 실제로 돌려 확인하지는 않았다.
- 영향: 앱 시작 때 getDoc이 한 번 실패하면(모바일 불안정망·콜드 스타트 오프라인) 고령 사용자가 "로그인은 되는데 다시 로그인 화면"만 본다. 원인 안내가 없고 새로고침이 유일한 탈출구다. users 문서가 지워진 계정도 같은 증상이다.
  `changelog.md:810`의 "getDoc try/finally(영구 로딩 제거)" 수정은 스피너를 없앴지만 이 막다른 길을 남겼다. 이 파일에는 테스트가 없다. 검증자가 확정했다.

**A4-002 (Important) — 공휴일 불러오기의 월 실패 삼킴**
- 근거: `holiday.service.ts:138-146` 루프의 `if (!res.ok) continue;`(142행)가 실패한 월을 세지도 보고하지도 않는다. 151행은 `allItems.length > 0`이면 근로자의날을 얹고, 156-158행이 받은 것만 저장하며, 159행이 total을 그대로 돌려준다.
  `HolidayPanel.tsx:43-44`는 "○년 공휴일 ○건을 가져왔습니다" 성공 토스트만 띄운다.
- 재현(코드 읽기): 서버는 키가 없으면 400(`holidays.ts:50-52`), 외부 API 실패면 502(:79-81)를 돌려주므로 실패가 곧 `!ok`다. 12개월이 모두 실패하면 저장 없이 0을 반환해 "0건을 가져왔습니다" 성공 토스트가 뜬다.
  일부만 실패하면 그 달이 빠진 채 저장된다. `holiday.service.test.ts:39-84`는 12개월이 모두 성공하는 경우만 본다.
- 영향: data.go.kr 일시 장애나 호출 한도로 몇 달이 빠지면 그 달의 공휴일 가산(휴일근로·유급휴일·활동지원 가산)이 공휴일 없는 날로 계산돼 금액이 틀린다.
  관리자는 성공 토스트만 보고 누락을 알기 어렵다. 공휴일 색인도 같은 불완전 데이터로 재생성된다. 검증자가 확정했다.

### 검증에서 하향된 후보

| ID | 읽기 판정 | 검증 판정 | 이유 |
| --- | --- | --- | --- |
| A4-003 | Important | Minor | 오류 처리가 콘솔뿐인 것과 null → 기본 파라미터(`coachPayroll.ts:104`) 연결은 맞다. 그러나 PayrollPanel은 admin 전용(`settings/navigation.ts:15`)이고 rules가 admin의 `settings/houseCoachConfig` 읽기를 허용한다(rules 183-185). 웹 onSnapshot은 오프라인일 때 오류 콜백 대신 캐시를 주거나 기다리므로 실패 경로는 rules 미배포 같은 예외뿐이다. 스냅샷 전 구간도 급여 요약 fetch보다 짧다. `notifySubscriptionError`와의 불일치는 실재한다 |
| A4-004 | Important | Minor | 미청크·서버 200 상한·되돌리기의 호출은 맞다. 실패하려면 선택 대상자의 그 달 할 일이 200건을 넘고 10초 안에 되돌리기를 눌러야 하며, 그때도 근무는 복구된다. 코치 연차 자동배치가 한 달 200건을 넘는 경우도 드물다. 사용자가 의도한 삭제의 편의 기능 실패라 Important는 과하다 |
| A4-005 | Important | Minor | 전용 테스트와 `fake-indexeddb`가 없는 것은 맞다. 다만 브라우저 측 캐시의 테스트 공백이고 서버 인가 경계는 by-clients 라우트가 맡으므로, uid 분리 회귀의 영향도 공유 PC에서 같은 브라우저를 쓰는 경우로 한정된다 |

### 기각·중복

기각은 0건이다. 아래 3건은 앞 단계 발견과 같아 그쪽 ID로 합쳤다.

| 원래 후보 | 원래 심각도 | 처리 | 이유 |
| --- | --- | --- | --- |
| `saveSchedulesBatch`·`deleteSchedulesBatch`가 청크 중간 실패로 throw하면 이월 세션 캐시 무효화를 건너뛴다(`schedule.service.ts:279-303, 309-333`) | Minor | **중복 → A3-049** | A3-049와 같다. A3가 넘긴 "`deleteSchedulesBatch`도 같은지"는 같다고 확인됐다(326-328행 throw가 332행 무효화 앞, try/finally 아님). A3-049를 고칠 때 delete 쪽도 함께 고친다 |
| 서버 오류 원문을 클라이언트가 토스트에 그대로 보여 준다(`utils/reportError.ts:22-23`) | Minor | **중복 → A3-013** | 원문이 응답에 실리는 원인(`apiErrorResponse`)은 A3-013이다. `reportErrorMessage`의 "원문을 그대로 노출해 진단을 돕는다"는 표시 경로라 A3-013을 고치면 함께 풀린다. 원문 통과를 개발 환경 한정으로 할지는 B5에서 같이 정한다 |
| `docs/module-index.md`의 services 목록에서 6개(scenario·team-config·worker-availability·ai-parse·ai-roster·monthly-usage), types 목록에서 2개(availability·scenario) 누락 | Info | **중복 → A1-025** | services 6개 누락은 A1-025에 있다. types의 `availability.ts`·`scenario.ts` 누락만 새로 확인됐다 — A1-025를 고칠 때 함께 넣는다 |

## 4. 읽기 담당이 만든 표

### 4.1 Firestore·API 구독 목록 (services · lib)

읽기 담당이 구독 함수마다 해제 경로를 확인했고 **해제 누락은 0건**이다(모든 함수가 해제 함수를 돌려주고, 청크·폴백·축별 리스너를 모두 해제한다). 그래서 "해제" 열은 뺐다.

| 함수 | 무엇을 | 스코프·쿼리 | 호출처 | 비고 |
| --- | --- | --- | --- | --- |
| `subscribeClientMonthSchedules` | 고른 대상자의 월 근무 | ① `scheduleVersions` `clientId in [≤10]` 청크별(admin·staff만) ② `/api/schedules/by-clients` 30명씩, 도장이 달라진 대상자만 ③ 메모리 + IndexedDB 캐시(24h·300) ④ 실패 폴백 `schedules clientId in [≤10]` × 월±1일(≤30명) ⑤ `visibilitychange` | `useCalendarData`(`subscribeSchedulesByMonthForUser` 경유), `subscribeClientRangeSchedules` | 빈 선택 = 요청 0. 코치는 신호 없음·5분 재확인. 연·월·대상자·사용자가 바뀌면 전체 재구독. 취소 뒤 응답은 버림(A4-017) |
| `subscribeClientRangeSchedules` | 오늘~7일 같은 날짜 범위 | 걸친 달마다 위 함수 1회 | `useDashboardOverview`(staff) | 월 경계에서 신호 리스너 2배(A4-016) |
| `subscribeSchedulesForClients` | 선택 대상자 원본 근무 | `schedules clientId in [≤10]` + date 범위 | 폴백 전용(+ 신호 없는 역할 분기 — 사실상 미실행, A4-020) | 첫 청크에서 부분 emit(A4-009) |
| `subscribeMyMonthSchedules` | 지원인력 본인 월 근무 | `/api/schedules/mine` + 탭 메모리 10분 | 지원인력 달력 | 신호 없음. 화면 복귀 때 10분이 지났을 때만 재요청 |
| `subscribeSchedulesForWorker` | 지원인력 홈 근무 | `workerId == uid` + `clientId in [≤10]` + date | `useDashboardOverview`(worker) | 첫 청크에서 부분 emit(A4-009) |
| `subscribeSchedulesByDateRange` | 센터 전체 날짜 범위 | 스코프 없음 | admin 홈(오늘 하루) · 월 구독의 null 분기(도달 불가) | 의도된 admin 홈만 쓴다. null 분기는 A4-013 |
| `subscribeClients` / `subscribeInactiveClients` | 활성/비활성 대상자 전체 | `isActive ==` | admin | admin 전용(rules) |
| `subscribeScopedClients` | staff: 담당 ∪ 팀, worker: 담당 | `assignedStaffIds array-contains` + `isActive`, `team in [≤10]` 청크 | staff·worker | 팀이 없으면 리스너 1개. 첫 축에서 부분 emit(A4-009) |
| `subscribeClientsForUser` / `subscribeDashboardClientsForUser` | 대상자 | 코치 단독 = 구독 없음, admin = 전체, 그 외 scoped | 달력·홈 | 규칙 1 준수(코치) |
| `subscribeWorkers` | 활성 지원인력·코치 | `directories/workers` 1건, 조각·오류면 `users roles array-contains-any` + `isActive` 폴백 | 달력·홈·설정 | 조각이면 재생성 요청(세션 1회) |
| 계정 목록 4종(`subscribeStaffAndWorkers`·`subscribeAdminAndStaffUsers`·`subscribeAllUsers`·`subscribePendingApprovalUsers`) | 계정 목록 | users 쿼리 | admin 화면 | admin 전용(rules) |
| `subscribeAssignableWorkers` | 배정 가능한 활성 지원인력 | `users roles array-contains worker` + `isActive`(≈150건) | **staff 대상자 화면**(`ClientList` 비관리자 분기) — 처음에 위 '계정 목록 · admin 화면'으로 묶었던 분류를 정정한다(A6-008) | rules상 staff도 읽는다(활성 worker/coach). 2026-11-03 staff가 `subscribeWorkers`(디렉터리 1건)를 worker로 걸러 쓰게 바꾸며 호출처가 없어져 삭제했다 |
| `subscribeCalendarHolidays` | 공휴일 2개년 | `holidayIndex` 문서 ID 범위(2건), 조각·오류면 `holidays` 범위 폴백 | 달력 | 완전 색인만 채택(테스트 3건) |
| `subscribeHolidaysByYear` / `subscribeHolidaysForYearRange` | 연 단위 원본 공휴일 | `holidays` documentId 범위(≈20건) | 설정·코치 로스터·폴백 | 관리 화면 한정 |
| `subscribeHolidays` | 공휴일 전체 컬렉션 | 전체 | **호출처 0** | 삭제 권고(A4-020) |
| `subscribeTodosForClients` / `ByDateRange` / `ByMonth` | 할 일 | `todos clientId in [≤10]`(+ 센터 공통 `clientId == null`, admin·staff) + date | 달력·홈 | 레이어 토글과 무관하게 구독(A4-015). 첫 청크 부분 emit(A4-009) |
| `subscribePatterns` / `subscribeActivePatterns` | 반복 패턴 | admin = 전체/활성 전체, staff = `clientId in [≤10]` | 설정·달력 | 단일 `role` 옵션 API(C-048) |
| `subscribeStaffAttendanceForStaff` | 직원 연 근태 | `staffId ==` + date 연 범위 | 근태 화면 | 주석의 "자동 인덱스"는 틀림(A4-022) |
| `subscribeStaffLeaveEntitlements` | 연차 부여 | `settings/staffLeaveEntitlements` 1건 | 근태 화면(admin) | 오류가 콘솔뿐(A4-003) |
| `subscribeHouseCoachConfig` | 코치 프리셋·급여 파라미터 | `settings/houseCoachConfig` 1건 | 달력·급여·로스터 | 오류가 콘솔뿐 — 급여 기본값 계산(A4-003) |
| `subscribeHouseCoachShiftsByMonth` | 코치 월 근무 | `houseCoachShifts` date 월 범위 | 달력(코치 레이어를 켰을 때만) | 규칙 1 준수 |
| `subscribeUnitPricesByYear` · `subscribeMonthlyRate` · `subscribeTeamConfig` | 참조 설정 | 연 쿼리 / 문서 1건 | 설정·급여·달력 | |
| `subscribeScenariosByMonth` | 시나리오 | admin = 전체, 그 외 `ownerId == uid` + year/month | 달력 | ownerId 제약 무테스트(A4-018) |
| `subscribeRecentAuditLogs` | 변경 이력 | `orderBy timestamp desc limit 100` | admin 이력 화면 | |
| `AuthProvider` `onAuthStateChanged` | 로그인 상태 + `users/{uid}` getDoc 1회 | 본인 문서 | 루트 레이아웃 | 사용자 문서는 1회만 읽는다(A4-001·A4-025) |

일회성 읽기: `fetchSchedulesForMutationScope`(admin = 대상자·근무자 두 축, staff·worker = 날짜 + 스코프), `fetchSchedulesForRangeValidation`/`ForMonthValidation`(축이 있으면 축, 대상자 비율 ≥ 40%면 범위 1회),
`fetchCareCoachAnnualSchedules*`(A4-028), `fetchSchedulesByDateRange(ForUser)`, `getCountFromServer`(users·patterns), `fetchUnitPricesByYear`, `fetchMonthlyRate`, `getApiKey`.

### 4.2 쿼리 ↔ 인덱스 대조 (`firestore.indexes.json`)

| 쿼리 | 필요한 인덱스 | 상태 |
| --- | --- | --- |
| schedules `date` 범위 + orderBy(date, startTime) | (date, startTime) | 있음 |
| schedules `clientId in` + date 범위 + orderBy date[, startTime] | (clientId, date[, startTime]) | 있음 |
| schedules `workerId in` + date 범위 + orderBy date | (workerId, date) | 있음 |
| schedules `workerId ==` + `clientId in` + date 범위 + orderBy date[, startTime] | (workerId, clientId, date[, startTime]) | 있음 |
| schedules 돌봄코치 연간(`clientId ==` + `service ==` + date) | (clientId, service, date) | 있음 |
| todos `clientId in / == null` + date | (clientId, date) | 있음 |
| patterns `clientId in` + `isActive ==` | (clientId, isActive) | 있음 |
| clients 담당 / 팀 | (assignedStaffIds CONTAINS, isActive) / (team, isActive) | 있음 |
| users `roles array-contains(-any)` + `isActive` | (roles CONTAINS, isActive) | 있음 |
| houseCoachShifts 월 범위 | (date, startTime) | 있음 |
| staffAttendance `staffId ==` + date 범위 | (staffId, date) | 있음(주석은 "자동 인덱스"라 틀림 — A4-022) |
| unitPrices `year ==` + orderBy(service, minMinutes) | (year, service, minMinutes) | 있음 |
| scheduleScenarios admin / owner | (year, month, updatedAt desc) / (ownerId, year, month, updatedAt desc) | 있음 |
| scheduleVersions `clientId in`, holidays·holidayIndex documentId 범위, auditLogs timestamp, 단일 필드 쿼리 | 자동 인덱스 | 해당 없음 |

이 범위 쿼리의 인덱스는 모두 있다(누락 0건). `users (role, isActive)` 인덱스는 이 범위의 쿼리에서 쓰이지 않는다(서버 쿼리 사용 여부는 A3 §4.3 소관).

### 4.3 오류 처리 방식 (삼킴·알림 구분)

| 위치 | 실패 시 동작 | 평가 |
| --- | --- | --- |
| 대부분의 `onSnapshot` | `notifySubscriptionError`(고정 id 토스트 1개) | 양호 |
| `subscribeHouseCoachConfig`·`subscribeStaffLeaveEntitlements` | `console.error`만, 콜백 없음 → 소비처가 null·{}를 "없음"으로 해석 | 결함(A4-003) |
| `fetchAndSaveHolidays` 월별 `!res.ok` | `continue`(조용히 건너뜀), 전부 실패해도 성공 토스트 | 결함(A4-002) |
| `fetchAiConfigured`·`fetchRosterAiConfigured` | 실패 = false(기능 숨김) | 의도됨 |
| `requestDerivedDocRebuild` | 콘솔 로그만, 세션 1회 | 의도됨(폴백이 살아 있음) |
| `subscribeClientMonthSchedules` API 실패 | 알림 + 원본 폴백(≤30명) / 30명 초과는 들고 있는 결과 + 알림 | 양호(주거코치 폴백은 rules 거부 — A4-016) |
| `subscribeMyMonthSchedules` 실패 | 알림, 다음 화면 복귀 때 재시도 | 양호 |
| 오류 본문 `response.json()` | 보호 16곳(`.catch`) vs 비보호 20곳 | 일관성 결함(A4-011) |
| `saveSchedulesBatch`·`deleteSchedulesBatch` 중간 실패 | throw(`onProgress`로 진행 보고), 이월 캐시 무효화 건너뜀 | 부분 결함(A3-049) |
| `AuthProvider` 사용자 문서 로드 실패 | `setUser(null)` + 세션 유지 | 결함 — 재로그인 불가 루프(A4-001) |

## 5. 테스트 공백

**인증 (A4-001·A4-010·A4-025)**
- `lib/auth-context.tsx` 테스트 0건: getDoc 실패·users 문서 없음·isActive=false·로그아웃 순서(캐시 비우기 → replace)·`refreshUser`·같은 uid 재로그인 때 user 갱신·아이디 앞뒤 공백.

**브라우저 캐시 (A4-005·A4-006·A4-007)**
- `client-month-cache.ts` 전용 테스트 0건: IndexedDB 경로(open 1.5초 타임아웃·blocked·저장 실패 폴백), 24시간 만료(읽기·삭제), 300건 prune(메모리·IDB), uid 키 분리,
  `forgetCachedClient` 접두 범위, `clearClientMonthCache({persistent})`. `fake-indexeddb`가 필요하다.
- `client-month-schedules.service`: 신호 청크 오류 뒤 nosignal 도장의 캐시 저장·다음 세션 재사용, 구독 취소 뒤 응답 처리, 30명 청크 일부 실패,
  `subscribeClientRangeSchedules`의 신호 리스너 수, 겸직(coach+staff) 신호 거부(A4-008·A4-016·A4-017).

**저장·조회 서비스 (A4-018)**
- `schedule.service.ts`: `saveSchedulesBatch`·`deleteSchedulesBatch`(150/151건 청크 경계·onProgress·affectedMonths·부분 실패 시 무효화 — A3-049), `fetchSchedulesByWorkers`(30명 초과 청크·실패 시 전체 거부), `fetchWorkerMonthSummary`.
- `schedule-queries.service.ts`: `fetchSchedulesByDateRangeForUser`의 worker/staff/serverOnly 분기, `fetchCareCoachAnnualSchedules(+ForClients)`.
- `holiday.service.ts`: `fetchAndSaveHolidays`의 월 일부 실패·전부 실패(API 키 오류)·근로자의날 중복 방지(A4-002).
- todo·pattern·scenario·house-coach·staff-attendance·unit-price·monthly-rate·team-config: 구독 스코프 분기(scenario ownerId, todo 센터 공통 `clientId == null`, patterns 역할)와 비JSON 오류 본문(A4-011).
- `saveTodosBatch`·`saveHouseCoachShiftsBatch`·`saveClientsBatch`의 200건 초과 입력(A4-004).
- `directory.service`: 세션 1회 플래그(실패해도 재시도 없음)·401/5xx 무시.

**utils·constants**
- `scheduleHistoryCache`: `storage.getItem`이 던지는 환경, `sessionStorage` 접근 SecurityError(A4-014).
- `SERVICE_ABBR`가 `SERVICES` 전체를 덮는지(A4-023).

**정리할 것**: `schedule.service.test.ts`와 `client-month-schedules.service.test.ts`가 `subscribeClientMonthSchedules`를 중복 검증한다 — 한 파일로 합친다.

## 6. A1 주장 대조 결과

`A1-주장목록.md`의 A4 절 11건을 코드와 대조했다.

| 구분 | 일치 | 부분 일치 | 불일치 | 확인 불가 | 합계 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A1 표 (C-045~C-055) | 8 | 3 | 0 | 0 | 11 |

부분 일치 목록(불일치는 없다):
- C-048 부분 일치 → A4-008 — services의 역할 판정은 대체로 합집합이지만 `canReadScheduleVersions`가 역할만 보고 신호를 구독해, coach+staff 겸직이 담당 밖 대상자를 고르면 그 청크가 rules에 거부된다.
  패턴 구독은 단일 `role` 옵션이라 겸직 판정을 호출부에 맡긴다(호출부는 올바름). `getValidationClientScope`의 coach 우선 판정은 A1-051.
- C-051 부분 일치 → A4-006 · A4-005 — 24시간·300항목·uid 키·권한 밖 삭제는 맞다. 그러나 24시간은 읽기 기준이라 만료 항목이 지워지지 않고, 로그아웃 삭제는 환경 변수를 켠 배포에서만 동작한다(A1-001). 전용 테스트가 없다.
- C-055 부분 일치 → A3-049 — TTL 15분과 쓰기 뒤 관련 월 키 삭제는 맞다. 그러나 `version`은 저장 형식 버전(1)이지 소스 버전이 아니고, 무효화는 배치가 끝까지 성공해야 일어난다.
  다른 탭·다른 사용자의 쓰기는 TTL로만 반영되고 sessionStorage 항목은 로그아웃 때 지우지 않는다.

일치 8건: C-045(무스코프 없음 — 도달 불가 null 분기는 A4-013), C-046(staff·worker는 workerId 축 없음, 테스트 고정), C-047(focus 리스너 없음, 5분·10분 예외만),
C-049(신호 `in` 청크 10), C-050(폴백은 선택 대상자 ≤30명뿐 — 보완점은 A4-016), C-052(40% 넓은 축 → 범위 1회), C-053(사회복지사 홈은 `subscribeClientRangeSchedules`만),
C-054(세션 1회·permission-denied 미요청. `?force=1`의 admin 한정은 서버 범위라 A1 메모를 따랐다).

## 7. 예비 점수 (A4 범위, 100점)

최종 점수는 A8에서 전 단계를 합쳐 정한다. 아래는 이 단계 발견만 본 예비값이다.

| 축 | 예비 점수 | 이유 |
| --- | ---: | --- |
| 데이터 관리 | 68 | 대상자-월 캐시의 uid 키 분리·권한 밖 삭제·도장 판정, 이월 캐시의 월 범위 무효화, 파생 요약 폴백과 세션 1회 재생성 요청이 잘 돼 있다. 감점은 "조용히 틀리는 값"과 "막다른 길"이다: 사용자 문서 로드 실패 뒤 재로그인 불가(A4-001), 공휴일 부분 저장의 성공 표시(A4-002), 코치 설정 null → 기본 파라미터 급여(A4-003), 배치 저장 미청크(A4-004), 만료 캐시 잔존(A4-006), nosignal 도장 재사용(A4-007) |
| 최적화 | 80 | 읽기 예산 규칙이 services 코드와 테스트로 고정돼 있다 — A1 주장 C-045~C-053이 불일치 0이고, 포커스 재요청이 없으며, 폴백 30명 상한·40% 넓은 축 범위 1회·이 범위 쿼리의 인덱스 누락 0건이다. 감점은 작은 것들이다: 할 일 레이어 구독 유지(A4-015), 범위 구독의 신호 중복(A4-016), 응답 폐기(A4-017), 도달 불가 null 분기의 지뢰(A4-013), 병렬 단건 쿼리(A4-028) |
| 설계 | 66 | types·constants 구조와 client-month 계층(신호·도장·캐시·폴백) 설계는 좋다. 그러나 인증 fetch·오류 해석·청크 상한이 21개 파일에 복제돼 이미 갈라졌고(A4-011·A4-012·A4-004), 청크 구독 5벌의 부분 emit(A4-009), 공용 헬퍼 재정의(A4-019), 계층 역의존(A4-024), 죽은 코드(A4-020), 흩어진 상수(A4-023), AI 오류 매핑 중복(A4-021)이 겹친다 |
| 테스트 | 50 | 스코프·도장·폴백 상한·넓은 축 판정은 테스트로 고정돼 있다(C-046·C-047·C-050·C-052). 그러나 서비스 25개 중 7개만 테스트가 있고, 캐시 정책의 유일한 구현(client-month-cache)과 인증 컨텍스트가 무테스트다. Important 2건 중 하나(A4-001)가 무테스트 파일에서, 다른 하나(A4-002)가 성공 경로만 본 테스트 옆에서 나왔다 |

## 8. 다음 단계로 넘기는 것

- **B5 보안 — 깊게 볼 것**
  - A4-006 + A1-001: 공유 PC 정책을 하나로 정한다 — 대상자-월 IndexedDB 캐시의 만료 항목 삭제, 로그아웃·비활성화 때 현재 uid 항목 삭제, Firestore 영속 캐시 기본값. 이월 sessionStorage 항목도 로그아웃 때 남는다(C-055 대조에서 확인).
  - A4-027: AI 경로의 실명·사유 텍스트 외부 전송(고지·가명화·제공자 데이터 처리 조건).
  - A4-012 + A3-015: 토큰 폐기·비활성화 뒤 클라이언트 401 처리(공통 문구·로그아웃 유도)를 서버의 `checkRevoked` 도입과 함께 설계한다.
  - A4-025: 세션 중 역할·팀·isActive 변경 반영.
  - A4-008 + A1-051 + A3-001: 겸직 합집합 판정을 클라이언트(신호 구독·검증 스코프)까지 함께 전수 점검한다.
  - A3-013 중복분: `reportErrorMessage`의 원문 통과를 개발 환경 한정으로 할지.
- **B4 최적화**: A4-013(월 구독 시그니처를 `string[]`로), A4-015(할 일 레이어 게이트), A4-016(범위 구독 신호 공유·폴백 범위), A4-017(응답 재사용), A4-026(fromCache 판정), A4-028(돌봄코치 연간 조회 묶기).
- **A5 calendar**: A4-015·A4-014(`useCalendarData`), A4-004의 `useMonthDelete` 되돌리기 경로.
  A3가 A4로 넘긴 세 항목 중 A3-049는 `deleteSchedulesBatch`까지 같다고 확인했다(§3 기각·중복). **A3-003의 클라이언트 쪽**(`fetchMonthlyUsage`가 clientIds를 보내지 않음)과
  **A3-023 호출부**(시나리오 반영·끌기 이동·실행 취소가 배치 수정을 만드는 방식)는 A3·A4를 함께 돌려 읽기 담당이 확인하지 않았다 → A5에서 본다.
- **A6 화면**: A4-001(LoginPage·AppShell의 오류 안내·다시 시도), A4-010(아이디 공백), A4-003(PayrollPanel의 미로드 상태·CSV 차단), A4-002(HolidayPanel의 실패 월 표시), A4-004(CoachAutoRosterPanel 200건).
- **A7 scripts·tests·CI**: 테스트 공백 A4-005·A4-018과 auth-context 테스트(A4-001), 구조 테스트 보강 — services·utils의 UI 라이브러리 import 금지와 lib → services 역의존(A4-024), 1행 경로 주석 필수화(A4-022).
- **문서**: A1-025를 고칠 때 types의 `availability.ts`·`scenario.ts`를 함께 넣는다. `client-month-cache.ts:10`·관련 문서의 "최대 보관 24시간"을 "읽기 기준 24시간"으로(A4-006·A4-022).
