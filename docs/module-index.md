# 모듈 인덱스

프로젝트: smart-schedule-v2 — 무엇이 언제 바뀌었는지는 `docs/changelog.md`(이 지도는 지금 모양만 적는다).

> vibecoding s09 **이주 모드**로 재편. 이전 운영 워크스트림 지도(release-operations·data-schedule-performance·frontend-quality)는 `docs/modules/_archive/`에 보존한다(역사 승계 — §이주 대응표).
> 이 지도는 **레이어 기반 코드 아키텍처**를 그린다. 전면 개편(재작성 수준) 로드맵은 계획서 참조.

## 레이어 개요

| 레이어 | 위치 | 역할 |
| --- | --- | --- |
| frontend | `src/features/`, `src/components/{ui,layout}/`, `src/app/` | 기능 워크스페이스·공용 UI·얇은 라우트 |
| backend | `src/app/api/**/route.ts`, `src/server/` | API 어댑터·HTTP 구현·인증·레이트리밋·캐시 |
| service | `src/services/` (Firestore I/O) + `src/domain/` (순수 비즈니스 로직) | 데이터 접근 + 계산 |
| db | `firestore.rules`, `firestore.indexes.json`, `src/lib/firestore` | 스키마·권한·인덱스 |
| 배포 설정 | `next.config.js` + `security-headers.js` | 모든 화면·API 응답 보안 헤더(틀 넣기 막기·nosniff·Referrer-Policy·HSTS·Permissions-Policy)와 보고 전용 CSP — 값은 `security-headers.js`, 확인은 smoke:http·`tests/scripts/securityHeaders.test.ts`·에뮬레이터 e2e(B5-018) |
| ops | `scripts/` + `scripts/lib/` | 운영 CLI — 붙을 곳 출력·프로젝트 불일치 중단 `scripts/lib/firebaseTarget.js`, 소유자 전용 쓰기(폴더 0700·파일 0600·덮어쓰기 거부) `scripts/lib/privateFiles.js`, 백업 덤프 `scripts/lib/firestoreExport.js`(파일이 있는 폴더 거부), 마이그레이션 공용 `scripts/lib/migrationRunner.ts`(읽기 가드·근무 갱신과 캐시 게이트를 같은 배치로 `commitScheduleUpdates`(D2-02 — 관리 화면의 '근무 다시 계산'과 같은 `server/schedules/scheduleUpdateBatches.ts`)·변경 전 값 기록 `openMigrationChangeLog`·실행 요약 감사 1건 `recordMigrationAudit` — `tests/scripts/migrationRunner.test.ts`가 모든 `migrate-*`에 강제, B5-021), 재계산 스크립트의 날짜 범위·서비스 인자 `scripts/lib/recalcArgs.ts`(계획 `domain/schedule/scheduleRecalcPlan.ts`·돌봄코치 한도 알림 `domain/schedule/careCoachLimitReport.ts`는 관리 화면 '근무 다시 계산'과 공용), 레거시 폴백 점검 `scripts/lib/legacyDataCheck.ts`(`check:legacy` — 진입 `scripts/check-legacy-data.ts`, 점검 목록·할 일 문구 `scripts/lib/legacyDataCheckList.ts`, 쓰기 없음. count() 점검과 문서를 받는 `--detail`(`--yes` 가드), 옛 사본·쓸 때 검사 전에 저장된 목록 밖 값·역할 모양도 센다, 점검마다 조회·건수·0건이면 지울 곳, 일회성 마이그레이션 보관 근거 `[one-off-migrations]`(네 점검 0건 + 운영자의 `check:roles` '문제 0개'), 끝에 changelog용 증적 한 줄 — 절차는 운영 시나리오 7, Firestore 의미는 에뮬레이터 `tests/integration/legacyDataCheck.emulator.test.ts`) |

## domain 레이어 (순수 로직 — 프레임워크·Firebase 무관, 단위테스트 동반)

