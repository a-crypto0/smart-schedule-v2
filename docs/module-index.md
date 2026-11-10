# 모듈 인덱스

프로젝트: smart-schedule-v2 / 최종 업데이트: 2026-08-09 (모듈화 리팩토링 1~4단계 반영)

> vibecoding s09 **이주 모드**로 재편. 이전 운영 워크스트림 지도(release-operations·data-schedule-performance·frontend-quality)는 `docs/modules/_archive/`에 보존한다(역사 승계 — §이주 대응표).
> 이 지도는 **레이어 기반 코드 아키텍처**를 그린다. 전면 개편(재작성 수준) 로드맵은 계획서 참조.

## 레이어 개요

| 레이어 | 위치 | 역할 |
| --- | --- | --- |
| frontend | `src/features/`, `src/components/{ui,layout}/`, `src/app/` | 기능 워크스페이스·공용 UI·얇은 라우트 |
| backend | `src/app/api/**/route.ts`, `src/server/` | API 어댑터·HTTP 구현·인증·레이트리밋·캐시 |
| service | `src/services/` (Firestore I/O) + `src/domain/` (순수 비즈니스 로직) | 데이터 접근 + 계산 |
| db | `firestore.rules`, `firestore.indexes.json`, `src/lib/firebase` | 스키마·권한·인덱스 |

## domain 레이어 (순수 로직 — 프레임워크·Firebase 무관, 단위테스트 동반)

이번 작업: [AI 근무표 조정](modules/ai-roster-adjustment.md) v1.1.2 — Gemini 중첩 배열 스키마 400 수정 및 서버 제한 보존.

| 모듈 | 버전 | 담당(대표 파일) | 상태 |
| --- | --- | --- | --- |
| [`domain-schedule`](modules/scheduling.md) | 1.3.0 | `domain/schedule/*` — timeMath, workCalculation, seniorSessions, typeABonusAllocation, overlap, **pairSupport**(2인 동시 지원), monthlyAttribution, monthlyUsage, scheduleMutation, scheduleValidation, scheduleFormValidation, **bulkSchedulePlan**, scheduleExport, scheduleErrorMessage, summaryAggregation, workerMonthStats, workerSuggestion, todoFilters, nextShift, vacantWorker, **availability**, **sessionLength**, **autoRoster{Types,Candidates,Constraints,Plan}** | 운영 |
| `domain-availability` | 1.0.0 | `domain/availability/*` — relativeDate(표현→날짜), parseSchema(모델 출력 계약·검증) | 운영 |
| [`domain-client`](modules/client-limits.md) | 1.2.0 | `domain/client/*` — clientLimits, clientLimitFields, dayActivityExtendedDeduction, carryover, clientMutation, clientEditorForm, clientMonthSummary | 운영 |
| [`domain-payroll`](modules/payroll-reporting.md) | 1.2.0 | `domain/payroll/*` — payroll, payrollCsv, coachPayroll, selfPay, rateSheet, rateTableImport, staffAttendance | 운영 |
| [`domain-voucher`](modules/client-limits.md) | 1.2.0 | `domain/voucher/*` — voucherUsage(`costInVoucher` 포함), voucherPricing, voucherAutoFill, patternDeviation, patternApply, **patternBudgetPlan**, patternHolidayPolicy | 운영 |
| [`domain-coach`](modules/coach-and-data.md) | 1.1.0 | `domain/coach/*` — coachAutoRoster, houseCoachValidation | 운영 |
| `domain-audit` | 1.1.0 | `domain/audit/*` — auditLog(빌더), auditLog.types(액션·페이로드 타입) | 운영 |
| [`domain-access`](modules/access-operations.md) | 1.1.0 | `domain/access/*` — roles, permissions, signup, accountProfile | 운영 |
| `domain-admin` | 1.0.0 | `domain/admin/*` — dataReset(초기화 청크·안전장치), accountConsistency | 운영 |
| `domain-scenario` | 1.0.0 | `domain/scenario/*` — scenarioCalc(스냅샷 재계산), scenarioDiff, **scenarioPromote**(반영 계획 — 바뀐 것만) | 운영 |
| `domain-team` | 1.0.0 | `domain/team/teamConfig.ts` — 팀 목록 검증 | 운영 |
| `domain-service` | 1.0.0 | `domain/service/serviceRegistry.ts` — **서비스 능력표**(휴게 공제·가산 방식·30분 격자·일일 한도·동시 담당·장기요양·바우처·급여). 계산·겹침·바우처·급여가 전부 여기를 본다. import 0개 | 운영 |
| `domain-shared` | 1.3.0 | `domain/shared/*` — dateHelpers, apiErrorStatus, inputLimits, inQueryChunk, **nameSearch**(이름 부분일치 + 초성), **pagination**(목록 페이지 계산), holidayIndex, `csv/`(core·accounts·clients·patterns·schedules·houseCoachRoster) | 운영 |