| 모듈 | 담당(대표 파일) | 상태 |
| --- | --- | --- |
| [`domain-roster`](modules/ai-roster-adjustment.md) | `domain/roster/*` — **autoRoster{Types,Candidates,Constraints,Plan}**(근무표 자동 생성 — 일일 한도는 인력 축까지, 연간 한도는 서버와 같은 판정), **aiRosterAdjustment**·**rosterInstruction**(AI 조정 지시 검증·적용, Gemini로 보낼 대상자 `rosterClientsToSend` — 2명 이상 고르면 글에 이름이 나온 사람만). 바우처·코치·시나리오·가용성 위에 서는 맨 위 층 | 운영 |
| [`domain-schedule`](modules/scheduling.md) | `domain/schedule/*` — **scheduleWriteCheck**(근무 저장 판정 정본 — 대상자·인력·담당·겹침·2인 지원·일일 한도·연간 한도, 같은 요청을 순서대로. 서버 저장이 첫 소비처), **scheduleSaveValidation**(근무 창·끌기의 저장 판정 — 같은 함수를 화면 데이터로, 서버와 같은 코드·같은 문구, 2인 지원 짝 먼저. 보낼 묶음 `planScheduleSave` → 판정 → 문구 `describeScheduleSave`로 나뉘고, 같은 문구 길로 서버 사전 판정을 받는 `validateScheduleSaveOnServer` — 실패하면 판정 없이 보낸다), **scheduleCheckOutcome**(판정 결과의 화면용 모양 — 서버 사전 판정 응답이자 화면 판정의 중간 결과, 코드·겹친 시각·한도 시간·배정 불가 이유만 싣고 응답을 엄격히 읽는다), **scheduleWriteInput**(화면이 보내는 쓰기 계약 — 새 근무는 2인 표시 없음, 다시 저장은 유지, 서비스 전환은 바꿀 서비스가 2인 지원일 때만), timeMath, workCalculation(계산 핵심 — 휴게·가산·`calcWork`), **workHoursDisplay**(표시 자릿수·계산 라벨), **dailyLimit**(일일 한도 합산 축·넘는지 판정 `findDailyLimitExcess` — 공백 제외, 저장 판정·일괄 경로 공용), seniorSessions, typeABonusAllocation(가산 일 4h 캡 배분·형제 재배분), overlap(`toTimeSlot` 포함 — 공백은 인력 축 예외를 `checkWorkerOverlap` 안에서), **pairSupport**(2인 동시 지원), monthlyAttribution(자정 넘김 근무를 달·날짜로 나누기 — 날짜 범위의 실근무·가산 `getHoursBetweenDates`·`getBonusHoursBetweenDates`), monthlyUsage, scheduleMutation, scheduleValidation, scheduleFormValidation, **bulkSchedulePlan**(일괄 작성·수정 — 근무마다 `checkScheduleWrite`, 일괄 수정은 2인 표시 유지), bulkOperationCost(일괄 예상 읽기·쓰기 — 청크는 대상자 묶음별 또는 날짜순), **bulkSaveOrder**(150건 넘는 새 근무를 보내는 순서 `planChunkedSave` — 대상자 묶음순 후보 `groupedChunkOrder`는 판정에 영향을 주는 두 근무의 앞뒤를 지키고, 서버 읽기가 늘지 않을 때만 고른다. `saveSchedulesBatch`·일괄 패널 안내가 같은 계획을 쓴다), **chunkedSaveCost**(청크마다 서버 읽기·락·커밋 전 쓰기를 저장 트랜잭션 그대로 셈하는 `simulateChunkedSave`), scheduleExport, **scheduleCsv**(근무 CSV 읽기 — 서비스 이름은 능력표 `isServiceName`), scheduleErrorMessage, summaryAggregation, workerMonthStats, workerSuggestion, todoFilters, nextShift, vacantWorker, clientMonthSignal, **scheduleOrder**(근무 기본 순서 — 날짜·시작 시각, 안정 정렬), dailyLimitWarning, **sessionLength**, **weeklyLimit**(주 52시간 상수), **calendarFilter**(화면 필터 3축 술어), **careCoachLimit**(돌봄코치 연간 한도 정본 — 기본 240h·귀속 연도·누계·저장 판정), **scheduleRecalcPlan**(저장된 실근무·가산을 지금 규칙으로 다시 계산한 갱신 계획 `planScheduleRecalc` — 날짜 범위(그 날짜에 걸친 근무)·읽는 여유·서비스 판정 `normalizeRecalcServices`·관리 화면 상한, 관리 화면·재계산·자정 분할 스크립트 공용), careCoachLimitReport(재계산 뒤 돌봄코치 한도 넘침 알림 — 고치지 않는다), scheduleRecalcApi(`POST /api/admin/schedule-recalc` 요청·응답 모양 — 날짜 범위 또는 날짜 목록, 선택 대상자), **scheduleRecalcTargets**(무엇을 바꾼 화면에서 부를 때의 대상 — 날짜 묶기 `recalcRangesForDates`·지난 달 빼기 `splitSettledDates`·대상자 한 명의 범위 `upcomingRecalcRange`·서비스, 설계 E32) | 운영 |
| `domain-availability` | `domain/availability/*` — **availability**(가용성 판정 — "미설정 ≠ 불가"), unavailableBlocks(근무 불가 블록 자리·정렬·날짜 수·이름표 — 관리 화면과 지원인력 홈 공용), relativeDate(표현→날짜), parseSchema(모델 출력 계약·검증 — 사유 상한은 저장·AI·화면이 하나 `MAX_UNAVAILABLE_REASON_LENGTH`(20자 — availability), 저장은 검토 행의 사유 칸 값만 `withReviewedReason`), availabilityRetention(근무 불가 월 문서의 보존 기간 — 그 달 끝 + 1년 `availabilityMonthExpireAt`·지났는지 `isAvailabilityMonthExpired`, 서버 쓰기와 화면 안내 공용, 설계 D8-06) | 운영 |
| [`domain-client`](modules/client-limits.md) | `domain/client/*` — clientLimits, clientLimitFields, **activitySupportFunds**(활동지원 재원 코드표), dayActivityExtendedDeduction, carryover, **activityLimit**(활동지원 유효 월 한도 정본), clientMutation, clientEditorForm, clientMonthSummary, **remainingAsOfYesterday**(오늘 기준 잔액 — 이번 달 배정 − 1일~어제 사용, 근무 시각으로 자르고 잔액을 0에서 멈추지 않는다, 설계 D6-11) | 운영 |
| [`domain-payroll`](modules/payroll-reporting.md) | `domain/payroll/*` — payroll, payrollCsv, coachPayroll, selfPay, rateSheet, rateTableImport, staffAttendance | 운영 |
| [`domain-voucher`](modules/client-limits.md) | `domain/voucher/*` — voucherUsage(`costInVoucher` 포함), voucherAutoFill(초과분 처리에서 2인 동시 지원 근무 제외), patternDeviation, patternApply, **patternBudgetPlan**(돌봄코치 연간 한도는 서버와 같은 판정), patternHolidayPolicy(공휴일 처리 코드표 `PATTERN_HOLIDAY_POLICY_TABLE` — 라벨), **patternCsv**(패턴 CSV 읽기), workerMonthClientSummary | 운영 |
| [`domain-coach`](modules/coach-and-data.md) | `domain/coach/*` — coachAutoRoster, houseCoachValidation, houseCoachWriteCost(한 요청의 커밋 전 쓰기 수·주 락 범위·근무표 가져오기 묶음 — 서버와 같은 식, E9·E39 ⑤) | 운영 |
| `domain-audit` | `domain/audit/*` — auditLog(빌더), auditLog.types(액션·페이로드 타입) | 운영 |
| [`domain-access`](modules/access-operations.md) | `domain/access/*` — roles, permissions(사회복지사의 지운·없는 대상자 쓰기 판정 `staffClientMutationError` — `client-not-found`, 대상자 설정·근무·할 일 공용), signup, accountProfile, recentLogin, sessionEnd(끝난 세션 판정표 — 401·403·웹 SDK 오류 → 만료·사용 중지, 안내 문구), workerDirectory·clientDirectory(파생 요약 문서 형식), **accountCsv**(계정 CSV — 오류 목록은 원래 줄 대신 열 이름으로 읽은 이름·아이디·역할만, 비밀번호 `(가림)`, B5-019) | 운영 |
| `domain-admin` | `domain/admin/*` — dataReset(초기화 청크·안전장치), accountConsistency(Auth·문서 어긋남 보상 — 트랜잭션이 막히면 먼저 바꾼 Auth를 되돌리는 `revertAccountMutation`), retentionCleanup('오래된 기록 정리'의 근무 불가 월 문서 계획·옛 연 단위 이월 캐시 id·요청·응답 모양 — 설계 D8-06) | 운영 |
| `domain-scenario` | `domain/scenario/*` — scenarioCalc(스냅샷 재계산), scenarioDiff, **scenarioPromote**(반영 계획 — 바뀐 것만, 반영 전 배정 확인 `findPromoteAssignmentIssues`) | 운영 |
| `domain-team` | `domain/team/teamConfig.ts` — 팀 목록 검증, 쓸 때 대조(`configuredTeams`·`unlistedTeams` — 대상자·계정의 팀이 목록 안인지, 지금 팀은 유지) | 운영 |
| `domain-service` | `domain/service/serviceRegistry.ts` — **서비스 능력표**(휴게 공제·가산 방식과 순위·30분 격자·일일 한도·동시 담당·장기요양·바우처·급여·회차 단위·연간 한도·확장형·자부담, 표시 칸 약어·색·배지·카드·설명 `serviceDisplay`). 계산·겹침·바우처·급여·화면이 전부 여기를 보고, 이름 대신 술어(`hasAnnualLimit`·`countsSessions`·`isActivityVoucherService` …)로 묻는다 — 새 서비스는 표 한 줄. `voucherPricing.ts`(장기요양 금액 정본 — 등급 목록 `LTC_CLIENT_GRADES`·`LTC_RATE_GRADES`, 단가 조회·금액 가산 배수·`ltcAmountOf`, client·voucher가 함께 쓴다). 다른 domain 디렉터리는 shared(날짜 헬퍼)만 import한다 | 운영 |
| `domain-shared` | `domain/shared/*` — dateHelpers(`weekKey`·`daysInMonth`·`isSundayDate` 포함), **apiErrorCodes**(오류 코드표 정본 — 코드 → 묶음·상태·기본 문구, `ApiErrorCode`, 화면 문구 `apiErrorText`), apiErrorStatus(표에서 상태), inputLimits(비밀번호 길이 `PASSWORD_MIN_LENGTH`·`MAX`, 메모·이름 길이, 기간 연도 `PERIOD_YEAR_MIN`~`MAX` 2020~2100), **rounding**(`round2`·`round1` — 소수 반올림 한 벌), inQueryChunk(서버 `in` 청크 10 `chunkForInQuery`, 브라우저 rules 예산 9 `RULES_CHECKED_IN_CHUNK_SIZE` — B5-024), **batchLimits**(일괄 쓰기 200건·by-clients/by-workers 30명), **documentId**(문서 id 검증), **nameSearch**(이름 부분일치 + 초성), **pagination**(목록 페이지 계산), holidayIndex, firestoreQuota, **personName**(인력·코치 이름은 현재 이름 → 사본 → '이름 없음' — `withCurrentWorkerNames`·`withCurrentCoachNames`, 설계 D3-04), **aiCandidates**(Gemini로 보낼 후보 — 글에 이름이 나온 사람만 `candidatesMentionedIn`, 가명 w1·c1 `aliasCandidates`, 한 줄 이름 `promptSafeName`, 입력창 안내 `AI_SEND_PRIVACY_NOTICE` — B5-010·A5-034·B5-025), `csv/`(core·clients·houseCoachRoster — 근무·패턴 CSV는 서비스 능력표를 읽어 `domain/schedule/scheduleCsv.ts`·`domain/voucher/patternCsv.ts`(shared는 service를 import하지 않는다), 내보내는 글자 칸은 `csvRow`/`csvCell`의 수식 무해화 `csvSafeText` 한 벌, `parseCSV`는 그 `'`를 떼고 계정 CSV만 `keepFormulaGuard`, B5-008) | 운영 |

> 도메인 디렉터리에는 층이 있다(아래 층은 위 층을 import하지 않고, 디렉터리끼리 순환하지 않는다).
> 바닥 shared·service·team·audit → 핵심 schedule·client·availability·access·admin → 응용 voucher·payroll·coach·scenario → 맨 위 roster.
> `domain`은 npm 패키지(React·Next·Firebase·firebase-admin 등)와 `types`·`constants` 밖의 레이어를 import하지 않는다.
> 코드 파일은 층이 정해진 디렉터리 안에만 둔다(`domain/` 바로 아래 파일·배럴 금지 — 층이 없어 규칙을 비껴간다).
> 모두 `src/architecture/architecture-boundaries.test.ts`가 강제한다(`DOMAIN_LAYERS`).