> 도메인 디렉터리는 **11개**다. `domain`은 React·Firebase·`@/utils`·`@/app`을 import하지 않으며,
> 이 규칙은 `src/architecture/architecture-boundaries.test.ts`가 강제한다.

## service 레이어 (Firestore/Auth 접근)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `data-*` | `services/*.service.ts` — schedule(구독·저장), client-month-schedules(고른 대상자 월 근무 — 신호 도장 비교로 바뀐 대상자만 요청) + client-month-cache(대상자-월 브라우저 캐시: 메모리·IndexedDB, 24시간·300건), schedule-queries(일회성·검증 조회), client-search, directory, todo, pattern, house-coach, holiday, monthly-rate, report, settings, staff-attendance, unit-price, signup, audit-log, firestore-usage, api-client | 유지 |
| `report-cache` | `server/cache/reportCache.ts` — 급여·자부담·근무자월·대상자월 캐시 버전 게이팅, `server/cache/monthlyUsageCache.ts`(현황 이월 월 13건 — 미스 때 바뀐 대상자만 재계산, 재계산은 요청당 예산(대상자-달 80 = 전체 2달분)·순차이고 나머지는 `pendingMonths`), `server/cache/scheduleMonthGate.ts`(조직 월 게이트의 대상자 맵 쓰기·비교), `server/cache/reportCacheStore.ts`(버전 읽기·캐시 쓰기·공휴일 연 색인 조회), `server/cache/singleFlight.ts`(인력·대상자 월 캐시는 키에 읽은 소스 버전을 붙인다), `server/cache/reportSourceQueries.ts`(미스 때 필요한 서비스·근무자·대상자만 읽는 원본 조회 — 인덱스 없으면 폴백), `server/cache/reportCacheFakeDb.ts`(테스트 전용 가짜 Firestore — 두 캐시 테스트가 함께 쓴다) | 운영 |

> `services`는 `@/features`·`@/components`·`@/app`·`@/server`를 import하지 않는다(경계 테스트로 강제).

## backend 레이어 (HTTP 경계)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `api-schedules` `api-clients` `api-todos` `api-patterns` `api-house-coach-*` `api-holidays` `api-unit-prices` `api-monthly-rates` `api-staff-attendance` `api-reports-*` `api-admin-*` `api-signup` `api-setup` `api-account` `api-scenarios` `api-team-config` | `server/routes/**/*.ts`; `app/api/**/route.ts`는 재공개 어댑터 | 이주 완료 |
| `server-schedules` | `server/schedules/scheduleTransaction.ts` — 근무 트랜잭션의 읽기·쓰기 조각(락·스코프 조회·공휴일·형제 가산 쓰기). **읽기가 쓰기보다 앞서야** 하므로 함수 이름(`read*`/`acquire*` vs `apply*`)이 호출 순서를 드러낸다. `server/schedules/scheduleVersions.ts` — 달력 라이브 dirty 신호(원본 쓰기와 같은 transaction) | 운영 |
| `server-directory` | `server/directory/*` — `workerDirectory`·`clientDirectory`(증분 갱신)·`entryMerge`(비운 선택 필드를 명시적 삭제로 — merge 깊은 병합 방어)·`rebuildDerivedDocs`(전체 재작성 = `complete` 표시)·`knownWorkerIds`·`knownClientIds`(조회 id 중 디렉터리에 있는 인력·활성 대상자만 — 없는 id로 캐시 문서를 만들지 않게). 파생 요약의 자가 치유 지점 | 운영 |
| `server-http` | `server/http/{apiErrorResponse,jsonBody}.ts` — 표준 오류·JSON 경계 | 전체 라우트 적용 |
| `server-firebase` | `server/firebase/{admin,firestore}.ts` — Admin SDK 단일 진입점 | 이주 완료 |
| `server-security` | `server/security/rateLimit.ts` | 이주 완료 |
| `server-monitoring` | `server/monitoring/firestoreUsage.ts` — 관리자 홈 "오늘 읽기량" 카드의 Cloud Monitoring 조회(Firestore를 읽지 않는다). 한도 하루 경계·시간대 묶음은 `domain/shared/firestoreQuota.ts` | 신규 운영 |