## service 레이어 (Firestore/Auth 접근)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `data-*` | `services/*.service.ts` — schedule(구독·저장 — 150건 넘는 새 근무는 서버 읽기가 늘지 않으면 대상자 묶음별로 보낸다, 화면이 든 기존 근무로 셈한다. 근무 편집 API `ScheduleEditorApi` — 사회복지사의 실제 근무표에는 서버 사전 판정 `serverCheck`(POST /api/schedules/check)가 붙는다), client-month-schedules(고른 대상자 월 근무 — 신호 도장 비교로 바뀐 대상자만 요청) + client-month-cache(대상자-월 브라우저 캐시: 메모리·IndexedDB, 24시간·300건 — 테스트 전용 메모리 IndexedDB `services/fakeClientMonthIndexedDb.ts`로 로그아웃 뒤 그 사람 항목이 디스크에 0건인지 본다, B5-009), schedule-queries(일회성·검증 조회, 지난달 복사 원본은 대상자-월 서버 캐시 `fetchClientMonthSchedulesOnce`, 사회복지사 근무 창이 2인 표시를 붙이거나 뗄 때 저장할 대상자의 그날 ±1일 `fetchSaveClientSchedules`), client-search, directory, client(대상자 구독·쓰기·개요 집계), client-cleanup(대상자 지움의 함께 정리 — 내일부터의 근무·할 일·켜진 패턴 count()와 일반 경로로 끄고 지우기, 설계 D4-01), account-followups(계정 사용 중지·역할 변경 확인 창의 건수 count()와 남은 키 — 상시 근무 불가·연차 부여일수 — 읽기·비우기, 설계 D4-02), worker-directory(인력 요약 1건 — 조각이면 재생성 요청, 관리자만 users 폴백), user(사용자 목록·가입 대기), scheduleRecalc(관리 › 데이터 '근무 다시 계산' 미리 보기·실행 — 고친 근무가 있으면 그 달의 이월 이력 캐시를 지운다), account(계정 관리 API·데이터 초기화), firestore-chunks(`in` 9개씩 나눠 거는 구독 `subscribeInChunks`·조회 `getDocsInChunks`·청크 `chunkForRulesQuery` — rules get() 예산 사용자 1 + 대상자 9 = 쿼리 상한 10회(B5-024). 브라우저 `in` 청크는 모두 여기를 거친다 — 구조 테스트는 화면·서비스가 서버용 청크를 import하는 것만 막고 날 `where(…, "in", …)`은 보지 않는다. 조건은 호출부가 정한다), todo, pattern, house-coach, holiday(공휴일 키는 저장 여부만 `isHolidayApiKeyConfigured` — 브라우저는 `settings/apiConfig`를 읽지 않는다), monthly-rate, report, staff-attendance, unit-price(현황 패널·홈 잔액은 그 해 단가표를 탭 안 공유 구독 하나로 — `subscribeSharedUnitPricesByYear`), **shared-subscription**(같은 키의 실시간 구독을 탭 안에서 하나로 나누고 마지막 화면이 떠난 뒤에도 잠시 남긴다 `createSharedSubscription` — 로그아웃 때 모두 닫는다 `closeSharedSubscriptions`, Firestore를 import하지 않는다), signup, audit-log, firestore-usage, api-client(서버 API를 부르는 유일한 길 — `authedFetch`·`apiSend`·`apiJson<T>`·청크 전송 `sendBatched`, 오류 본문은 `readErrorCode` 하나로 읽어 JSON 아닌 응답에서도 서비스 문구를 지킨다. 끝난 세션(401 만료 — 토큰을 새로 받아 확인한 뒤, 403 `active-user-required`·웹 SDK 토큰 갱신 거부)은 여기서 알아보고 `lib/session-end`로 올린다. services의 직접 `fetch`는 구조 테스트가 막는다) | 유지 |
| `report-cache` | `server/cache/reportCache.ts` — 급여·자부담·근무자월·대상자월 캐시 버전 게이팅(대상자월 문서 모양 `clientMonthCachePayload`·범위 `monthContextRange`·게이트 `monthContextSourceIds`는 저장 트랜잭션의 write-through와 같은 것), `server/cache/monthlyUsageCache.ts`(현황 이월 월 13건 — 미스 때 바뀐 대상자만 재계산, 재계산은 요청당 예산(대상자-달 80 = 전체 2달분)·순차이고 나머지는 `pendingMonths`), `server/cache/scheduleMonthGate.ts`(조직 월 게이트의 대상자 맵 쓰기·비교), `server/cache/reportCacheStore.ts`(버전 읽기·캐시 쓰기·공휴일 연 색인 조회), `server/cache/reportCacheDocs.ts`(캐시·게이트 문서의 저장 모양 — `writeCache`가 받는 타입), `server/cache/singleFlight.ts`(인력·대상자 월 캐시는 키에 읽은 소스 버전을 붙인다), `server/cache/reportSourceQueries.ts`(미스 때 필요한 서비스·근무자·대상자만 읽는 원본 조회 — 인덱스 없으면 폴백), `server/cache/reportCacheFakeDb.ts`(테스트 전용 가짜 Firestore — 두 캐시 테스트가 함께 쓴다) | 운영 |

> `services`는 `domain`·`lib`·`utils`·`types`·`constants`만 import하고 npm 패키지는 `firebase`만 쓴다(레이어 허용표·패키지 정책, 경계 테스트로 강제).

## backend 레이어 (HTTP 경계)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `api-schedules` `api-clients` `api-todos` `api-patterns` `api-house-coach-*` `api-holidays` `api-unit-prices` `api-monthly-rates` `api-staff-attendance` `api-reports-*` `api-admin-*` `api-signup` `api-setup` `api-account` `api-scenarios` `api-team-config` | `server/routes/**/*.ts`; `app/api/**/route.ts`는 재공개 어댑터. 공휴일 키는 저장 여부만 `server/routes/holidays/api-key.ts`(GET /api/holidays/api-key → `{ configured }`, admin — B5-027). AI 두 라우트(`server/routes/ai/parse-availability.ts`·`parse-roster.ts`)는 `aiCandidates`로 줄이고 가명을 되돌린다 — 나가는 프롬프트는 `server/routes/ai/geminiPayload.test.ts`가 본다. '오래된 기록 정리' `server/routes/admin/retention.ts`(POST /api/admin/retention — 미리 보기·실행, 배치 450건씩, 설계 D8-06) | 이주 완료 |
| `server-schedules` | 라우트 `server/routes/schedules.ts`는 단계를 조립만 한다(3-3) — 저장 읽기 `server/schedules/scheduleSaveReads.ts`(`readScheduleSaveContext`)·삭제 읽기 `server/schedules/scheduleDeleteReads.ts`(`readScheduleDeleteContext`)·조립과 쓰기 `server/schedules/scheduleWriteAssembly.ts`(저장 문서·가산 배분·저장/삭제 + 감사 로그). 커밋 전 쓰기 수 식은 POST·DELETE 핸들러에 따로 있다(A3-022). `server/schedules/scheduleTransaction.ts` — 근무 트랜잭션의 읽기·쓰기 조각(락 id `collectScheduleLockIds`·날짜 락 `collectDateLockIds`·락 잡기/풀기 — 주거코치 근무 라우트도 같은 날짜 락 — ·스코프 조회·공휴일·형제 가산 쓰기, 서로 기대지 않는 읽기를 함께 보내는 `readConcurrently` — 3-4 3-c, 저장·삭제 읽기는 의존 단계마다 함께 나가고 락은 검증 조회보다 앞 단계). **읽기가 쓰기보다 앞서야** 하므로 함수 이름(`read*`/`acquire*` vs `apply*`)이 호출 순서를 드러낸다. `server/schedules/scheduleRequestGuards.ts` — 입구 검사(저장 본문 `parseScheduleSaveItems` — 저장과 사전 판정이 같은 것을 쓴다, 배치 크기·기간·트랜잭션 쓰기 상한, 상한 값은 `domain/schedule/scheduleMutation.ts`). **사전 판정** `server/routes/schedules/check.ts`(POST /api/schedules/check — 저장과 같은 인증·본문 검사·읽기(락만 뺀 `readScheduleSaveContext(…, "check")`)·판정을 **읽기 전용 트랜잭션**으로 돌려 화면용 모양만 돌려준다, 쓰기는 자기 레이트리밋 버킷 1건뿐, 항목 10건까지). 항목마다 하는 판정은 `domain/schedule/scheduleWriteCheck.ts`(`checkScheduleWriteBatch`). `server/schedules/scheduleVersions.ts` — 달력 라이브 dirty 신호(원본 쓰기와 같은 transaction). `server/schedules/clientCachePurge.ts` — 대상자 완전 삭제 트랜잭션이 지울 그 대상자의 대상자-월 캐시(`clientId` 조회)·게이트(신호의 달)·신호 참조를 읽는다(설계 D8-06). `server/schedules/scheduleCacheBumps.ts` — 근무를 바꾼 쓰기의 캐시 무효화 계획·실행 한 벌(조직 월 게이트·근무자/대상자 월 게이트·신호, 항목 1개 = 쓰기 1건 — 저장·삭제·마이그레이션이 같은 함수). `server/schedules/scheduleUpdateBatches.ts` — 이미 있는 근무 여러 건의 갱신을 그 캐시 게이트·신호와 같은 배치로 90건씩(D2-02), 읽은 시각 조건(`lastUpdateTime`)이 맞지 않은 배치는 건너뛴 건수로 센다 — '근무 다시 계산'(`server/routes/admin/schedule-recalc.ts`)과 운영 스크립트 공용. `server/schedules/clientMonthWriteThrough.ts` — 저장·삭제 트랜잭션의 대상자-월 캐시 write-through(3-4 3-b ② · 계획 5.5 — 저장·삭제하는 근무와 수정 전 문서의 대상자-월이 8 이하면 캐시·게이트를 마지막에 읽고, 찍힌 값 = 지금 게이트인 캐시만 최종 근무(`committedScheduleStates`)로 고쳐 커밋 뒤 게이트 값으로 찍는다. 없음·낡음·256 KiB 초과·쓰기 몫 부족은 무효화만, 마이그레이션은 무효화만). 테스트 전용: `server/schedules/scheduleRouteFakeDb.ts`(가짜 Firestore — 트랜잭션 읽기 기록·왕복 시계(함께 보낸 읽기는 같은 왕복)·과금 읽기 수·읽기 오류 주입, 커밋 반영 선택), 왕복 계측 `server/schedules/transactionReadRounds.test.ts`(대표 동작의 왕복·락을 쥔 왕복, 읽기 실패 때의 오류가 도착 순서와 무관), `server/schedules/bulkSaveFixture.ts`(일괄 저장 계측용 운영 모양 센터 — 전담·공유·사슬·얽힘·여러 대상자를 다른 날 맡는 인력), 계측 `server/schedules/bulkSaveReads.test.ts`(일괄 1회 읽기·쓰기·삭제·재요청 상한, 고른 순서 ≤ 날짜순, 청크 셈 = 실제 라우트 읽기, 달력이 그 달을 열어 둔 채면 재요청 히트), 단건 저장 끝에서 끝 계측 `server/schedules/saveRefetchReads.test.ts`(트랜잭션 + 저장자 달력 재요청 — 가짜 DB가 캐시 빌더도 받는다), write-through 동일성 `server/schedules/clientMonthWriteThrough.route.test.ts`(무작위 저장·삭제 뒤 빌더 결과 = 원본 재계산), 결과 대조 `server/schedules/bulkSaveOrder.route.test.ts`, 단건 저장 사전 검증 계측 `server/schedules/scheduleCheckReads.test.ts`(사회복지사 담당 15·25·40명), 문구 표 `server/schedules/scheduleCheckMessages.test.ts`(화면 판정 = 서버 사전 판정) | 운영 |
| `server-directory` | `server/directory/*` — `workerDirectory`·`clientDirectory`(증분 갱신)·`entryMerge`(비운 선택 필드를 명시적 삭제로 — merge 깊은 병합 방어)·`rebuildDerivedDocs`(전체 재작성 = `complete` 표시)·`knownWorkerIds`·`knownClientIds`(조회 id 중 디렉터리에 있는 인력·활성 대상자만 — 없는 id로 캐시 문서를 만들지 않게). 파생 요약의 자가 치유 지점 | 운영 |
| `server-access` | `server/access/staffClientScope.ts`(사회복지사가 볼 수 있는 대상자 id — 담당 ∪ 팀) · `server/access/staffWorkerLink.ts`(사회복지사가 그 지원인력과 활성 담당 대상자를 함께 맡는지 — 소속·메모 수정·비밀번호 재설정, 술어는 `staffLinkedToWorker`) · `server/access/activeAdmins.ts`(마지막 활성 관리자 보호 `assertKeepsActiveAdmin` — 계정 사용 중지·관리자 역할 빼기가 대상 문서를 쓰는 같은 트랜잭션에서 남은 활성 관리자를 센다, 동시 요청은 `tests/integration/adminAccounts.route.test.ts`, B5-015·A3-016) | 운영 |
| `server-http` | `server/http/{apiErrorResponse,jsonBody,requestParams,scheduleMutationErrorStatus}.ts` — 표준 오류·JSON 경계·조회 쿼리(`parsePeriod`·`parsePeriodYear`·`parseOptionalMonth`·id 목록 `parseIdList`)·일괄 삭제 id(`parseIdBatch`, 모양만 `parseIdArray`, 중복 거부 `assertUniqueIds` — `/api/schedules` 저장·삭제·주거코치 `deleteIds`)·`/api/schedules` 오류 상태(공용 매핑 + 그 경로 계약만 덮어씀)와 락 경합 `normalizeScheduleMutationError` → `schedule-busy`(409, 공용 매핑 — 주거코치 근무 라우트도 같은 함수) | 전체 라우트 적용 |
| `server-firebase` | `server/firebase/{admin,firestore,readMeter,workloadIdentity}.ts` — Admin SDK 단일 진입점(`readMeter`는 읽기 계측 — 위 `server-monitoring` 줄, `workloadIdentity`는 키 없는 연결 — Vercel OIDC → 워크로드 아이덴티티)(`firebase-admin`은 이 폴더만 import한다 — 경계 테스트). 테스트 전용: `server/firebase/fakeFirebaseAdmin.ts`(라우트 핸들러 테스트의 Firestore·Auth 메모리 대역 — 인증 경계·레이트리밋·감사 빌더는 진짜를 돌리고 SDK만 바꾼다, 아무것도 import하지 않는다) | 이주 완료 |
| `server-security` | `server/security/rateLimit.ts` — 사용자·스코프별 레이트리밋과 창 계산(`consumeScheduleMutationRateLimit`, 순수). 모든 버킷에 TTL 필드 `expireAt`(창 끝 + 하루 `rateLimitBucketExpireAt` — 설계 D8-06) | 이주 완료 |
| `server-monitoring` | `server/monitoring/firestoreUsage.ts` — 관리자 홈 "오늘 읽기량" 카드의 Cloud Monitoring 조회(Firestore를 읽지 않는다). 앱 서비스 계정으로 부르는 공용 `server/monitoring/adminUsage.ts`(인스턴스 1분 캐시를 관리자 카드·계측 카드·일괄 패널의 하루 총량 `server/routes/read-usage.ts`가 나눠 쓴다 — 설계 D7-05). 한도 하루 경계·시간대 묶음·계측 날짜(`quotaDayKey`)는 `domain/shared/firestoreQuota.ts`. **읽기 계측기**(설계 D7-03): 서버 쪽 `server/firebase/readMeter.ts`(Admin SDK 읽기 메서드 다섯을 감싸 핸들러 첫 줄 `meterRoute`의 경로로 센다, 5분마다 `readMeter/{날짜}` 병합), 보고 라우트 `server/routes/read-meter.ts`(토큰만)·카드 라우트 `server/routes/admin/read-meter.ts`, 순수 규칙 `domain/admin/readMeter.ts`(라벨 목록 `BROWSER_METER_LABELS`·보고 읽기·상위 줄·못 센 몫), 브라우저 `services/read-meter.ts`(`listenMetered`)·`services/read-meter-report.ts`(모아 보내기 — 앱 틀이 시작, Firestore를 import하지 않는다) | 신규 운영 |
| `server-ai` | `server/ai/geminiClient.ts` — Gemini REST 호출(키는 서버 전용 `GEMINI_API_KEY`를 헤더로만, 제공자 오류 원문은 돌려주지 않는다 — 구조화 JSON 응답 검사·거부 사유를 코드로). 부르는 곳은 `server/routes/ai/parse-roster.ts`(근무표 조정)·`server/routes/ai/parse-availability.ts`(근무 불가 해석), 보낼 사람 고르기·가명은 `domain/shared/aiCandidates.ts` | 운영 |

> `server`는 `domain`·`types`·`constants`만 import하고 npm 패키지는 `next`·`node:*`·`firebase-admin`만 쓴다 — 브라우저 SDK(`firebase`)·React·`@/lib`·`@/services`·`@/utils`(localStorage를 쓰는 브라우저 전용 모듈)는 들어오지 않는다.

## frontend 레이어 (화면 슬라이스)