> `server`는 `@/features`·`@/components`·`@/utils`를 import하지 않는다(`@/utils`에는 localStorage를 쓰는 브라우저 전용 모듈이 있다).

## frontend 레이어 (화면 슬라이스)

| 모듈 | 담당(현 위치) | 상태 |
| --- | --- | --- |
| `feature-app-shell` | `features/app-shell/*` — 역할별 데스크톱 **한 겹** 사이드바(홈·근무표 + 관리 화면 묶음: 사람·근무 기준·정산·시스템, `buildNavigation`), 모바일 앱 바, 인증·로그아웃 경계 | 신규 운영 |
| `feature-access` | `features/access/*` — 로그인·가입·초기 설정·비밀번호 변경·약관 | 이주 완료 |
| `feature-coach` | `features/coach/HouseCoachModal.tsx` — 달력·설정이 공유하는 주거코치 편집 유스케이스 | 이주 완료 |
| `feature-calendar` | `features/calendar/*` — 오케스트레이터(`UnifiedCalendar` 615줄) + 훅 10개(`useCalendarData`·`useCalendarViewModel`·`useCalendarPanels`·`useCalendarFilters`·`useCalendarPreferences`·`useCalendarDrag`·`useCalendarExport`·`useCalendarSelection`·`useMonthDelete`·`useScenarioEditor`/`useScenarioActions`) + 뷰·요약·일괄 패널(`CalendarBulkPanels`)·시나리오 패널(`CalendarScenarioPanels`)·범례(`ServiceLegend`/`WorkerLegend`)·모달(`CalendarEditModals`). 화면 필터는 대상자·지원인력·**바우처** 3축이며 인쇄·CSV·이달 삭제·시나리오 복제·지난달 복사가 같은 값을 본다. **팀**은 축이 아니라 대상자 선택을 채우는 선택기다. 데스크톱 상단은 `이달 채우기 ▾`(일괄 생성 5종)·끌기/범위 선택 토글·인쇄(마지막 형식)·`⋯`(시나리오·이달 삭제)로 나뉜다(`CalendarCommandBar` + `CalendarCommandMenus`). 팀은 대상자 드롭다운 위의 단추. 빈 달 안내(`EmptyMonthBanner`)·날짜 칸 `+`. 홈에서 `?open=add|summary|worker-schedule`로 창을 연 채 시작한다(공개 모듈 `calendarLaunch.ts`). 모바일은 상단을 한 줄로 접고 근무 추가·현황을 `더보기`로 내리며 일괄 작업은 두지 않는다 | 분해 완료 |
| `feature-dashboard` | `features/dashboard/useDashboardOverview.ts` — 구독·권한 범위·운영 집계 + 대시보드 워크스페이스. 관리자 "오늘 읽기량" 카드는 `useFirestoreUsage` + `FirestoreUsageCard.tsx`(진입 1회·새로고침 버튼만 — 포커스 재요청 없음) — 홈이 아니라 관리 › 시스템 › 데이터 `/settings/data`(`DataResetPanel`)에 둔다 | 조회 모델 분리 완료 |
| `feature-help` | `features/help/*` — 사용 설명서 `/help`(`ManualWorkspace`)와 화면 구석의 따라 하기 창(`PracticeCoach`, AppShell 상주). 연습 내용 정본은 `manualLessons.ts`, 진행은 `practiceStore.ts`(localStorage). 근무를 바꾸는 연습은 시나리오 안에서만 | 신규 |
| `feature-settings` | `features/settings/*` — 관리 화면 목록·묶음의 정본(`navigation.ts`)·아이콘·지연 패널 레지스트리·권한 워크스페이스. 화면마다 주소 `/settings/{화면}`(`app/(main)/settings/[tab]`), 두 번째 메뉴 없음 | 라우트 분리 완료 |
| `feature-clients` | `features/settings/components/ClientList.tsx` + `client/`(표시·편집·한도 편집·담당자 선택 `AssignedStaffPicker`) + `useClientCsvImport` | 분해 완료 |
| `feature-accounts` | `features/settings/components/AccountList.tsx` + `account/useAccountManagement.ts` + 행·편집 모달 | 분해 완료 |
| `feature-payroll` `feature-coach-roster` | `features/settings/components/*` | 운영 |
| `ui-primitives` | `components/ui/*` (Button, Modal, Input …) | 유지 (도메인 무관) |
| `view-helpers` | `features/calendar/components/helpers/*`, `features/settings/components/*View.ts` | 이주 완료 |