| 모듈 | 담당(현 위치) | 상태 |
| --- | --- | --- |
| `feature-app-shell` | `features/app-shell/*` — 역할별 데스크톱 **한 겹** 사이드바(홈·근무표 + 관리 화면 묶음: 사람·근무 기준·정산·시스템, `buildNavigation`), 모바일 하단 탭(`buildBottomTabs` — 같은 정의에서 만들어 `components/layout/BottomTabBar`에 넘긴다)·앱 바, 인증·로그아웃 경계. 로그인 상태를 확정하는 동안은 이 브라우저에 세션이 있을 것 같으면 앱 틀 뼈대(왼쪽 메뉴·머리줄 자리 — 메뉴 항목·이름·하단 탭·본문은 역할을 모르므로 그리지 않는다, U07), 아니면 앱 틀 없는 가운데 준비 표시를 보이고(둘 다 그리고 `SessionHintBoot`의 CSS가 고른다 — 사용자 결정 2026-11-24, 세션 없음이 확인되면 준비 표시로 로그인 화면에) 사용자 문서를 읽을 Firestore를 미리 받는다. 루트 틀 `AppProviders`(루트 레이아웃이 모든 화면을 감싼다 — 로그인 상태 + 로그아웃 정리·구독 실패 토스트·끝난 세션 안내 `sessionEndNotice` 등록) | 신규 운영 |
| `feature-access` | `features/access/*` — 로그인·가입·초기 설정·비밀번호 변경·약관. 로그인·가입·비밀번호 변경은 같은 틀 `features/access/AuthShell.tsx`(카드·로고·바닥 링크 + `AuthField`·`AuthFormError`·`AuthSubmitButton`)을 쓴다 | 이주 완료 |
| `feature-coach` | `features/coach/HouseCoachModal.tsx` — 달력·설정이 공유하는 주거코치 편집 유스케이스 | 이주 완료 |
| `feature-calendar` | `features/calendar/*` — 오케스트레이터(`UnifiedCalendar` 357줄 — 훅을 엮고 배치만) + 훅(데이터 `useCalendarData` — 이월 이력은 공개 훅 `useHistoricalUsage.ts`(홈 잔액과 같은 탭 저장 키), 그 해 단가표는 공개 훅 `useUnitPricesByYear.ts`, 그릴 값 `useCalendarViewModel`, 역할 판정 `useCalendarPermissions`, 누르면 일어나는 일 `useCalendarActions`(창 열기·대상자 안내·시나리오 차단·범위 선택·이달 채우기·`?open=`), 보는 달 `useCalendarMonth`, 창 열림 `useCalendarPanels`, `useCalendarFilters`·`useCalendarPreferences`·`useCalendarDrag`·`useCalendarExport`·`useCalendarSelection`·`useMonthDelete`·`useScenarioEditor`/`useScenarioActions`, 일괄 패널 적용 전 안내 `useChunkedSavePlan` — 보낼 순서·쓰기 상한 청크를 서비스와 같은 계획으로, 같은 계획의 서버 읽기 + 오늘 쓴 읽기가 하루 한도를 넘을 것 같으면 '여러 날에'(`BulkSaveNotices` — D7-05), 실행 취소 `useUndoStack` — 근무 창·할 일 창의 수정과 끌기 이동·복사) + 바로 쓰는 패널의 머리 한 줄·끝 안내의 '방금 만든 N건 지우기'(`justCreatedSchedules` — 서버가 준 새 id만, 설계 D9-02) + 뷰(`CalendarViews` — 그릴 값·핸들러를 묶음으로. 월 칸 `CalendarCell`은 memo이고 끄는 동안의 dnd-kit 문맥은 놓을 칸 껍데기 `CellDropZone`·카드 감싸개만 듣는다 — 카드는 memo된 항목이 선택·조정 여부를 원시값으로 받는다. 센서 설정은 모듈 상수(U04 — 렌더마다 새 객체면 근무표가 다시 그려질 때마다 달력 전체가 다시 그려졌다). 표 보기 `MatrixView`는 축·빈 상태만, 표는 `MatrixTable` — 보이는 줄만 그리고(`useMatrixRowWindow` + 셈 `helpers/matrixRowWindow.ts`) 머리칸 최소 너비는 모든 줄로(`helpers/matrix.ts`의 `matrixColumnText`))·요약·일괄 패널(`CalendarBulkPanels`)·시나리오 패널(`CalendarScenarioPanels`)·떠 있는 창(`CalendarOverlays` — 도움말·다른 팀 근무표·날짜 칸 메뉴·편집 창·끌기 미리보기)·범례(`ServiceLegend`/`WorkerLegend`)·모달(`CalendarEditModals` — 근무 창 `modals/ScheduleModal`은 훅을 엮기만 한다: 입력·오류 `useScheduleForm`, 계산 미리보기 `useScheduleCalcPreview`, 저장 흐름 `useScheduleSave`(판정은 끌기와 같은 `validateScheduleSave` — 사회복지사는 같은 판정을 서버 사전 판정으로 받고(넓은 검증 조회 없음, 실패하면 판정 없이 저장으로), 시나리오(`api.target`)만 배정할 수 없는 인력을 경고로), 삭제·되돌리기 `useScheduleDelete`, 자동 추천 `useWorkerSuggestion`). 화면 필터는 대상자·지원인력·**서비스** 3축이며 화면 목록(인쇄·CSV)·이달 삭제·지난달 복사가 같은 술어(`domain/schedule/calendarFilter.ts`의 `matchesCalendarFilter`)를 쓴다 — 시나리오 복제는 대상자 축만(반영이 대상자-월 전체를 대체한다). **팀**은 축이 아니라 대상자 선택을 채우는 선택기다. 데스크톱 상단은 `이달 채우기 ▾`(일괄 생성 5종)·끌기/범위 선택 토글·인쇄(마지막 형식)·`⋯`(시나리오·이달 삭제)로 나뉜다(`CalendarCommandBar` + `CalendarCommandMenus`). 팀은 대상자 드롭다운 위의 단추. 빈 달 안내(`EmptyMonthBanner`)·날짜 칸 `+`. 홈에서 `?open=add|summary|worker-schedule`로 창을 연 채 시작한다(공개 모듈 `calendarLaunch.ts`). 모바일은 상단을 한 줄로 접고 근무 추가·현황을 `더보기`로 내리며 일괄 작업은 두지 않는다 | 분해 완료 |
| `feature-dashboard` | `features/dashboard/useDashboardOverview.ts` — 구독·권한 범위·운영 집계 + 대시보드 워크스페이스. 사회복지사 홈의 대상자 카드 '오늘 기준 잔액'은 `useVoucherBalances.ts`(근무 범위를 그달 1일부터 받아 대상자-월 캐시와 같은 달을 쓰고, 이월 이력·단가표는 근무표 공개 훅과 나눠 쓴다 — 더하는 읽기는 공휴일 색인 1건, 설계 D6-11). 홈 검색은 근무표 주소를 `calendarHref`로 만든다. 지원인력 '내 근무 불가' `components/MyAvailabilityCard.tsx`는 창을 열 때만 `GET /api/worker-availability/mine`을 부르고 읽기만 한다(블록 이름표는 `domain/availability/unavailableBlocks.ts` — 관리 화면과 한 벌) | 조회 모델 분리 완료 |
| `feature-help` | `features/help/*` — 사용 설명서 `/help`(`ManualWorkspace`)와 화면 구석의 따라 하기 창(`PracticeCoach`, AppShell 상주). 연습 내용 정본은 `manualLessons.ts`, 진행은 `practiceStore.ts`(localStorage). 근무를 바꾸는 연습은 시나리오 안에서만 | 신규 |
| `feature-settings` | `features/settings/*` — 관리 화면 목록·묶음의 정본(`navigation.ts`)·아이콘·지연 패널 레지스트리·권한 워크스페이스. 화면마다 주소 `/settings/{화면}`(`app/(main)/settings/[tab]`), 두 번째 메뉴 없음. 관리자 "오늘 읽기량" 카드는 `components/FirestoreUsageCard.tsx` + `hooks/useFirestoreUsage.ts`(진입 1회·새로고침 버튼만 — 포커스 재요청 없음)로 관리 › 시스템 › 데이터 `/settings/data`(`DataResetPanel`)에 둔다. 같은 화면이 '읽기 나눠 보기'(`components/ReadMeterCard.tsx` — 누를 때만 `GET /api/admin/read-meter`, D7-03)·'근무 다시 계산'(`components/ScheduleRecalcCard.tsx` + `hooks/useScheduleRecalc.ts` — 날짜·서비스 → 미리 보기 → 실행, D10-07 — 공휴일·자정 분할을 바꾼 화면의 '영향 받는 근무' 칸 `components/ScheduleRecalcNotice.tsx` + `hooks/useRecalcNotice.ts`가 같은 API를 부른다: 공휴일 `components/HolidayRecalcNotice.tsx`, 대상자 `components/client/ClientSplitRecalcNotice.tsx`, 설계 E32)·'계정 점검'(`components/AccountCheckCard.tsx` — 누를 때만 `GET /api/admin/accounts`, D9-04)·'오래된 기록 정리'(`components/RetentionCleanupCard.tsx` — 세어 보기 → 정리하기, `POST /api/admin/retention`, D8-06)과 초기화 상태(진행 중·멈춤·실패 — '이어서 초기화')를 `components/DataResetStatus.tsx`로 보인다(열 때·보낸 뒤 1읽기, E19). 공휴일 관리의 키 칸 `components/HolidayApiKeySection.tsx`는 키 원문 없이 저장 여부만 보이고 새 키를 넣을 때만 쓴다(B5-027). 근무 불가 화면 `components/WorkerAvailabilityPanel.tsx`는 엮기만 한다 — 데이터·저장 `components/availability/useAvailabilityMonth.ts`, '이달 한눈에' `components/availability/AvailabilityOverview.tsx`, '한 사람씩' `components/availability/PersonAvailabilityView.tsx`(날짜 칸·목록 `UnavailableDaysEditor.tsx`, 상시 `WeeklyAvailabilitySection.tsx`), 표시 계산 `components/availability/availabilityView.ts`. 근무 불가 붙여넣기 `components/AvailabilityPasteBox.tsx`는 보내기 전에 전송 안내를 보이고 검토 행마다 고칠 수 있는 '사유' 칸을 둔다(그 값만 저장 — B5-010) | 라우트 분리 완료 |
| `feature-clients` | `features/settings/components/ClientList.tsx` + `client/`(표시·편집·한도 편집 — 활동지원 칸 `ActivityVoucherSection.tsx`·숫자 칸 `limitInputs.tsx` — ·담당자 선택 `AssigneePicker`) + `useClientCsvImport`. 편집 폼 상태는 `client/useClientEditorForm.ts` 하나이고, 문서 → 입력 초기값·저장 규칙(빈 칸 = 삭제)은 `domain/client/clientEditorForm.ts`(`clientEditorFieldsFromClient`·`buildClientEditorUpdate`) | 분해 완료 |
| `feature-accounts` | `features/settings/components/AccountList.tsx`(구역을 엮기만) + 상태·동작 `account/useAccountManagement.ts` + 구역 `account/{AddAccountForm,AccountFilters,PendingSignupList,AccountRow,ResetPasswordDialog,EditAccountModal,AccountClientsPicker}.tsx`(새 계정 폼·검색과 역할 필터·가입 승인 대기·목록 한 행·비밀번호 재설정 창·계정 수정 창·그 창의 담당 대상자 목록). 사용 중지·다시 켜기·역할 변경 확인(설계 D4-02)은 `account/useAccountChanges.ts` + 창 `account/AccountChangeConfirm.tsx` + 문장 `account/accountChange.ts`. 가입 승인 대기는 전체 계정을 받아 신청 시각(날짜·시각)과 같은 이름(띄어쓰기 무시)의 다른 계정·상태를 보인다(B5-015). 사용 중지·승인 오류는 새 코드(`cannot-deactivate-self`·`cannot-remove-last-admin`·`signup-not-pending`)를 우리말로 | 분해 완료 |
| `feature-payroll` `feature-coach-roster` | `features/settings/components/*` — 급여 화면 `PayrollPanel`은 엮기만 하고 표 셋(급여 표 = 인력 × 급여 종류·주거코치 월급여·상세 기록)은 `PayrollTables.tsx`, 금액은 모두 `domain/payroll/payroll.ts`의 `applyPayrollRates` 하나(설계 D6-09). 단가표 편집 동작은 `useRateTableEditor.ts`, 근태의 연차 부여 칸은 `StaffLeaveEntitlementField.tsx`, 지난 달 알림 문구는 `pastMonthsNotice.ts`(설계 D6-02). 주거코치 근무표 `HouseCoachRosterPanel`은 엮기만 한다: 보는 달·구독·칸 메뉴 상태·칸 지정 저장과 삭제 `coach/useHouseCoachRoster.ts`, "행=코치, 열=날짜" 표 `coach/RosterGrid.tsx`, 칸 메뉴 `coach/RosterCellMenu.tsx`, 근무 코드·코치 급여 파라미터 `coach/ConfigEditor.tsx`(급여 파라미터는 관리자만 읽는 `settings/houseCoachPayroll` — 급여 화면과 함께 `hooks/useCoachPayroll.ts`로 받는다, 설계 D3-06). 관리 화면 공용 조각은 이 슬라이스 안에 둔다: 'CSV 일괄 등록' 블록 `CsvImportSection.tsx`(계정·대상자·패턴), 달 이동 `MonthNav.tsx`(급여·자부담·주거코치 근무표), 명세서 머리줄·실패 띠 `ReportStatus.tsx`(`MonthlyReportHeader`), 이름 검색 칸 `SearchField.tsx`(계정·대상자 목록·담당자 선택기·계정 수정 창) | 운영 |
| `ui-primitives` | `components/ui/*` (Button, Modal, Input …) — 두 슬라이스 이상이 쓰는 UI 한 벌: "?" 도움말 `InfoTip`(용어집 항목·자유 문구 — 예전 HelpTip), 바깥 누름(마우스·터치 — iPhone 바깥 탭, 2026-11-18)·Esc 닫기 `useDismissable.ts`(Esc만 옵션), 화면을 덮는 창의 처음 포커스·Tab 가둠·닫을 때 복귀·뒤 화면 스크롤 잠금 `useModalDialog.ts`(`Modal`이 쓰고, 직접 그린 창도 붙인다), 드로어 배경 `PanelBackdrop`, 칩 입력 `ChipListInput`. 값은 props로만 받는다. 문자열 내려받기는 `utils/downloadTextFile.ts`, 요일 라벨은 `constants`의 `WEEKDAY_LABELS` | 유지 (도메인 무관) |
| `view-helpers` | `features/calendar/components/helpers/*`, `features/settings/components/*View.ts` | 이주 완료 |

> **번들 최적화(Phase 4):** `/calendar`(무거운 패널 5종)·`/settings`(탭 패널 11종)를 `next/dynamic`로 지연 로드 → 첫 로드 JS `/settings` 328→253kB, `/calendar` 320→309kB. 활성 화면만 로드.
> **god 컴포넌트 분해 원칙:** 오케스트레이션은 훅, 렌더는 소컴포넌트. 인라인 서브컴포넌트가 이미 있으면 파일 이동(저위험). 툴바처럼 30+ prop pass-through가 되는 추출은 YAGNI로 배제.

### 달력 추가 흐름 (2026-09-30)

- 시나리오: `feature-calendar`가 별도 `/calendar?scenario=…` 창을 열고, `api-scenarios`가 복제 당시 대상자 범위와 원본 근무 목록을 함께 보존한다. 실제 반영 전에는 원본 월 근무 로드와 삭제 대상의 원본 일치 여부를 확인한다.
- 다른 팀 인력 조회: 사회복지사 화면은 기존 `server-directory`의 활성 인력 목록에서 검색하고, 선택한 1명·1개월만 `api-schedules/by-workers`로 읽는다. 기존 `workerMonth` 캐시를 재사용하며 응답에는 대상자 식별자가 없다. 같은 창의 "대상자별 현황" 탭은 `api-schedules/worker-summary`가 `domain/voucher/workerMonthClientSummary`로 집계하며, 담당·팀 밖 대상자는 익명 라벨로만 내보낸다. 같은 응답의 `shiftIds`로 열람 달력이 근무를 대상자별 색(`CLIENT_COLORS` — `helpers/clientColors.ts`, 할 일 카드와 같은 팔레트)으로 칠한다.
- 인쇄: `feature-calendar`의 기존 달력형 인쇄에 엑셀식 주간 표를 추가한다. 현재 필터 결과만 사용하며 대상자별 페이지, 인력·서비스별 행으로 분리한다. 인쇄를 위한 추가 데이터 조회는 없다.

## 레이어 간 연결점 (격리 경계)

- frontend → service: `features/*`가 `services/*.service.ts`를 통해서만 Firestore/API에 접근한다.
- backend → domain: `server/routes/*`가 `domain/*`의 순수 계산과 `server/firebase`를 통해 검증·트랜잭션을 수행한다. `app/api`는 메서드만 재공개한다.
- service ↔ domain: `services`는 I/O, `domain`은 계산. `domain`은 Firebase·React를 import하지 않는다(순수).
- 경계 변환 ⚠️: `Client.splitBonusAtMidnight` → 저장 시 `Schedule`에 denormalize (서버 `api-schedules`).
  변환 지점 전체는 `docs/구동흐름도.md` 참조.
- `src/utils`(5개) — `fontScale`·`operationError`·`reportError`·`scheduleHistoryCache`·`subscriptionError`.
  브라우저 전용(localStorage 등)이라 `domain`·`server`에서 import가 금지된다. npm 패키지를 쓰지 않는다 —
  `subscriptionError`는 구독 실패를 올리기만 하고, 토스트는 화면이 `onSubscriptionError`로 등록한다
  (`features/app-shell/subscriptionErrorToast.ts`, A4-024).
- `src/lib`(5개) — `firebase.ts`(웹 앱·**Auth만**)·`firestore.ts`(Firestore 인스턴스·영속 캐시 비우기·사용자 문서 1건 읽기 —
  서비스가 정적으로 싣는다)·`auth-context.tsx`·`session-end.ts`(끝난 세션을 화면으로 올리는 통로 — services·auth-context가
  올리고 `AppProviders`가 `onSessionEnded`로 받는다, lib은 utils를 못 읽어 여기 둔다. 정말 끝났는지 토큰을 새로 받아 보는 `probeSessionEnd`도 여기)·
  `session-hint.ts`(이 브라우저에 세션이 있을 것 같다는 localStorage 표시 — `auth-context`가 남기고 지우며, 루트 레이아웃의 부트 스크립트·CSS
  `features/app-shell/SessionHintBoot.tsx`가 첫 페인트 전에 `<html data-session-hint>`로 옮겨 앱 틀의 첫 그림을 고른다, 사용자 결정 2026-11-24). `features`는 `auth-context`(`useAuth`·`endSession`·`preloadFirestore`)·`session-end`·`session-hint`만 쓰고
  `lib/firebase`·`lib/firestore`는 `services`를 거친다(경계 테스트로 강제). ⚠️ `auth-context`는 루트 틀이 모든 화면에서 읽으므로
  Firestore를 사용자 문서를 읽을 때 `import()`로 부른다(U01 — 로그인·가입·약관·설명서 첫 로드 ≈100kB 감소). 조각을 받지 못하면 다음에
  다시 받고 로그아웃·세션 끝내기는 끝까지 간다(`src/lib/auth-context.lazyFirestoreFailure.test.tsx`). 루트 틀·가벼운 화면의
  정적 import 그래프에 `lib/firestore`·`firebase/firestore`가 없는지는 `src/architecture/initial-load.test.ts`가 막는다. 로그아웃 때 지울 브라우저 데이터는 `auth-context`의
  `registerLogoutCleanup`으로 등록한다 — 대상자-월 캐시 정리는 루트 레이아웃이 늘 읽는 `features/app-shell/AppProviders.tsx`가
  등록한다(로그인 화면 포함 모든 화면, A4-006·A4-024). 루트 레이아웃이 `AppProviders`로 children을 감싸고, `AuthProvider`는
  `AppProviders`만 쓰며, `<html>`을 그리는 루트 레이아웃이 `app/layout.tsx` 하나임을 구조 테스트가 고정한다(app은 lib을 직접
  import하지 않는다). 레이어 역방향 예외는 0건이다.
- 레이어 허용표(정본은 구조 테스트의 `LAYER_IMPORTS`): app → features·server, features → components·services·domain·lib·utils,
  components → domain·utils, services → domain·lib·utils, lib·utils·server → domain, domain → types·constants(모두 types·constants 포함).