> **번들 최적화(Phase 4):** `/calendar`(무거운 패널 5종)·`/settings`(탭 패널 11종)를 `next/dynamic`로 지연 로드 → 첫 로드 JS `/settings` 328→253kB, `/calendar` 320→309kB. 활성 화면만 로드.
> **god 컴포넌트 분해 원칙:** 오케스트레이션은 훅, 렌더는 소컴포넌트. 인라인 서브컴포넌트가 이미 있으면 파일 이동(저위험). 툴바처럼 30+ prop pass-through가 되는 추출은 YAGNI로 배제.

### 달력 추가 흐름 (2026-09-30)

- 시나리오: `feature-calendar`가 별도 `/calendar?scenario=…` 창을 열고, `api-scenarios`가 복제 당시 대상자 범위와 원본 근무 목록을 함께 보존한다. 실제 반영 전에는 원본 월 근무 로드와 삭제 대상의 원본 일치 여부를 확인한다.
- 다른 팀 인력 조회: 사회복지사 화면은 기존 `server-directory`의 활성 인력 목록에서 검색하고, 선택한 1명·1개월만 `api-schedules/by-workers`로 읽는다. 기존 `workerMonth` 캐시를 재사용하며 응답에는 대상자 식별자가 없다. 같은 창의 "대상자별 현황" 탭은 `api-schedules/worker-summary`가 `domain/voucher/workerMonthClientSummary`로 집계하며, 담당·팀 밖 대상자는 익명 라벨로만 내보낸다. 같은 응답의 `shiftIds`로 열람 달력이 근무를 대상자별 색(`CLIENT_COLORS`)으로 칠한다.
- 인쇄: `feature-calendar`의 기존 달력형 인쇄에 엑셀식 주간 표를 추가한다. 현재 필터 결과만 사용하며 대상자별 페이지, 인력·서비스별 행으로 분리한다. 인쇄를 위한 추가 데이터 조회는 없다.

## 레이어 간 연결점 (격리 경계)

- frontend → service: `features/*`가 `services/*.service.ts`를 통해서만 Firestore/API에 접근한다.
- backend → domain: `server/routes/*`가 `domain/*`의 순수 계산과 `server/firebase`를 통해 검증·트랜잭션을 수행한다. `app/api`는 메서드만 재공개한다.
- service ↔ domain: `services`는 I/O, `domain`은 계산. `domain`은 Firebase·React를 import하지 않는다(순수).
- 경계 변환 ⚠️: `Client.splitBonusAtMidnight` → 저장 시 `Schedule`에 denormalize (서버 `api-schedules`).
  변환 지점 전체는 `docs/구동흐름도.md` 참조.
- `src/utils`(5개) — `fontScale`·`navigation`·`reportError`·`scheduleHistoryCache`·`subscriptionError`.
  브라우저 전용(localStorage 등)이라 `domain`·`server`에서 import가 금지된다.
- `src/lib`(2개) — `firebase.ts`(웹 SDK 초기화)·`auth-context.tsx`. `features`는 이 둘을 직접
  import하지 않고 `services`를 거친다(경계 테스트로 강제).

## 이주 대응표 (구 → 신)