- features 슬라이스 방향(`SLICE_DEPENDENCIES`): app-shell → help·settings, calendar → coach·settings, dashboard → calendar·settings,
  help → calendar·settings, settings → coach. 상대 슬라이스의 루트 파일만 가져간다.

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
| `AccountList.tsx` 인라인 폼·필터·승인 대기·비밀번호 재설정 창(2026-11 3-3, 384 → 195줄) | `account/{AddAccountForm,AccountFilters,PendingSignupList,ResetPasswordDialog}.tsx` |
| `HouseCoachRosterPanel.tsx` 데이터·그리드·칸 메뉴(2026-11 3-3, 436 → 141줄) | `settings/components/coach/{useHouseCoachRoster.ts,RosterGrid.tsx,RosterCellMenu.tsx}` |
| `UnifiedCalendar.tsx` 인라인 로직 | 오케스트레이터 + `use*` 데이터 훅 + 명령·필터·뷰·요약·일괄 패널 |
| `UnifiedCalendar.tsx` 인라인 범례·안내·시나리오·모달 마운트 | `WorkerLegend`·`DragHintBar`·`CalendarScenarioPanels`·`CalendarEditModals` |
| `UnifiedCalendar.tsx` 역할 판정·핸들러·떠 있는 창(2026-11 3-3, 621 → 357줄) | `useCalendarPermissions`·`useCalendarActions`·`useCalendarMonth`·`CalendarOverlays` |
| `(main)/layout.tsx` 인증·내비게이션 셸 | `features/app-shell/{AppShell,navigation}` + 6줄 라우트 layout |
| `domain/schedule/{autoRosterTypes,autoRosterCandidates,autoRosterConstraints,autoRosterPlan,aiRosterAdjustment,rosterInstruction}.ts` | `domain/roster/` (2026-11 2-8) |
| `domain/schedule/availability.ts` | `domain/availability/availability.ts` (2026-11 2-8) |
| `domain/voucher/voucherPricing.ts` | `domain/service/voucherPricing.ts` (2026-11 2-8) |
| `domain/shared/csv/accounts.ts` | `domain/access/accountCsv.ts` (2026-11 2-8) |
| `domain/schedule/scheduleMutation.ts`의 문서 id 검증 | `domain/shared/documentId.ts` (2026-11 2-8) |
| `domain/schedule/scheduleMutation.ts`의 서버 전용 판정(배치·기간·쓰기 상한 검사, 대상자 활성, 락 id, 레이트리밋 창, 오류 → HTTP 상태) | `server/schedules/{scheduleRequestGuards,scheduleTransaction}.ts`·`server/security/rateLimit.ts`·`server/http/scheduleMutationErrorStatus.ts` (2026-11 3-1) |
| `server/routes/schedules.ts`(410줄)의 읽기·문서 조립·가산 배분·저장/삭제 쓰기 | `server/schedules/{scheduleSaveReads,scheduleDeleteReads,scheduleWriteAssembly}.ts` — 라우트는 176줄(POST 82줄) (2026-11 3-3) |
| `server/routes/schedules.ts` POST의 항목 판정 루프(대상자·인력·담당·겹침·2인 지원·일일 한도·연간 한도, 풀 갱신) + `server/schedules/scheduleRequestGuards.ts`의 `isSchedulableClient` | `domain/schedule/scheduleWriteCheck.ts`(`checkScheduleWrite`·`checkScheduleWriteBatch`·`isSchedulableClient`) (2026-11 3-2) |
| `features/calendar/modals/ScheduleModal.tsx`의 저장 흐름(`runSaveFlow` 190줄) + `useCalendarDrag`의 겹침·일일·연간 한도 사본 | `domain/schedule/scheduleSaveValidation.ts`(`validateScheduleSave` — `checkScheduleWriteBatch` 위) + `features/calendar/modals/useScheduleSave.ts` (2026-11 3-2) |
| `features/calendar/modals/ScheduleModal.tsx`(304줄)의 입력 상태·계산 미리보기·삭제와 되돌리기·자동 추천 | `features/calendar/modals/{useScheduleForm,useScheduleCalcPreview,useScheduleDelete,useWorkerSuggestion}` — 근무 창은 114줄(훅을 엮어 `ScheduleForm`에 넘기기만) (2026-11 3-3) |
| 일괄 경로의 하드 일일 한도 사전 검사 사본(일괄 작성·패턴·바우처 채우기·자동 생성·지난달 복사·CSV) | `domain/schedule/dailyLimit.ts`(`findDailyLimitExcess`) (2026-11 3-2) |
| `domain/schedule/bulkSchedulePlan.ts`의 자체 판정(`findSkipReason` — 겹침·시니어 한도, 2인 표시 없는 슬롯) | `domain/schedule/scheduleWriteCheck.ts`(`checkScheduleWrite` — 근무마다) (2026-11 3-2) |
| 지난달 복사·패턴 적용·CSV 가져오기가 만들던 `Omit<Schedule, "id">` 저장 입력 | `domain/schedule/scheduleWriteInput.ts`(`newScheduleWriteInput`) (2026-11 3-2) |
| `domain/coach/coachAutoRoster.ts`의 `weekKey` | `domain/shared/dateHelpers.ts` (2026-11 2-8) |
| `domain/shared/csv/{schedules,patterns}.ts` | `domain/schedule/scheduleCsv.ts`·`domain/voucher/patternCsv.ts` (2026-12 U11 — 서비스 능력표를 읽는다) |
| `constants/{services,colors}.ts`·`constants/glossary.ts`의 서비스 설명 | `domain/service/serviceRegistry.ts`의 `display` 칸·`serviceDisplay` (2026-12 U11) |
| 역할·근태·주거코치 하루 유형·공휴일 처리·건너뜀 이유의 라벨 사본 | 코드표 하나씩 — `ROLE_TABLE`(`domain/access/roles.ts`)·`STAFF_ATTENDANCE_TYPE_TABLE`(`domain/payroll/staffAttendance.ts`)·`HOUSE_COACH_DAY_TYPE_TABLE`(`constants/labels.ts`)·`PATTERN_HOLIDAY_POLICY_TABLE`·`SKIP_REASON_LABELS` (2026-12 U11) |
| `features/dashboard/{FirestoreUsageCard,useFirestoreUsage}` | `features/settings/{components,hooks}/` (2026-11 2-8) |
| `domain/service/careCoachLimit.ts` + `scheduleMutation`의 연간 한도·귀속 연도·누계 + `client/carryover`의 `calcCareCoachAnnualStats` | `domain/schedule/careCoachLimit.ts` (2026-11 3-1) |
| `domain/schedule/workCalculation.ts`의 `ltcVisitSurchargeFactor` + 인라인 장기요양 금액식 4곳 | `domain/service/voucherPricing.ts`(`ltcAmountOf`) (2026-11 3-1) |
| `domain/schedule/workCalculation.ts`의 가산 일 4h 캡 배분(`allocateTypeADayBonusMinutes`·`allocatedOrUncappedTypeABonusMinutes`·`applyTypeADayBonusContext`) / 일일 한도 축(`matchesDailyLimitScope`) / 표시(`getCalendarDisplay*`·`roundHoursToOneDecimal`·라벨) / 30분 격자 반올림 | `domain/schedule/typeABonusAllocation.ts` / `domain/schedule/dailyLimit.ts` / `domain/schedule/workHoursDisplay.ts` / `domain/shared/rounding.ts`(`roundMinutesToHalfHour`) (2026-11 3-1) |
| `workCalculation`이 다시 내보내던 `isTypeABonusService`·`getDailyLimitHours`·`isDailyLimitHard` | `domain/service/serviceRegistry.ts`에서 바로 (2026-11 3-1) |
| `domain/schedule/timeMath.ts`의 `isSundayDate` | `domain/shared/dateHelpers.ts` (2026-11 3-1) |
| `voucherUsage`·`clientMonthSummary`의 활동지원 유효 한도식 | `domain/client/activityLimit.ts`(`computeActivityLimitParts`) (2026-11 3-1) |
| 화면 인라인 담당 필터 8곳·가시 근무 필터 2곳 | `domain/access/permissions.ts`(`getAssignableClients`·`getAssignableWorkers`·`filterSchedulesForUser`) (2026-11 3-1) |
| 뷰모델·이달 삭제·지난달 복사의 화면 필터 식 | `domain/schedule/calendarFilter.ts`(`matchesCalendarFilter`) (2026-11 3-1) |
| `services/settings.service.ts` | `services/{client,worker-directory,user,account}.service.ts` (2026-11 3-1) |
| `services/schedule-queries.service.ts`의 `sortSchedules`·`previousDate`·`nextDate`, 서비스 2곳의 `isWorkerScoped` | `domain/schedule/scheduleOrder.ts` · `domain/shared/dateHelpers.ts`의 `shiftDate` · `domain/access/roles.ts`의 `isWorkerOnlyUser` (2026-11 3-1) |
| 근무·할 일·패턴·주거코치 근무 서비스의 `in` 청크 루프 6벌 | `services/firestore-chunks.ts`(`subscribeInChunks`·`getDocsInChunks`) (2026-11 3-1) |
| `components/ui/HelpTip.tsx` | `components/ui/InfoTip.tsx`의 `text`·`label` (2026-11 3-1) |
| `cards/TodoCard.tsx`의 `CLIENT_COLORS`·`buildTodoClientColorMap`, 할 일·인력색 해시 2벌 | `features/calendar/components/helpers/clientColors.ts` · `helpers/stringHash.ts` (2026-11 3-1) |
| `ClientInlineEditor`의 useState 약 20개(값·세터 29개 props) | `client/useClientEditorForm.ts` + `domain/client/clientEditorForm.ts`의 `clientEditorFieldsFromClient` (2026-11 3-1) |
| `utils/navigation.ts`(모바일 하단 탭) | `features/app-shell/navigation.ts`의 `buildBottomTabs` (2026-11 2-8) |
| `(main)/settings/page.tsx`(250) 탭·SVG·동적 패널 | `features/settings/*` 4개 경계 + 5줄 라우트 page |
| `DashboardView.tsx` 구독·집계 로직 | `features/dashboard/useDashboardOverview.ts` 조회 모델 |
| `SummaryPanel.tsx`(695) god | `SummaryPanel.tsx`(25 디스패처) + `calendar/summary/*` |
| (구) 운영 지도 3모듈 | `docs/modules/_archive/` (동결) |