| (구) 위치 | (신) 위치 |
| --- | --- |
| `utils/{workCalculation,overlap,monthlyAttribution,scheduleMutation,scheduleExport,summaryAggregation,workerSuggestion,todoFilters,scheduleErrorMessage}.ts` | `domain/schedule/` |
| `utils/{clientLimits,carryover,clientMutation}.ts` | `domain/client/` |
| `utils/{payroll,coachPayroll,selfPay,rateSheet,rateTableImport,staffAttendance}.ts` | `domain/payroll/` |
| `utils/{voucherAutoFill,patternDeviation,patternApply}.ts` | `domain/voucher/` |
| `utils/coachAutoRoster.ts` (+ houseCoachRoster.test) | `domain/coach/` |
| `utils/auditLog.ts` | `domain/audit/` |
| `utils/{roles,permissions,signup}.ts` | `domain/access/` |
| `utils/{dateHelpers,csv-parser,apiErrorStatus}.ts` | `domain/shared/` |
| `types/index.ts` (단일 배럴) | `types/{common,user,client,schedule,coach,payroll}.ts` + `index.ts` 배럴 |
| `constants/index.ts` (혼재) | `constants/{services,colors,labels,collections}.ts` + `index.ts` 배럴 |
| 라우트 인라인 순수 헬퍼(`shiftDate`·`validate*Input`·가산 재배분 등) | `domain/{shared,schedule,coach}/*`(+단위 테스트) — Phase 2a |
| `ClientList.tsx`(1270) god | `ClientList.tsx`(414) + `settings/client/*` |
| `AccountList.tsx` god | `features/settings/components/AccountList.tsx` + `account/useAccountManagement.ts` + 행·편집 모달 |
| `UnifiedCalendar.tsx` 인라인 로직 | 오케스트레이터 + `use*` 데이터 훅 + 명령·필터·뷰·요약·일괄 패널 |
| `UnifiedCalendar.tsx` 인라인 범례·안내·시나리오·모달 마운트 | `WorkerLegend`·`DragHintBar`·`CalendarScenarioPanels`·`CalendarEditModals` |
| `(main)/layout.tsx` 인증·내비게이션 셸 | `features/app-shell/{AppShell,navigation}` + 6줄 라우트 layout |
| `(main)/settings/page.tsx`(250) 탭·SVG·동적 패널 | `features/settings/*` 4개 경계 + 5줄 라우트 page |
| `DashboardView.tsx` 구독·집계 로직 | `features/dashboard/useDashboardOverview.ts` 조회 모델 |
| `SummaryPanel.tsx`(695) god | `SummaryPanel.tsx`(25 디스패처) + `calendar/summary/*` |
| (구) 운영 지도 3모듈 | `docs/modules/_archive/` (동결) |

## 테스트 하네스 (회귀 방지선)

| 하네스 | 위치 | 커버 |
| --- | --- | --- |
| 단위(vitest) | `src/**/*.test.ts` + `tests/scripts/**` (89 files / 710 tests, `npm test`) | domain 순수 로직·서비스·훅·아키텍처 경계·배포 점검 스크립트 |
| 규칙(vitest+emulator) | `tests/firestore/firestore.rules.test.ts` (42, `npm run test:rules`) | 역할·문서별 Firestore 읽기/쓰기 권한(주거코치 열람 차단·`scheduleVersions`·파생 요약 포함) |
| 통합(에뮬레이터) | `tests/integration/schedules.route.test.ts` (17, `npm run test:integration`) | schedules POST/DELETE 트랜잭션(생성·수정·겹침·staff범위·삭제·가산캡·자정분할·겸직마커·캐시bump·대상자축 버전과 신호) |
| e2e(에뮬레이터+인증) | `tests/e2e/calendar.emulator.spec.js` (9, `npm run test:e2e:emulator`) | 로그인·달력 렌더/뷰토글·근무 생성/삭제·staff 저장·설정 대상자탭 지연로드 |
| CI | `.github/workflows/ci.yml` | `static`(lint·tsc·vitest·build·diff) + `emulator`(rules·integration·e2e) 2 job |

> 에뮬레이터가 필요한 테스트는 `vitest.emulator.config.ts`로 분리돼 있다 — `npm test`는
> 에뮬레이터 없이 도는 것만 포함한다(설정이 사실을 말하도록).

> 구조 역행은 `src/architecture/architecture-boundaries.test.ts`에서 공용 컴포넌트, domain 순수성, app/API 어댑터, feature I/O와 교차 import 규칙으로 차단한다.