## 테스트 하네스 (회귀 방지선)

| 하네스 | 위치 | 커버 |
| --- | --- | --- |
| 단위(vitest) | `src/**/*.test.ts` + `tests/scripts/**` (`npm test`) | domain 순수 로직·서비스·훅·라우트 핸들러·아키텍처 경계·배포 점검 스크립트(보안 헤더 `securityHeaders`·비밀 파일 무시 `secretFilesIgnored` — 저장소 `.gitignore`만으로 판정·붙을 곳 `firebaseTarget`·백업 `firestoreExport`·마이그레이션 기록 `migrationRunner`·레거시 점검 `legacyDataCheck`(가짜 DB — 옛 모양 = 전체 − 현행, `--detail` 가드, 보관 판정)·readiness) |
| 라우트 인가 행렬(vitest) | `src/server/routes/{readRoutes,mutationRoutes,editRoutes,accountRoutes}.access.test.ts` | 조회 라우트·쓰기 라우트·편집 메서드·계정 라우트를 **실제 인증 경계**(`requireActiveUser`·`requireAdmin`·`requireScheduleEditor`)로 — 역할(겸직, 쓰기·편집·계정 행렬은 편집 역할이 뒤에 있는 순서까지) × 인증 상태(토큰 없음·폐기·사용 중지·역할 없음·임시 비밀번호·점검) × 토큰 폐기 확인 여부. 거부는 라우트 코드이고 데이터 읽기·쓰기 0. Admin SDK는 가짜 — 조회·쓰기 행렬은 파일 안 대역(조회 행렬은 캐시·담당 범위·레이트리밋·요약 재생성·모니터링도, 쓰기 행렬은 레이트리밋도 대역), 편집·계정 행렬과 3-5 ② 핸들러 테스트는 공용 `src/server/firebase/fakeFirebaseAdmin.ts`(트랜잭션·배치 원자성·merge·커밋/Auth 실패 주입 — 레이트리밋·감사 빌더는 진짜) |
| 규칙(vitest+emulator) | `tests/firestore/firestore.rules.test.ts` (`npm run test:rules`) | 역할·문서별 Firestore 읽기/쓰기 권한(주거코치 열람 차단·`scheduleVersions`·파생 요약·관리자도 못 읽는 `settings/apiConfig` 포함). 에뮬레이터는 쿼리의 rules 접근 호출을 20회까지 통과시켜 운영 상한(10회)을 드러내지 못한다 — 브라우저 `in` 청크 9는 산술·구조 테스트가 지킨다 |
| 통합(에뮬레이터) | `tests/integration/{schedules,scheduleSaveBranches,scheduleCheck,clientMonthWriteThrough,reportCache,houseCoachShifts,clients,workerAvailability,adminAccounts}.route.test.ts` + `tests/integration/legacyDataCheck.emulator.test.ts` (`npm run test:integration`) | schedules POST/DELETE 트랜잭션(생성·수정·겹침·staff범위·삭제·가산캡·자정분할·겸직마커·캐시bump·대상자축 버전과 신호), 저장 분기를 실제 인증 경계·레이트리밋으로(`scheduleSaveBranches` — 역할·인증 상태·429·입구·대상자/인력·공백·staff 담당 밖·사회복지사의 지운·없는 대상자 근무 옮기기·지우기(`client-not-found`)·일일/연간 한도·쓰기 상한 95/96·동시 이중 삭제, 거부하면 아무것도 쓰지 않음), 사전 판정·write-through, 주거코치 근무 락 경합 409 `schedule-busy`, 대상자 요약·근무 불가 공유 문서 병합(`clients`·`workerAvailability`), 두 관리자가 서로를 동시에 끄거나 강등해도 활성 관리자가 한 명은 남고 본인 끄기는 400(`adminAccounts`), `check:legacy` 조회의 실제 Firestore 의미(없는 필드·`== []`·점 경로 옛 한도 키·빈 맵 — `legacyDataCheck`) |
| e2e(에뮬레이터+인증) | `tests/e2e/calendar.emulator.spec.js` (`npm run test:e2e:emulator`) | 로그인·달력 렌더/뷰토글·근무 생성/삭제·끌어 옮기기·staff 저장·설정 대상자탭 지연로드·로그아웃/로그인 상태의 첫 그림·보안 헤더와 보고 전용 CSP 위반 0(로그인·근무표·관리·설명서 — 데스크톱 Chromium, `next dev`) |
| CI | `.github/workflows/ci.yml` | `static`(lint·tsc·vitest·build·번들 예산·diff) + `emulator`(rules·integration·e2e) 2 job |

> 에뮬레이터가 필요한 테스트는 `vitest.emulator.config.ts`로 분리돼 있다 — `npm test`는
> 에뮬레이터 없이 도는 것만 포함한다(설정이 사실을 말하도록).

> 구조 역행은 `src/architecture/architecture-boundaries.test.ts`가 막는다 — 레이어 허용표(양성 규칙, 남은 예외는 래칫),
> 별칭·상대 경로 import는 src 안 실제 파일로만 풀린다(src 밖·풀리지 않는 경로 금지), 레이어별 패키지 정책(domain은 패키지 0),
> `firebase-admin`은 `server/firebase`만, domain 디렉터리 층·순환(domain 바로 아래 파일 금지), features 슬라이스 방향·공개 파일,
> 별칭·상대 경로를 모두 푼 파일 순환, app/API 어댑터 크기, `/api` 경로 대응, services의 `fetch`는 `api-client`만,
> 루트 레이아웃은 `AppProviders` 하나로 모든 화면을 감싼다, 600줄 상한, 함수 본문 100줄 상한(래칫 — 측정
> `src/architecture/functionLengths.ts`, 상한·예외 목록·고른 이유 `src/architecture/longFunctions.ts`. 지금 넘는 함수는 지금 줄 수를 그대로 적어 두고, 새로 넘거나 늘면 실패, 줄면 숫자를 그 줄 수로 낮춰야, 상한 안으로 들어오면 목록에서 지워야 통과).
> 첫 로드에 Firestore를 싣지 않는 화면(루트·`(main)` 레이아웃, 로그인·가입·약관·초기 설정·비밀번호 변경·설명서)의 정적 import
> 그래프는 `src/architecture/initial-load.test.ts`가 본다(U01 — 루트 레이아웃 청크는 Next 빌드 표의 라우트 크기에 들어가지 않아, 빌드 뒤에는 번들 예산의 레이아웃 포함 수치가 따로 잡는다).
> 서버 라우트는 `src/architecture/route-tests.test.ts`(라우트 테스트 래칫)가 본다 — `server/routes` 핸들러와 `app/api` 어댑터가 같은 경로·같은 HTTP 메서드로
> 짝을 이루고, 메서드마다 그 이름을 import하는 테스트(src·tests, 에뮬레이터 통합 포함)가 있어야 한다. 예외 `UNTESTED_ROUTE_METHODS`는 실제와 같아야 하고
> 지금 비어 있다. 이름 import만 보므로 단언의 세기는 인가 행렬·라우트별 테스트 몫이다.
> 브라우저의 Firestore `in` 청크는 `src/architecture/browser-in-chunks.test.ts`가 본다 — 화면·서비스는 서버용 10개 청크(`domain/shared/inQueryChunk.ts`의 `chunkForInQuery`)를
> import하지 못하고 `services/firestore-chunks.ts`(9개 — rules get() 예산 사용자 1 + 대상자 9 = 쿼리 상한 10회, B5-024)만 거친다. import만 보고 날 `where(…, "in", …)`은 보지 않는다.
> 근무 저장 경로 트랜잭션 조회 모양의 복합 색인은 `src/server/schedules/scheduleQueryIndexes.test.ts`가 `firestore.indexes.json`과 정적으로 대조한다
> (에뮬레이터는 색인을 강제하지 않는다 — 브라우저 서비스·캐시 빌더·다른 라우트 조회는 보지 않는다).
> 1행 경로 주석은 `src/architecture/path-comments.test.ts`(규칙 `src/architecture/pathComments.ts`)가 본다 — `src`(app 제외)·`scripts`·`tests`의 소스는 테스트 파일(e2e spec·도우미 포함)까지
> 1행에 실제 경로가 반드시 있고(`@vitest-environment`·`eslint-env` 주석은 2행부터), 다른 줄에 `// src/…`·`// scripts/…`·`// tests/…`로 시작하는 주석이 없어야 한다(B3-012 · 설계 D8-03).
> 이 문서·`CLAUDE.md`와 다른 정본 문서의 백틱 경로는 `src/architecture/document-paths.test.ts`가 실제 파일과 대조한다(이주 대응표 절은 제외). `src/domain`·`src/server`·`src/features` 아래 폴더는
> 모두 이 지도에 있어야 하고, 테스트 수·규칙 수처럼 테스트·목록이 정본인 숫자는 적지 않는다(`src/architecture/document-map.test.ts`).
