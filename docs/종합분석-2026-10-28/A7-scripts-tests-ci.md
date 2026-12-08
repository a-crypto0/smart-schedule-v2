# A7 scripts · tests · CI · 설정

> **기록(2026-11-02) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`와 `docs/설계-체계/`가, 발견 id의 처리는 `docs/종합분석-2026-10-28/발견사항-목록.md`가 정본이다.

> 측정: 2026-11-02 · 기준 커밋 `44e1c3b`(앱 코드는 master `35a8ee4`와 같다 — 두 커밋 사이 `src`·`tests`·`scripts`·`firestore.rules`·설정 파일 차이 0)
> 구성: 읽기 3묶음(에이전트 3명, Sonnet — ① 운영 스크립트 ② 저장소 `tests/`·CI·설정 ③ 단위 테스트 품질 표본) + 검증 1명 + 정리 1명
> 읽은 방식: `scripts/` 20개, `tests/` 10개, CI·설정 파일 17개는 전부 **정독**했다. `src`의 단위 테스트 145개 중 12개를 표본으로 본문까지 읽었고, 나머지는 이름 목록(`vitest list`)과 grep으로 범위만 봤다.
> 재현: 운영 Firebase에 붙는 명령(마이그레이션 실쓰기·`backup:export`·`smoke:remote`·`release:verify`·`measure:*`)은 실행하지 않았다. ①은 에뮬레이터에서 BulkWriter 쓰기 실패, 마이그레이션 3종(tsx) 실행, npm 인자 전달, `spawnSync` 출력 한도를 재현했다. ②는 `vitest run`·`eslint`·`tsc`(`--listFilesOnly` 포함)·`npm audit`·`npm ls`·`git check-ignore`를 돌렸고, ③은 `vitest list`와 node 임시 스크립트(순환 재검증·단언 없는 케이스 스캔)를 돌렸다. 에뮬레이터 테스트 3종(rules·integration·e2e)은 다시 돌리지 않았다 — 건수는 코드의 `it`/`test` 개수로 셌다.
> 검증: Critical 후보가 0건이라 Critical 전용 검증은 대상이 없었다. Important 후보 8건(세 묶음 합)은 확정 1 · 하향 5(전부 Minor) · 중복 2 · 기각 0으로 판정됐다.
> Minor·Info는 읽기 담당의 판정이고 검증을 거치지 않았다. 묶음 사이에서 같은 문제를 따로 적은 것은 하나로 합쳤고, 앞 단계 발견과 같은 것은 그쪽 ID로 넘겼다(§3 기각·중복).

## 1. 범위와 읽은 방식

| 묶음 | 범위 | 파일 | 줄 | 비고 |
| --- | --- | ---: | ---: | --- |
| ① 운영 스크립트 | `scripts/` 최상위 18개(마이그레이션 4 · 백필 1 · 백업 1 · 역할 점검 1 · 측정 2 · 출시 게이트 1 · smoke 3 · readiness 2 · Playwright 래퍼 · e2e 시드 · 아이콘) + `scripts/lib/` 2개, 그리고 `tests/scripts/` 3개 | 20 (+3) | 2,321 | 호출 대상 발췌: `server/cache/reportCache`(bump)·`scheduleMonthGate`·`schedules/scheduleVersions`·`scheduleTransaction`(`readScopedSchedules`)·`routes/schedules`·`routes/clients`, `operations-scenarios.md` 앞부분 |
| ② tests·CI·설정 | `tests/` 10개 전부(e2e 4 · rules 1 · integration 2 · scripts 3) + `.github/workflows/ci.yml` + 설정 16개(`package.json`·vitest 3·playwright 3·`next.config.js`·`tsconfig.json`·`.eslintrc.json`·tailwind·postcss·`firebase.json`·`.gitignore`·`.env.example`·`.claude/settings.local.json`) | 10 + 17 | 2,498 + 537 | `firestore.rules` 전체를 규칙 대조용으로, `scripts/` 일부와 `src/app/error.tsx`·`global-error.tsx`·`layout.tsx` 일부 |
| ③ 단위 테스트 표본 | `architecture-boundaries` · `workCalculation` · `overlap` · `pairSupport` · `carryover` · `roles` · `auditLog` · `reportCache` · `scheduleMonthGate` · `client-month-schedules.service` · `useCalendarData` · `useScenarioEditor` 테스트 | 12 | 3,104 | 대상 소스 발췌: `voucherUsage`·`overlap`·`reportCache`(대상자 월 캐시)·`singleFlight`·`client-month-cache`·`useCalendarData`. 표본 밖 테스트는 케이스 이름만 |
| **합계** | | **42 + 설정 17** | **7,923 + 537** | `tests/scripts` 3개는 ①·②가 함께 읽었다(한 번만 셈) |

- **읽지 못한 범위 파일: 없음.** 파일·줄 수는 정리 단계에서 `wc`로 다시 셌다(`scripts/` 20개 2,321줄, `tests/` 10개 2,498줄은 계획 문서 §3의 값과 같다).
- **읽지 않은 것**: `docs/deployment/firestore-backup.md` 본문(복원 절차), `package-lock.json`(audit·ls 결과로만), 표본 밖 단위 테스트 133개의 본문(이름만 — `useCalendarViewModel.test`·`useCalendarSelection.test`·`patternBudgetPlan.test`·`voucherAutoFill.test`·`clientMonthSummary.test` 포함). ①은 `src/server/routes/setup.ts`를 읽지 않았는데, 라우트 쪽 사실은 A3-057이 이미 확인했다(A7-034에 반영).
- **로컬 실행 결과**: `npx vitest run` 148 files / 1386 tests 통과(17.6초). `eslint .` 오류·경고 0(`--max-warnings=0`). Firebase 접속은 에뮬레이터뿐이다.
- **이미 기록돼 다시 올리지 않은 것**: A0-004, A1-001, A1-004, A1-005, A1-010, A1-018, A1-026, A2-011, A3-021, A4-005, A5-015, A1-044, A6-026, A6-089. 이번에 새로 확인한 사실은 §3 기각·중복과 §5에 적었다.

## 2. 영역별 평가

점수는 읽기 담당이 매긴 10점 만점이다. 묶음마다 매긴 사람이 달라 영역 간 비교는 참고용이다.
검증에서 하향된 내용(A7-002~006, Important → Minor)은 점수에 반영돼 있지 않다 — 특히 ①의 '실패 시 부분 반영' 4점은 하향 전 판단이다. 칸 안의 ID는 정리 단계에서 최종 ID로 바꿔 적었다.

| 묶음 | 영역 | 평가 | 점수/10 |
| --- | --- | --- | ---: |
| ① | 읽기 예산 가드 | `confirmEstimatedReads`와 `backup:export`의 count() 사전 확인이 좋고 테스트도 있다. migrate-roles·`measure:read-budget`은 가드가 없고(A1-018·A7-014), release-verify는 `--yes`로 우회하며(A1-005), 가드가 쓰기 수는 세지 않는다(A7-013) | 7 |
| ① | 멱등성·재실행 안전 | 계산은 전부 전체 재계산이라 멱등이다(에뮬레이터 확인). 그러나 bump가 '이번에 바꾼 행'만 대상이라 중단·실패 뒤 재실행으로 복구되지 않고(A7-007, backfill만 예외), backfill의 `--after-client-id`는 정렬 불일치로 대상자를 건너뛴다(A7-009) | 6 |
| ① | 실패 시 부분 반영 | BulkWriter 개별 Promise 미처리(A7-002, 재현)로 근무 문서 일부만 반영되고 캐시가 안 식거나, migrate-roles는 실패를 성공으로 보고한다. 전제조건·잠금·감사 로그·변경 전 값 보관도 없다(A7-011·A7-012) | 4 |
| ① | 캐시·신호 무효화 정합 | `bumpScheduleCacheSources`가 저장 경로와 같은 함수·키로 조직 게이트(대상자 맵 포함)·대상자·근무자 축과 `scheduleVersions`를 한 번에 올리고, 400건 배치와 키 집합을 테스트가 고정한다. 근무를 고치는 스크립트가 모두 쓴다 | 8 |
| ① | 계산 로직 공유(미러) | 마이그레이션 TS 5개는 domain을 직접 import하고 에뮬레이터에서 tsx로 실제로 돈다. 남은 `.js` 4개에 자격증명 부트스트랩 복사본과 역할 목록 사본이 있다(A7-030) | 7 |
| ① | 비밀값 취급·보안 | 비밀값은 env로만 받고 로그에 찍지 않으며 `backups/`·`artifacts/release-gates/`는 gitignore다. `seed-e2e`는 에뮬레이터 env를 강제한다. 백업 덤프 권한·복원 리허설 부재(A7-033)와 readiness의 프로젝트 불일치 미검사(A7-016)가 약점 | 8 |
| ① | 게이트 신뢰도(release-verify·measure·readiness) | release-verify는 끝까지 못 돌고(A1-004), 닿아도 `measure:schedule-api`가 저장 경로와 다른 모델이라 하나는 늘 실패·하나는 늘 통과한다(**A7-001**). readiness는 셸 env를 보고 서비스 계정 `project_id`를 대조하지 않는다(A7-016). dry-run 출력이 1MB를 넘으면 ENOBUFS(A7-015) | 4 |
| ① | 스크립트 테스트 | migrationRunner·readiness·role-smoke-core의 순수 로직 테스트는 의미 있다. 마이그레이션 판정 로직(main 내부)과 export·measure 스크립트는 단위·에뮬레이터 테스트가 없다(A7-019) | 5 |
| ① | 청소·문서 일치 | package.json과 scripts 파일은 1:1로 맞고 죽은 스크립트는 없다. 일회성 레거시 마이그레이션 2개가 게이트에 남았고(A7-041) `SMOKE_WRITE_MODE` 가드는 죽어 있으며(A7-040) 문서에 없는 `migrate:type-a-bonus-cap` 안내가 남았다(A1-004) | 7 |
| ② | CI 워크플로 | static·emulator 두 job 분리, JDK 21·브라우저 설치·동시성 취소는 올바르다. `git diff --check`가 무의미하고(A7-022), 자격증명 없이 도는 smoke·local e2e가 빠졌으며(A7-021), 실패 증거 업로드가 비고(A7-020), permissions·timeout·Dependabot·audit이 없다(A7-018) | 6.5 |
| ② | vitest 구성·단위 테스트 | 에뮬레이터 테스트를 별도 설정으로 정확히 분리했고(고아 0건, 148 files/1386 tests 18초) setup의 RTL cleanup 보강도 적절하다. include 밖 새 테스트 가드·coverage가 없고(A7-038) 구조 테스트의 domain 규칙이 `firebase-admin`을 못 잡는다(A7-023) | 8.5 |
| ② | Firestore rules 테스트(44건) | 역할별 읽기 범위·직접 쓰기 차단·`get()` 20회 예산 회귀 등 실제 사고를 고정한 테스트가 많다. 비활성·비로그인·users 쓰기·레거시 폴백·worker의 clients/todos 읽기가 비었고(A3-021), '스키마 검증' 이름의 중복 단언이 남았다(A7-037) | 7 |
| ② | 통합 테스트(35건) | 실제 에뮬레이터 트랜잭션에서 겹침·가산 캡·형제 재배분·캐시 게이트·신호·증분=전체 동등성을 정확값으로 고정하는, 이 저장소에서 가장 좋은 테스트다. 인가·락·레이트리밋은 스텁·삭제로 보이지 않고 라우트가 둘뿐이며 부등식 단언이 있다(A7-036) | 8.5 |
| ② | e2e(Playwright) | 에뮬레이터 + 실제 로그인으로 저장·삭제·2인 지원·staff 범위·모바일 수치를 보는 구성은 가치가 높다. 오류 검출기가 무력하고(A7-006), 재시도·trace·`forbidOnly`가 없으며(A7-020), 시드 DB를 공유하고 `next dev`로 돈다(A7-027). a11y·smoke는 로그인 화면 수준이고 CI에 없다(A6-026) | 6 |
| ② | 설정 파일 | strict TS, `max-warnings=0`, 에뮬레이터 127.0.0.1 바인딩, overrides로 uuid 정리는 건전하다. `@types/react` 18 ↔ React 19(19 타입으로도 오류 0, A7-031)·engines 부재·보안 헤더 부재(A0-008)·EOL eslint 8이 남는다 | 7 |
| ② | 비밀·환경 위생 | 추적 파일·이력에 비밀이 없고 `backups/`·`artifacts/release-gates/`는 올바르게 무시된다. `.env.production` 등과 서비스 계정 JSON 패턴이 빠졌고(A7-017), 공유 PC 토글이 `.env.example`에 없으며(A1-001), 커밋된 `.claude/settings.local.json`이 `npm run *`·`gh auth *`를 연다(A7-003) | 6 |
| ③ | 아키텍처 경계 테스트 | 14개 규칙이 레이어를 강제한다. 디렉터리 이동 시 조용히 통과하지 않게 던지는 가드, `/api` 경로 대조(2026-08-31 404 사고 재현), 동적 import까지 보는 별칭 추출이 실질적이다. domain의 `firebase-admin`·server의 `@/lib`·`@/services`·상대 import 순환이 구멍이다(A7-023). 현재 위반 0 | 8 |
| ③ | domain 계산·겹침 테스트 | 근거 주석이 달린 손계산 기대값이고 구현을 베끼지 않는다. 휴게 계단·연도 경계 이월·월말 자정 분할·2인 지원 진리표·정원 3명째까지 의도가 분명하다. 자정 넘김 비대칭 요일·공백 인력이 없고(A7-025) 이월 호출부 가드는 시험 밖이다(A7-004) | 8 |
| ③ | 감사 로그·역할 테스트 | 감사 로그는 비밀번호·메모가 요약에 새지 않음을 직접 단언하고, roles는 겸직 합집합과 coach 전체 읽기 불가를 고정한다. `expireAt` 값·pairSupport 요약·update 액션(A7-026), roles의 admin 양성·rules 동치가 없다 | 7 |
| ③ | 서버 캐시 테스트 | 읽기 횟수·범위를 기록하는 가짜 DB로 '저장한 달 + 다음 달만', '대상자만', '공휴일 1회', '타인 저장에도 내 캐시 유지'를 고정하고 게이트 키를 구현에서 파생한다. 대상자 월 캐시와 `singleFlight`는 테스트 0(A7-005) | 7 |
| ③ | services 구독 테스트 | 신호 월 카운터·캐시·30명 청크·폴백·권한 밖·5분 갱신·포커스 재요청 없음(2026-10-15 원인)을 요청 횟수로 단언한다. 구독 해제 미검증(A7-024), IndexedDB 계층 미실행(A4-005) | 7.5 |
| ③ | features 훅 테스트 | `useCalendarData`는 무스코프 금지·레이어 꺼짐을, `useScenarioEditor`는 디바운스 중 언마운트 저장을 지킨다. rerender가 없고(A5-001이 살아남은 이유), 빈 배열 `every`가 구독 없이도 참이며(A7-024), 실패 경로가 없다(A7-004) | 6.5 |
| ③ | 바우처 사용(`voucherUsage`) | 전용 테스트가 없고 `computeVouchers`만 간접 실행된다(A2-011) | 5 |
| ③ | 테스트 위생 | `.only`·`.todo`·`waitForTimeout` 0, 고정 시간 대기 0, 단언 없는 케이스 0, 스냅샷 0. 로그인 실패까지 건너뛰는 skip 1건(A7-039)과 coverage 부재(A7-038)만 남는다 | 9.5 |
| ③ | 앞 단계 Important 방어력 | 순수 함수는 촘촘한데 소비처·호출부·양쪽 경계를 잇는 계약 테스트가 없어 Important 다수가 살아남았다(§4.6). '여러 곳이 같은 규칙을 지키는지' 보는 소스 스캔 테스트는 구조 테스트 한 곳뿐이다 | 5.5 |

## 3. 발견

Critical 0 · Important 1 · Minor 31 · Info 14 (합 46). 검증에서 하향된 5건(A7-002~006)은 상태 칸에 "하향"으로 적었다. Minor는 하향 건을 먼저 놓고 나머지는 영향 순(데이터·캐시 → 운영 사고 → 보안 → 게이트 신뢰 → 테스트 공백 → 정리)으로 놓았다.

| ID | 심각도 | 태그 | 위치 | 요약 | 제안 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| A7-001 | Important | 운영·테스트·정확성 | `scripts/measure-schedule-api-load.js:14-15, 78-82, 96-100, 112-113, 133-136, 148-151` ↔ `src/server/schedules/scheduleTransaction.ts:52-71`(`readScopedSchedules`) · `scripts/release-verify.js:67` | 일정 API 측정 게이트(`measure:schedule-api`)가 저장 경로의 실제 읽기 범위를 모델링하지 않는다. '단일 변경 읽기'를 월±1일 조직 전체 근무 + 코치 근무 + 대상자별 연간 돌봄코치 최대로 잡고 1,000을 기준으로 삼아, 운영 규모(그 달 ≈6,000건)에서는 단일 변경 판정이 늘 실패하고 대표 일 읽기(기준 35,000)는 늘 통과한다. 연간 쿼리의 폴백 catch는 오류 종류를 가리지 않는다 | 측정을 `readScopedSchedules`와 같은 축(근무자별·대상자별 ±2일 창 count()의 P95·최대)으로 바꾸거나 release:verify에서 뺀다. '대표 일 읽기'는 `measure:read-budget` 모델로 일원화. 폴백 catch는 FAILED_PRECONDITION(인덱스 없음)만 잡는다 | 확정(검증 통과) · C-068 · A1-004 · B4 |
| A7-002 | Minor | 정확성·운영·테스트 | `scripts/migrate-day-activity-extended.ts:46, 73, 100-102` · `migrate-midnight-split.ts:122, 131-135` · `migrate-recalc-surcharge-break.ts:116, 150-153` · `migrate-roles.ts:55, 59-63` · `scripts/lib/migrationRunner.ts:143-150` | BulkWriter의 개별 쓰기 Promise를 버린다. 쓰기 하나가 끝내 실패하면 근무를 고치는 세 스크립트는 `close()` 직후 uncaught `BulkWriterError`로 exit 1이 되어 일부만 반영되고 캐시 bump가 실행되지 않는다. migrate-roles는 실패가 삼켜져 '완료.'와 exit 0을 낸다(`backfill-client-names.ts:59`만 `Promise.all`로 기다린다) | 쓰기마다 catch로 실패 id·사유를 모으고(`onWriteError` 또는 migrationRunner의 writeAll 헬퍼), `close()` 뒤 실패 수를 출력하고, 성공한 행으로 bump한 다음 실패가 있으면 exit 1. 가짜 writer로 실패 주입 테스트 | 확정 · 하향(Important→Minor) · B2 |
| A7-003 | Minor | 보안·운영 | `.claude/settings.local.json`(git 추적) · `.gitignore:20-22` | 로컬 전용 이름의 Claude Code 설정이 커밋돼 있고 `Bash(npm run *)`·`Bash(gh auth *)`·`git add *`·`git commit *`을 승인 없이 허용한다. `npm run *`에는 `migrate:roles`(가드 없음)·`migrate:*`·`backfill:*`·`backup:export`·`release:verify:production`·`measure:read-budget`이, `gh auth *`에는 토큰 출력이 들어간다. 비밀 값은 없고 위험한 스크립트는 운영 자격증명이 있어야 동작한다 | `git rm --cached` 후 `.gitignore`에 추가. 공유할 허용은 `.claude/settings.json`에 읽기 전용 검증(lint·test·build·tsc)만 두고 migrate·backfill·backup·measure·smoke:remote·release:verify·gh auth는 항상 확인 | 확정 · 하향(Important→Minor) · B5 |
| A7-004 | Minor | 테스트·정확성 | `src/domain/client/carryover.test.ts:336-389` · `src/features/calendar/components/useCalendarData.ts:207-218` · `useCalendarData.test.tsx:46` · `CLAUDE.md:273` | 2026-08 이월 부풀림 사고의 회귀 테스트가 호출부를 지키지 못한다. `carryover.test.ts`는 순수 함수에 빈 이력을 주면 360h라는 특성만 고정해, 조회 실패를 빈 배열로 삼키는 코드가 돌아와도 통과한다(주석 '이 테스트가 알려준다'·CLAUDE.md '이 방향을 고정'은 과장). 실패 플래그를 세우는 `useCalendarData`의 catch 분기는 성공 목만 있어 시험되지 않는다 | `useCalendarData` 테스트에 `fetchMonthlyUsage` reject 케이스(플래그 true·toast·재시도 뒤 false)를 넣고 주석을 '호출부 가드는 useCalendarData.test가 고정'으로. 현황 패널 쪽은 A5-015·A5-008과 함께 | 확정 · 하향(Important→Minor) · A5-015 |
| A7-005 | Minor | 테스트·최적화 | `src/server/cache/reportCache.ts:326-369`(`getOrComputeClientMonthSchedules`) · `reportCache.test.ts` · `src/server/cache/singleFlight.ts` | 달력의 주 읽기 경로인 대상자 월 캐시의 적중·미스 게이팅을 호출하는 테스트가 0건이다(근무자 축은 5건, 현황 이월은 15건). 쓰기 쪽 키만 통합 테스트가 고정한다. 사용처 4곳인 `singleFlight`도 테스트가 없다 | `reportCache.test`의 makeFakeDb로 대상자 축 4케이스(히트 시 schedules 0회, 본인·이웃 달 버전 변경 시 대상자·±1일 범위 1회, 다른 대상자 변경엔 히트 유지, schemaVersion 불일치 미스)와 singleFlight 동시 호출 1회·실패 뒤 키 해제 테스트 | 확정 · 하향(Important→Minor) · A3-006 · A3-037 |
| A7-006 | Minor | 테스트 | `tests/e2e/calendar.emulator.spec.js:38-40`(정의, 호출 13곳) · `tests/e2e/helpers.js:19` ↔ `src/app/error.tsx:25` · `src/app/global-error.tsx:22` | e2e의 `expectNoAppError`가 찾는 `Application error\|Unhandled Runtime Error`는 이 앱의 오류 화면 문구('화면을 표시하는 중 문제가 발생했습니다'·'앱을 불러오는 중 문제가 발생했습니다')에도, next 15.5.20의 App Router 화면에도 없어 검출기가 죽어 있다. 대부분 호출 뒤에 다음 요소 조작이 있어, 실제로 놓치는 것은 각 테스트 마지막 호출 뒤의 렌더 예외다 | 정규식을 앱 오류 문구로 바꾸고 `installErrorCollectors`(pageerror·`console.error('route-error:'\|'global-error:')`)를 이 스펙에도 쓴다. 검출기 자체를 시험하는 테스트 1건 | 확정 · 하향(Important→Minor) · A0-003 |
| A7-007 | Minor | 운영·정확성 | `scripts/lib/migrationRunner.ts:85-110` · `migrate-day-activity-extended.ts:100-102` · `migrate-midnight-split.ts:131-135` · `migrate-recalc-surcharge-break.ts:150-153` | 캐시 bump를 쓰기 뒤 '이번에 바꾼 행'만으로 하므로, bump가 실패하거나 중간에 죽으면 재실행해도 이미 고친 행은 diff 0이라 bump 대상에서 빠져 복구되지 않는다. bump는 400건 batch를 순차 commit해 중간 실패 시 일부만 오른다. 재시도 가능하게 짠 것은 `backfill-client-names.ts:66-74`뿐이다 | 쓰기 전에 영향 월·대상자·근무자 집합을 계산해 두고 쓰기 뒤 그 집합 전체를 bump(증분이라 중복 무해)하거나, 대상 목록을 파일로 남겨 `--bump-only`로 다시 올린다. 최소한 실패 시 수동 bump 대상 월을 출력 | 확정 · A7-002 |
| A7-008 | Minor | 정확성·최적화 | `scripts/migrate-midnight-split.ts:71-82` | split 대상자가 0명이면 근무 전체를 읽은 뒤 '변경할 근무가 없습니다'로 조기 종료해, 마지막 split 대상자가 설정을 끈 경우 근무에 남은 `splitBonusAtMidnight:true`와 옛 `bonusHours`를 되돌리지 못한다(에뮬레이터 재현). 아래 루프(:108-129)는 0명이어도 되돌리게 짜여 있어 조기 종료만 문제다. 앱은 대상자 설정 변경을 기존 근무에 전파하지 않는다 | 조기 종료를 없애고, 대상자 0명이면 `where('splitBonusAtMidnight','==',true)`만 읽어 되돌릴 행이 없을 때 끝낸다(읽기도 전체 → 수십 건) | 확정 · A1-005 |
| A7-009 | Minor | 정확성·운영 | `scripts/backfill-client-names.ts:34, 38, 75` | `--after-client-id` 재시작이 정렬(`localeCompare`)과 다른 비교(문자열 `<=`, 코드 단위)로 건너뛰어, 대소문자가 섞인 자동 ID에서는 아직 처리하지 않은 대상자가 조용히 빠진다(재현: `mQ2a` 뒤 재시작 시 `Nn5e` 제외). 스크립트가 매 대상자마다 이 재시작 명령을 안내한다. 없는 `--client-id`는 '총 0개' exit 0이다. 표시용 이름이라 금액 영향은 없다 | 정렬과 건너뛰기를 같은 순서로(`a.id < b.id` 또는 `orderBy(documentId()).startAfter`). 없는 `--client-id`는 오류 | 확정 |
| A7-010 | Minor | 운영 | `scripts/lib/migrationRunner.ts:14-16` · `scripts/migrate-roles.ts:30-31` | `parseDryRun`이 fail-open이다. argv에 정확히 `--dry-run`이 없으면 실제 쓰기다. npm 10.9.4에서 `npm run x --dry-run`은 인자를 넘기지 않고 `npm_config_dry_run`만 남겨, 읽기 가드가 없는 `migrate:roles`는 그대로 실제 백필을 한다(가드가 있는 스크립트는 `--yes`도 함께 삼켜져 우연히 멈춘다). `--dryrun` 같은 오타도 무시된다 | `npm_config_dry_run === 'true'`도 dry-run으로 보고, 허용 목록 밖 인자는 오류로 중단. 실행 직전 대상 프로젝트·모드를 한 줄 출력 | 확정 · A1-018 |
| A7-011 | Minor | 운영·보안 | `scripts/migrate-recalc-surcharge-break.ts:116, 133-148` · `migrate-midnight-split.ts:122-127` · `migrate-day-activity-extended.ts:46, 73` · `scripts/lib/migrationRunner.ts:123-140` · `scripts/lib/firebaseAdmin.ts` | 급여·청구에 닿는 `hours`·`bonusHours`를 대량 재작성하면서 감사 로그·변경 전 값 보관이 없고(콘솔 출력뿐, day-activity는 `updatedBy`도 없다), 읽기 가드도 어느 프로젝트·에뮬레이터에 붙었는지 출력하지 않는다. 서버 저장 경로는 같은 종류의 가산 재배분을 auditLogs에 남긴다(`scheduleTransaction.ts:149-153`) | 가드 출력에 projectId 또는 emulator host, 실쓰기 때 변경 행(id·이전 값·새 값)을 `backups/`에 JSONL로, 실행 요약 1건을 auditLogs에 | 확정 · B5 |
| A7-012 | Minor | 운영·정확성 | `scripts/migrate-midnight-split.ts:71-75, 122` · `migrate-recalc-surcharge-break.ts:73-76, 116` · `scripts/lib/migrationRunner.ts:120-122` | 읽은 시점의 문서를 전제로 전제조건 없는 update를 쓰고 앱의 mutation lock도 잡지 않아, 업무 시간에 돌리면 동시 저장과 경합해 일 4h 캡 재배분이 어긋날 수 있다. migrationRunner 주석은 한도가 남는 한국 15~16시 실행을 권하는데 그때가 센터 업무 시간이다 | update에 `Precondition({lastUpdateTime})`을 걸어 바뀐 문서는 실패로 모아 재실행 대상으로 보고(A7-002와 함께). 업무 외 시간 실행을 따로 안내 | 추정 |
| A7-013 | Minor | 운영·최적화 | `scripts/backfill-client-names.ts:23-31, 66-74` | 대상자 지정 없이 전체 실행하면 이름이 이미 맞는 대상자까지 모든 근무의 조직·대상자·근무자 게이트와 신호를 올린다(중단 복구용 설계). 같은 근무자-월 문서가 대상자 수만큼 반복 증가해 쓰기가 수천 건 규모가 되고(추정) 전원의 캐시가 식는다. 읽기 가드는 쓰기 수를 세지 않는다. `--client-id`로 좁히면 피한다 | stale > 0인 대상자만 bump하고 복구용 bump는 `--force-bump`로 분리. 가드 출력에 예상 쓰기 수 | 확정(동작) · 쓰기 수는 추정 · B4 |
| A7-014 | Minor | 운영·최적화 | `scripts/measure-read-budget.js:124-152, 155, 201, 235-247` | '측정' 도구인데 읽기 가드(`--yes`) 없이 돌봄코치 13개월·월±1일 근무·활성 대상자 문서를 실제로 받는다(읽기 대응 계획 기준 1회 ≈7,000~9,000건). 같은 캐시 히트 값을 출력 상수 28과 세션 모델 27로 두 번 적었다 | S2·S3을 count() 샘플링으로 바꾸거나 `confirmEstimatedReads` 패턴 적용. 상수를 한 곳에 모으고 모델 갱신일을 출력 | 확정 · A1-011 · A0-007 · B4 |
| A7-015 | Minor | 운영·테스트 | `scripts/release-verify.js:17-34, 62-66` | 마이그레이션 dry-run 출력을 `spawnSync` 기본 maxBuffer(1MB)로 모아, 바뀔 행이 많으면(행당 약 120~200바이트) 로직과 무관하게 ENOBUFS로 게이트가 실패한다(2MB 출력으로 재현 — status null, 1,114,112자에서 잘림). midnight-split 첫 dry-run이 가장 큰 경우다 | maxBuffer를 늘리거나(예: 64MB) stdout을 파일 디스크립터로 바로 넘긴다 | 확정 · A1-004 · A1-005 |
| A7-016 | Minor | 운영·보안·테스트 | `scripts/readiness-core.js:41-56, 116-130` · `scripts/vercel-readiness.js:10-14` · `tests/scripts/deploymentReadiness.test.ts` | strict readiness의 '프로젝트 일치'가 분리 env(`FIREBASE_PROJECT_ID`)만 공개 설정과 비교하고, 주 경로인 `FIREBASE_SERVICE_ACCOUNT_KEY`의 `project_id`는 대조하지 않아 다른 프로젝트 키도 통과한다. 입력이 `process.env`라 Vercel 설정이 아니라 실행한 셸을 본다. 테스트에 키 파싱 오류·프로젝트 불일치 케이스가 없다 | 서비스 계정 `project_id` 불일치를 fail로(A1-032의 `NEXT_PUBLIC_GEMINI*` 검사와 함께). 이름을 '로컬 환경 점검'으로 고치거나 `vercel env ls`로 키 이름을 대조하는 단계 추가 | 확정 · A1-032 · B5 |
| A7-017 | Minor | 보안 | `.gitignore:3-5` | `.env.production`·`.env.development`·`.env.test`와 서비스 계정 JSON(`serviceAccountKey.json`·`*-firebase-adminsdk-*.json`)이 무시되지 않는다(`git check-ignore`로 확인). Next는 `.env.production`을 읽는다. 지금 추적 파일·이력에 비밀은 없다(env 파일은 `.env.example`뿐) | `.env*` + `!.env.example`, `*-firebase-adminsdk-*.json`, `serviceAccount*.json`, `*.pem` 추가 | 확정 · B5 |
| A7-018 | Minor | 보안·운영 | `.github/workflows/ci.yml`(전체) · `.github/`(ci.yml 외 파일 없음) | CI 하드닝이 없다: `permissions`·job `timeout-minutes` 없음(기본 360분), 액션 태그 고정(SHA 아님), Dependabot·CODEOWNERS 없음. `npm audit`은 수동 release:verify에만 있어 운영 의존성 취약점(A0-001·A0-002)이 자동으로 알려지지 않는다. `cancel-in-progress`가 master 푸시에도 걸려 연속 병합 때 앞 커밋 CI가 취소된다. 에뮬레이터 JAR·Playwright 브라우저 캐시가 없다 | `permissions: contents: read`, job별 timeout, PR에만 cancel-in-progress, `dependabot.yml`(npm·github-actions 주간), static job에 `npm audit --omit=dev --audit-level=high`(실패 허용 여부는 A0-002 정리 뒤), 캐시 | 확정 · A0-001 · A0-002 · B5 |
| A7-019 | Minor | 테스트·운영 | `scripts/migrate-*.ts`(main 내부) · `tests/scripts/migrationRunner.test.ts:1-109` · `.github/workflows/ci.yml` | 마이그레이션의 '읽기 → 판정 → 쓰기'가 `main()` 안에만 있어 단위 테스트가 없고, 에뮬레이터로 돌리는 CI 테스트도 없다. 테스트된 것은 bump 키·400건 배치·가드뿐이다(tsc는 타입만 본다). recalc의 hoursChanged·bonusChanged, midnight-split의 flagChanged, day-activity의 필드 이동은 어떤 테스트도 실행하지 않는다 | 판정부를 순수 함수(`planRecalc(rows, holidays)` 등)로 빼서 단위 테스트, emulator job에 '시드 → migrate --yes → 단언 → 재실행 0건(멱등)' 통합 테스트 1개. A7-002의 실패 주입도 여기에 | 확정 |
| A7-020 | Minor | 테스트·운영 | `playwright.emulator.config.js:44-47` · `playwright.config.js` · `playwright.remote.config.js` · `.github/workflows/ci.yml:63-73` | Playwright 설정 3종에 `forbidOnly`·`retries`가 없다. 커밋된 `test.only` 하나면 CI가 그 1건만 돌리고 통과한다. 재시도 0이라 `trace: on-first-retry`가 남지 않고, 리포터가 `list`뿐이라 `if: failure()` 업로드 단계가 올릴 것이 없다(`test-results/`에는 숨김 파일뿐, upload-artifact는 숨김 파일 기본 제외) | `forbidOnly: !!process.env.CI`, CI에서 `retries: 1`, `reporter: [['list'], ['html', { open: 'never' }]]`, `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'` | 확정 · A0-003 |
| A7-021 | Minor | 테스트·문서 | `.github/workflows/ci.yml:3-11` · `CLAUDE.md:51` · `package.json`(`smoke:http`·`test:e2e:local`) | ci.yml 머리 주석은 '원격 자격증명 없이 돌릴 수 있는 것 전부'를 돌린다고 하지만 `smoke:http`, `test:e2e:local`(390·768·1440 뷰포트의 콘솔 오류·가로 넘침 — 모바일 가로 넘침을 보는 유일한 자동 검사), 비엄격 `smoke:vercel-readiness`가 빠져 있다. CLAUDE.md의 '매 푸시마다'도 트리거(`pull_request` · `push: master`)와 다르다 | emulator job 끝에 `test:e2e:local` 추가(브라우저는 이미 설치), ci.yml 주석과 CLAUDE.md 문구를 실제 범위·트리거로. CI가 smoke:http 대신 build를 근거로 삼는다면 그렇게 적는다 | 확정 · A6-026 · A1-035 |
| A7-022 | Minor | 테스트 | `.github/workflows/ci.yml:37-38` · `scripts/release-verify.js:60` · `CLAUDE.md:45` | CI의 `git diff --check`는 체크아웃 직후의 깨끗한 작업 트리를 검사해 사실상 대상이 없다(build가 다시 쓰는 파일만 본다). PR이 넣은 커밋의 공백 오류는 검사되지 않는다. release:verify의 같은 단계도 깨끗한 트리에서는 같다 | `actions/checkout`에 `fetch-depth: 0`, `git diff --check "origin/${{ github.base_ref }}...HEAD"`(PR) 또는 `git diff --check HEAD^ HEAD`(master 푸시) | 확정 |
| A7-023 | Minor | 테스트·모듈화 | `src/architecture/architecture-boundaries.test.ts:98-104`(규칙 2) · `:204-208`(규칙 10) · `:216-244`(규칙 12) | 구조 테스트의 구멍 셋. ① domain 규칙 정규식 `firebase(?:\/\|["'])`가 `firebase-admin`·`firebase-admin/firestore`·`@firebase/*`·부수효과 import·동적 import를 못 잡는다(node로 확인). ② server 금지 목록이 `@/features`·`@/components`·`@/utils`뿐이라 `@/lib`(브라우저 SDK)·`@/services`가 들어와도 통과한다. ③ 순환 검사가 `@/` 별칭만 이어 상대 import(파일 85개)를 그래프에 넣지 않는다. 현재 위반·순환은 0이다(상대 import까지 넣어 재검증) | 정규식을 `firebase[\w-]*`·`@firebase/`·`@google-cloud/`로 넓히고 `aliasImportsOf`로 동적 import까지 보게, server 금지에 `@/lib`·`@/services`, 그래프에 상대 경로 해석. A3-041(server/routes의 firebase-admin 직접 import)·A3-047·A4-024의 규칙 확장과 함께 | 확정 · C-070 · B1 |
| A7-024 | Minor | 테스트·최적화 | `src/services/client-month-schedules.service.test.ts:24-28` · `src/features/calendar/components/useCalendarData.test.tsx:23-37, 81-92` | 읽기 예산 회귀 테스트의 약한 고리. `onSnapshot` 목이 `() => {}`를 돌려줘 `stop()`이 리스너를 해제하는지 볼 수 없고(리스너 누수는 지속 읽기다), rerender(달·대상자 변경) 케이스가 없어 재구독 때 이전 구독이 닫히는지도 보지 않는다. `calls.schedules.every(...)`·`not.toContain(null)`은 구독이 한 번도 없어도 참이다. coach 케이스가 없다 | 목이 해제 spy를 돌려주게 하고 stop 뒤 호출 수 단언, rerender 케이스, 빈 배열 단언 앞에 `length > 0`, coach 케이스. 서비스가 만드는 where 제약을 rules 에뮬레이터로 실행하는 계약 테스트 검토 | 확정 · A6-004 |
| A7-025 | Minor | 테스트·정확성 | `src/domain/schedule/workCalculation.test.ts:29-42` · `src/domain/schedule/overlap.test.ts:4-32` | 자정 넘김 가산은 '두 날 모두 공휴일' 한 케이스뿐이라 토→일·공휴일→평일·일→월 같은 비대칭 조합이 없고, 겹침은 자정 넘김 교차 1건뿐이며 06:00 종료 ↔ 06:00 시작 맞닿음(허용)과 공백 인력(`vacant`) 케이스가 없다 | 손계산 기대값으로 비대칭 3케이스와 06:00 맞닿음 추가. 공백 예외를 순수 함수로 옮길 때(A5-003) 그 케이스 | 확정 · A2-028 · A5-003 |
| A7-026 | Minor | 테스트·정확성 | `src/domain/audit/auditLog.test.ts:48, 129, 159` · `src/domain/audit/auditLog.ts:87` | 감사 로그 테스트는 메모·비밀번호 누출 방지를 잘 고정하지만 11케이스 모두 `expireAt: expect.any(Date)`라 보존 기간 730일(TTL 자동 삭제의 유일한 근거)이 검증되지 않는다. `pairSupport: true` 요약과 `schedule.update` 액션 케이스가 없다 | `auditLogExpireAt` 정확값(730일 뒤) 단언, pairSupport 있음·없음(키 없음), update 케이스 | 확정 |
| A7-027 | Minor | 테스트 | `tests/e2e/calendar.emulator.spec.js:20-31, 183, 193-210, 263-264` | e2e가 시드 DB 하나를 공유하고 서로의 흔적에 기댄다: 저장 테스트가 만든 근무를 지우지 않고, 2인 테스트는 시간대를 주석으로만 피하며, `locator('../..')` 같은 DOM 구조 결합 셀렉터와 `next dev` 이중 로드 우회(최대 3초 대기)가 있다. 지금은 파일 하나·워커 하나 직렬이라 통과한다 | 테스트마다 고유 대상자·시간을 쓰거나 afterEach에서 서버 API로 정리. CI e2e는 `next build && next start`로 | 추정 · A0-003 |
| A7-028 | Minor | 운영·테스트 | `firestore.indexes.json`(인덱스 21개) · `tests/firestore/firestore.rules.test.ts:379` | 에뮬레이터는 복합 인덱스를 강제하지 않아(rules 테스트 주석이 스스로 밝힘) 쿼리와 `firestore.indexes.json`을 대조하는 게이트가 없다(readiness는 `indexes` 배열 존재만 본다). CLAUDE.md '인덱스 먼저'가 같은 종류의 과거 사고 2건을 적고 있다 | Firestore 호출을 기록하는 가짜 위에서 서비스·서버 쿼리를 한 번씩 부르고 where·orderBy 조합이 인덱스 파일에 있는지 대조하는 테스트 | 추정 · A3 §9 넘김 |
| A7-029 | Minor | 테스트 | `tests/scripts/deploymentReadiness.test.ts:39, 42-64` · `scripts/readiness-core.js:142-158` | '필수 파일 누락' 테스트의 `failureCount === 2` 중 둘째 실패는 `readTextFile` 목이 firebase.json에도 같은 내용을 돌려줘 우연히 생긴다. `toBe(3)`도 strictEnv 검사가 정확히 3종이라는 구현 세부에 묶여 있다 | 실패한 검사 id 목록을 이름으로 단언(`['required-file:firestore.rules', 'firebase-json']`), 목은 파일별 내용 | 확정 |
| A7-030 | Minor | 모듈화·청소·테스트 | `scripts/check-roles-data.js:16, 18-32` · `export-firestore-json.js:39-53` · `measure-schedule-api-load.js:17-31` · `measure-read-budget.js:36-50` · `scripts/lib/firebaseAdmin.ts:4-8` | '.js 미러 제거'는 마이그레이션 TS만 끝났다. 남은 `.js` 4개가 자격증명 부트스트랩(`buildCredential`)을 각자 복사해 에뮬레이터 분기가 없어 `backup:export`·`check:roles`·`measure:*`는 에뮬레이터에서 못 돌고 자동 테스트도 없다. `check-roles-data.js:16`의 `VALID_ROLES`는 `domain/access/roles.ts:11` `ALL_ROLES`의 사본이다 | 세 스크립트를 `.ts`(tsx)로 옮겨 `getMigrationDb`·`ALL_ROLES`를 쓰게, 최소한 buildCredential을 공용 모듈로 | 확정 · A1-010 · B2 |
| A7-031 | Minor | 정확성·청소 | `package.json:74-76` · `.github/workflows/ci.yml:26` | React 19.2.5인데 `@types/react`·`@types/react-dom`이 18(18.3.28·18.3.7)이고, `@types/node`는 20인데 CI·로컬 Node는 22이며 `engines`·`.nvmrc`가 없다. 19 타입으로 바꿔 `src` 전체를 tsc로 검사하면 오류 0건이라(scripts·tests 제외 실험, 저장소 미수정) 18에 머물 이유가 코드에서 보이지 않는다 | `@types/react`·`@types/react-dom` ^19, `@types/node` ^22, `engines.node`(또는 `.nvmrc`). 올린 뒤 tsc·npm test | 확정 · A1-043 · B2 |
| A7-032 | Minor | 최적화·운영 | `scripts/export-firestore-json.js:74-76, 89-102` | `backup:export`가 `listCollections()`의 모든 루트 컬렉션을 받아, 원본에서 재생성되는 캐시·버전·신호·잠금 컬렉션(`reportCaches`·`reportSources`·`scheduleVersions`·`scheduleMutationLocks`·`scheduleMutationRateLimits` 등)까지 문서 1건 = 1읽기로 읽는다. 제외 목록이 없다 | `--exclude`와 기본 제외 목록(파생·일시 컬렉션), 제외한 이름을 summary.json에 기록 | 추정 · B4 |
| A7-033 | Info | 보안·운영 | `scripts/export-firestore-json.js:26-29, 56-63, 86-91` | 백업 덤프가 평문 개인정보를 기본 권한(umask, 보통 0644)으로 쓰고, `--out`이 기존 폴더면 덮어쓰며, 복원 스크립트·리허설이 없고 직렬화는 Timestamp만 변환한다(현 스키마에는 다른 특수형 없음). `backups/`는 gitignore돼 커밋 위험은 막혀 있다 | 폴더 0700·파일 0600, 비어 있지 않은 `--out` 거부, `restore-firestore-json`과 에뮬레이터 왕복 테스트 | 확정 · A1-030 · B5 |
| A7-034 | Info | 보안·운영 | `scripts/readiness-core.js:101-114` | strict readiness의 setup-bootstrap-secret 점검이 '비밀값이 있음'과 'ROTATED 플래그 켜짐'을 모두 통과로 본다. A3-057에 따르면 라우트는 첫 관리자 뒤 hasAnyUser·bootstrap 문서로 닫히고 첫 관리자 뒤 비밀값 제거를 권하는데, 점검은 비밀값이 남아 있는 상태를 통과로 표시한다 | 비밀값이 있으면 '첫 관리자 생성 뒤 제거' 경고로 바꾸거나 점검을 없앤다 | 확정(점검 동작) · A3-057 · B5 |
| A7-035 | Info | 테스트·운영 | `scripts/role-smoke.js:60-92` · `scripts/role-smoke-core.js` | 비엄격 `smoke:remote`는 SMOKE_BASE_URL·계정이 없으면 경고만 내고 exit 0이다(release:verify는 strict 변종을 써서 안전하다). role smoke의 HTML 검사는 `<html`·`__next` 포함 여부만 본다 | 이름에 non-strict를 드러내거나 env가 없을 때 다른 종료 코드(예: 78) | 확정 · A1-034 |
| A7-036 | Info | 테스트 | `tests/integration/schedules.route.test.ts:22, 95-99, 133-139, 376-387, 540` | 통합 테스트 일부 단언이 방향만 본다: '자부담 가산은 0이 된다' 테스트가 `selfPayBonus <= activityBonusAfter`와 합 ≤ 4만, 전날 형제 테스트가 `<= bonusBefore`만 본다. `requireScheduleEditor` 스텁과 매 테스트 락·레이트리밋 문서 삭제로 인가·락·레이트리밋은 이 파일에서 관찰되지 않는다. 좁힌 조회 = 전체 조회 동등성과 형제 가산 정확값(:495-506)은 좋다 | 기대값을 `toBe(0)`·`toBe(bonusBefore)`로, 락·레이트리밋은 정리하지 않는 별도 파일에서 | 확정 · A3-007 |
| A7-037 | Info | 테스트·청소 | `tests/firestore/firestore.rules.test.ts:461-559` | describe '직접 쓰기 스키마 검증'의 '잘못된 값' 쓰기 거부 10여 건(`isDone: "false"`, `breakMinutes: -30` 등)은 규칙이 모든 쓰기를 `if false`로 막아 값과 무관하게 같은 이유로 통과한다. 이름이 한때 있던 규칙 검증을 가리킨다 | 컬렉션당 1건을 `it.each`로 줄이고 describe를 '직접 쓰기 차단'으로. 아낀 자리에 A3-021 케이스 | 확정 · A3-021 |
| A7-038 | Info | 테스트 | `vitest.config.ts:20` · `vitest.emulator.config.ts:10` · `package.json` | 지금은 모든 테스트 파일이 어느 설정에 속해 고아가 0건이지만(src 145 + tests 10 = 155 중 vitest 148·에뮬레이터 3·e2e 4), `scripts/**/*.test.ts`·`src/**/*.spec.ts` 같은 새 파일은 어느 설정에도 걸리지 않고 조용히 안 돈다(설정 주석이 같은 과거 사고를 적는다). coverage 설정·리포트도 없어 무테스트 모듈이 눈에 띄지 않는다 | 모든 `*.test.*`·`*.spec.*`가 include 하나에 매칭되는지 보는 가드 테스트 1건, 임계 없는 coverage 리포트 | 확정 |
| A7-039 | Info | 주석·테스트 | `src/architecture/architecture-boundaries.test.ts:261-270` · `tests/e2e/critical-pages.spec.js:11, 19` · `tests/e2e/helpers.js:28-39` | 래칫 주석은 '전부 비워냈다'면서 목록에 UnifiedCalendar(상한 625, 현재 624)가 남아 있다. 저장소 유일의 `test.skip`(critical-pages:19)은 자격증명이 있어도 로그인이 실패하면 실패가 아니라 건너뜀이 되고, :11의 networkidle 대기는 `.catch(() => {})`로 실패를 삼킨다 | 래칫 주석을 '남은 예외 1건'으로, 자격증명이 있는데 로그인 실패면 throw | 확정 · A5-051 · 수치 부분은 A0-004 |
| A7-040 | Info | 청소·운영 | `scripts/release-verify.js:45-47, 77-83` · `docs/deployment/firebase-vercel-release.md:255` | production 읽기 전용 가드 `SMOKE_WRITE_MODE`는 이 파일과 문서 한 줄에만 있고 어떤 smoke·spec·설정도 읽지 않는 죽은 가드다. result.json은 모든 단계 통과 때만 써서 실패 실행에는 단계별 txt 외에 실패 기록이 없다 | 가드와 문서 문장을 지우거나 쓰기 시나리오 도입 때까지 보류. 실패 때도 `{passed:false, failedStep}` 기록 | 확정 · A1-004 · B2 |
| A7-041 | Info | 청소 | `scripts/migrate-roles.ts` · `scripts/migrate-day-activity-extended.ts` · `scripts/release-verify.js:62-63` | 일회성 레거시 마이그레이션 둘(roles 백필·주간활동 확장형 폐지)이 계속 출시 게이트에 묶여 매번 읽기를 쓴다(changelog가 배포 필수 단계로 기록한 과거 작업). 운영 DB에서 완료됐는지는 코드로 알 수 없다. 두 스크립트의 읽기는 작고 비싼 것은 midnight-split이다 | 운영자가 완료를 확인하면 archive로 옮기고 게이트 단계를 지운다(A1-004·A1-005 정리와 함께) | 추정 · A1-005 · B2 |
| A7-042 | Info | 청소 | `.eslintrc.json` · `scripts/*.js` · `tests/e2e/*.js` · `playwright*.config.js`(10개 파일 머리) | `@typescript-eslint/no-require-imports` 비활성 주석이 10개 파일에 복붙돼 있고 `.eslintrc.json`에 `overrides`가 없다. `.only`·skip을 막는 lint 규칙도 없다 | `overrides`로 CommonJS 파일 묶음의 규칙을 끄고 파일별 주석 제거 | 확정 · B2 |
| A7-043 | Info | 청소·운영 | `.eslintrc.json:6-8` · `tsconfig.json:19-20` · `vibecoding/` | `vibecoding/`이 lint·tsc·build·vitest 범위 밖인 것은 코드 파일이 0개(md 81·html 2·pdf 2·ps1 1)라서이지 명시적 제외가 아니다. 백업 사본에 코드 샘플이 들어오면 검사가 갑자기 실패할 수 있다 | `ignorePatterns`와 tsconfig `exclude`에 `vibecoding`을 명시 | 확정 |
| A7-044 | Info | 운영·청소 | `firebase.json:9` · `tests/firestore/firestore.rules.test.ts:120` · `playwright.emulator.config.js:35, 37` · `src/lib/firebase.ts:32, 64` | 에뮬레이터 Firestore 포트 8085가 다섯 곳에 하드코딩돼 있고 rules 테스트는 `FIRESTORE_EMULATOR_HOST`를 쓰지 않는다. `test:rules`·`test:integration`을 로컬에서 동시에 못 돌린다(CI는 직렬) | rules 테스트가 `FIRESTORE_EMULATOR_HOST`를 파싱해 쓴다 | 확정 |
| A7-045 | Info | 주석·운영 | `scripts/run-playwright.js:6-9` | Node 22 이상에서 `--no-experimental-strip-types`를 붙이는 이유가 주석에 없고, 이 옵션이 없을 수 있는 Node 22.0~22.5에서는 실행이 실패할 가능성이 있다(CI·로컬은 22 최신이라 드러나지 않는다) | 이유를 주석으로 남기고 조건을 22.6 이상으로 | 추정 · B3 |
| A7-046 | Info | 청소·운영 | `scripts/generate-pwa-icons.js:5-6, 11-12` | 일회성 아이콘 스크립트가 package.json에 선언되지 않은 전이 의존성 `sharp`에 기대고 npm 스크립트도 없다. 산출 PNG는 커밋돼 있어 재실행은 디자인 변경 때뿐이다 | 머리 주석에 `npx -p sharp node …` 실행법을 적거나, 더 쓰지 않으면 삭제 | 확정 · A0-005 · B2 |

### Important 근거·재현·영향

**A7-001 (Important) — 일정 API 측정 게이트가 저장 경로와 다른 읽기 모델로 판정한다**
- 근거: `measure-schedule-api-load.js:78-82`는 월±1일 조직 전체 `schedules`와 `houseCoachShifts`를 count()로 세고, :112-113에서 단일 변경 최악값 = 월 전체 + 코치 + 대상자별 연간 돌봄코치 최대로 더하며, :14의 기준 1,000을 넘으면 `process.exitCode = 1`을 둔다(:133-136·:148-151). `representativeDailyReads`는 같은 합에서 P95만 바꾼 값이다. 실제 저장은 `routes/schedules.ts:121-140` → `scheduleTransaction.ts:52-71`의 `readScopedSchedules`가 근무자·대상자 축(in 청크)과 ±2일(`TYPE_A_SIBLING_DATE_PADDING`)만 읽고, 코치 근무도 `scopeWorkerIds`로 좁히며, 연간 돌봄코치도 해당 대상자만 읽는다(CLAUDE.md 읽기 예산 규칙 2).
- 재현(계산): CLAUDE.md가 적은 '그 달 근무 ≈6,000건'이면 첫 항만으로 1,000을 넘어 단일 변경 판정은 늘 실패하고, 대표 일 읽기는 ≈6,000으로 35,000 기준을 늘 통과한다. 연간 쿼리의 `.catch`(:96-100)는 인덱스 부재뿐 아니라 모든 오류에서 돌봄코치 전 기간 select로 폴백해 오류를 가린다. 운영 데이터로는 실행하지 않았다.
- 영향: 지금은 release:verify가 이 단계(16단계 중 13번째)에 닿지 않아 드러나지 않았다(10번째의 없는 스크립트 — A1-004, 조사 시점에는 5번째 audit에서 먼저 멈춤). A1-004를 고치면 승인 게이트가 구조적으로 실패해 무시하게 되거나(게이트 불신), 반대로 저장 경로의 읽기 증가를 잡지 못한다. 이 발견이 C-068(A1이 넘긴 '35,000 판정의 적절성')의 답이다.
- 검증: 인용 줄과 계산을 모두 확인해 확정. A1-004와 같은 '승인 게이트가 구조적으로 실패'하는 유형이라 Important를 유지했다.

### 검증에서 하향된 후보

| ID | 읽기 판정 | 검증 판정 | 이유 |
| --- | --- | --- | --- |
| A7-002 | Important | Minor | 메커니즘은 맞다 — firestore 7.11.6 `bulk-writer.js`의 `_enqueue`는 사용자 Promise에 catch-rethrow를 단 새 Promise를 돌려주고 `close()`는 그것을 기다리지 않는다. 검증자가 같은 구조로 다시 재현했다(close 뒤 비동기 작업이 없으면 `runMigration`의 `process.exit(0)`이 먼저 실행돼 exit 0, 있으면 uncaught로 exit 1이고 bump는 실행되지 않음). 하향 이유 셋: ① 증거의 'RESOURCE_EXHAUSTED는 기본 재시도 대상이 아님'은 틀렸다 — BatchWrite의 retry_codes에 들어 있고 최대 10회 재시도한다(일일 쿼터 소진이면 결국 실패하므로 경로 자체는 남는다). ② migrate-roles가 조용히 실패해도 rules의 `rolesOf`와 `getUserRoles`가 `[role]`로 폴백하고, 재실행하면 남은 문서만 다시 백필해 기능 영향이 없다. ③ 근무를 고치는 세 스크립트는 스택과 exit 1로 크게 실패하고 운영자가 드물게 돌리는 일회성 경로다. '재실행해도 이미 고친 행의 bump가 빠진다'는 정확해 A7-007로 따로 둔다. A1-018과 같은 등급 |
| A7-003 | Important | Minor | `git ls-files .claude`와 내용은 맞다. 그러나 커밋 작성자가 소유자와 Claude뿐이라 '모든 협업자'에게 퍼지는 범위는 사실상 소유자 본인의 세션(클라우드 세션 포함)이고 허용 목록은 소유자가 직접 고른 것이다. 노출되는 것은 허용 패턴뿐이고 비밀 값은 없다. 위험한 스크립트는 운영 자격증명이 있어야 동작하고(이 클라우드 환경에는 없다), 마이그레이션·백필은 `--yes` 가드가 있다(예외 migrate-roles는 A1-018). 발견 스스로 실행 경로를 추정이라 적었다. 위생 개선으로는 타당하다 |
| A7-004 | Important | Minor | 인용은 맞다. 그러나 현재 가드는 정상 동작하고(A5가 C-057 검증에서 확인) 결함이 아니라 회귀 방지 공백이다. 현황 패널 무테스트는 A5-015(components/summary/* 무테스트, 자동 생성 패널 `historicalLoadFailed` 분기 시험 밖)와 겹친다. 새 사실은 'useCalendarData 실패 분기 무테스트'와 'carryover.test 주석의 과장' 둘이라 같은 계열(A5-015·A6-027·A2-011)과 등급을 맞췄다 |
| A7-005 | Important | Minor | 공백은 맞다. 근무자 축 테스트는 4건이 아니라 5건(`reportCache.test.ts:377, 386, 394, 405, 414`)이다. 대상자 축 함수(:326-369)는 테스트된 근무자 축 함수(:268-310)를 거의 그대로 옮겨 같은 `monthKeysFromDates`·`readVersions`·`versionsMatch`·`writeCache`를 쓰고 접두사와 where 필드만 다르며, 쓰기 쪽 키(`schedulesClient-c1-…`)는 통합 테스트가 고정해 '익월 누락' 같은 게이트 키 회귀 여지가 작다. `singleFlight`는 18줄 Map 래퍼다. A3 §9가 A7로 넘긴 후속 테스트 항목이고 A3-006·A3-037과 인접해 새 번호는 두되 Minor |
| A7-006 | Important | Minor | 정규식이 실제 오류 문구와 맞지 않는 것은 맞다(호출 13곳: 54·82·84·86·116·126·209·223·245·252·290·341·364, root `error.tsx`가 유일한 오류 경계). 그러나 대부분 호출 뒤에 다음 요소 클릭·단언이 있어 렌더 예외로 error.tsx가 그 구간을 대체하면 타임아웃으로 실패한다. 실제로 놓치는 것은 각 테스트 마지막 호출(:86 '월' 전환 뒤, :116, :126 등) 뒤의 렌더 예외뿐이다. A0-003(대기 시간)과는 다른 사실이다 |

### 기각·중복

기각은 0건이다. 아래는 싣지 않았거나 다른 항목에 합친 것이다.

| 원래 후보 | 묶음 · 원래 심각도 | 처리 | 이유 |
| --- | --- | --- | --- |
| rules 테스트가 계정 비활성화·비로그인·users 쓰기(권한 상승)·레거시 roles 폴백을 검증하지 않는다 | ② · Important | **중복 → A3-021** (검증 판정) | A3-021(Minor, A7 넘김)과 같은 사실이다. 직접 확인한 수치: 44건, `unauthenticatedContext`는 :724 한 곳, `isActive: false`는 :885 한 곳, `legacy-worker`는 :151-152 시드뿐, users 쓰기 시도 0건, reportCaches·reportSources 0건, `get()` 예산 테스트(:408-439)는 schedules·todos만. 추가 항목(비로그인 전 컬렉션 일괄, worker의 clients·todos 읽기, auditLogs·staffAttendance 읽기 거부, scheduleVersions·patterns 10명 청크 예산 — rules:138 주석)은 A3-021 제안에 합친다. relatedTo로 적힌 A3-005(인증 라우트 테스트)는 대응이 맞지 않는다 |
| 2인 동시 지원은 판정 함수에 테스트가 몰려 있고 '쓰기 계약에 표시를 실어야 하는 경로'를 묶어 확인하는 테스트가 없다 | ③ · Important | **중복 → A5-015 · A1-044** (검증 판정, A2-028 관련) | A5-015가 useCalendarDrag·useMonthDelete 무테스트와 '끌기·실행 취소·이달 삭제 되돌리기·근무 창 짝 먼저 전송의 2인 표시 처리'를, A1-044가 patternApply·bulkSchedulePlan·autoRosterPlan의 pairSupport 단언 0건을 이미 적었다. 수치(pairSupport 참조 비테스트 파일 27·테스트 파일 10, `useUndoStack.test` 0건)는 맞다. 새것은 제안 형식뿐이라(`saveSchedules` 페이로드를 `it.each`로 보는 계약 테스트, 구조 테스트의 '`ScheduleInput`을 만드는 파일은 pairSupport를 참조하거나 허용 목록에' 소스 스캔 규칙) A5-015·A1-044 수정안에 합친다 |
| 브라우저 대상자-월 캐시(`client-month-cache.ts`)에 전용 테스트가 없고 jsdom에 indexedDB가 없어 메모리 계층만 탄다 | ③ · Minor | **중복 → A4-005** | TTL·300건 퇴출·`forgetCachedClient`·uid 분리·fake-indexeddb 제안까지 같다. 함께 본 사실: 서비스 테스트의 `clearClientMonthCache({persistent: true})`는 jsdom에서 영속 계층을 비운 것이 아니다 |
| `voucherUsage.ts`(`computeVouchers`·`ltcScheduleAmount`·`costInVoucher`)에 직접 단위 테스트가 없다 | ③ · Minor | **중복 → A2-011** | 같은 함수 목록이다. 정정 하나: A2-011의 '직접 참조는 patternBudgetPlan.test 하나'에서 그 참조(`patternBudgetPlan.test.ts:220`)는 주석이라, `voucherUsage` 모듈을 import하는 테스트는 0건이다 |
| 접근성·핵심 화면 smoke가 비로그인 로그인 화면만 보고 critical만 실패로 센다 | ② · Minor | **중복 → A6-026** | 같은 사실이다. 로그인 실패까지 건너뛰는 skip은 A7-039, CI 미실행 범위는 A7-021에 적었다 |
| 공유 PC 개인정보 토글 2종이 `.env.example`에 없다 | ② · Minor | **중복 → A1-001** | A1-001이 '관련 env 2종은 `.env.example`·CLAUDE.md·runbook에 없다'고 이미 적었다 |
| CLAUDE.md의 '13개 규칙'(실제 14)·'42 tests'(실제 44) | ③ · Info의 일부 · ② 확인 거리 | **중복 → A0-004** | 래칫 주석·skip 부분만 A7-039로 남겼다 |
| 루트 레이아웃 `force-dynamic`(B4 후보로 제안) | ② · 확인 거리 | **기존 A6-089** | 이미 기록돼 있다 |
| `docs/module-index.md:130`의 '89 files / 710 tests' | ① · 확인 거리 | **기존 A1-026** | 이미 기록돼 있다 |

묶음 사이에서 합친 것(같은 문제를 둘 이상의 묶음이 따로 올림): A7-023(② `firebase-admin` 정규식 + ③ 구조 테스트 구멍 셋), A7-021(② CI 범위 설명 + ① smoke 계열 CI 미실행), A7-038(② include 가드 + ③ coverage 부재), A7-019(① 마이그레이션 무테스트 + ② 테스트 품질 표의 'migrate-* 테스트 0'). 반대로 겹쳐 보이지만 나눠 둔 것: A7-002(쓰기 실패 처리)와 A7-007(bump 재실행 복구), A7-020(Playwright 설정)과 A7-042(lint의 `.only` 규칙).

## 4. 읽기 담당이 만든 표

표 안의 '발견 N'은 정리 단계에서 최종 ID로 바꿔 적었다.

### 4.1 스크립트별 안전장치 (①)

| 스크립트 (npm) | 읽는 것 / 쓰는 것 | 읽기 예상치 가드(`--yes`) | `--dry-run` | 멱등성 | 실패 시 부분 반영 | 캐시·신호 bump | 계산 로직 출처 | 비밀값·비고 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `migrate-roles.ts` (migrate:roles) | users 전체 / users.roles set(merge) | **없음**(users 수백 건이라 비용은 작다, A1-018) | O, argv만 인식(npm에서 `--` 없이 주면 실쓰기, A7-010) | O (유효 roles 있으면 건너뜀) | **쓰기 실패가 삼켜져 '완료.' exit 0**(A7-002) | 해당 없음(근무 안 고침) | `domain/access/roles` import | env 자격증명, 출력에 비밀값 없음 |
| `migrate-day-activity-extended.ts` | schedules·patterns(legacy service 쿼리) + clients 전체 / service 변경, clients 한도 필드 이동 | O (count 3개) | O | O (재실행 시 대상 0건) | close() 뒤 쓰기 실패 → uncaught로 bump 전 종료(A7-002), bump 실패는 재실행 복구 불가(A7-007) | `bumpScheduleCacheSources`(근무 행만, patterns·clients는 bump 없음) | 계산 없음 | updatedAt·updatedBy 없음, 감사 로그 없음(A7-011) |
| `migrate-midnight-split.ts` | clients(split==true) + 활동지원·자부담 근무 전체 + holidays / bonusHours·splitBonusAtMidnight·updatedAt·updatedBy | O (count 3개). release-verify가 `--yes`로 우회(A1-005) | O | O (diff 0이면 건너뜀) | A7-002·A7-007과 같다. split 대상자 0명이면 읽은 뒤 조기 종료해 옛 플래그를 못 지움(A7-008, 재현) | `bumpScheduleCacheSources(changed)` | `@/domain/schedule/workCalculation` 직접 import(미러 없음) | 전제조건·잠금 없음(A7-012) |
| `migrate-recalc-surcharge-break.ts` | 활동지원·자부담·돌봄코치·일용근로 근무 전체 + holidays / bonusHours·hours·updatedAt·updatedBy | O (count 2개) | O | O (전체 재계산, 변경분만 씀) | A7-002·A7-007과 같다 | `bumpScheduleCacheSources(changed)` | domain 직접 import(`calcWork`·`allocateTypeADayBonusMinutes`) | 과거 급여 영향 경고는 주석뿐, 백업·감사 강제 없음(A7-011) |
| `backfill-client-names.ts` (backfill:client-names) | clients 전체 + 대상자별 schedules·todos·patterns / clientName | O (전체 또는 `--client-id`별 count) | O (dry-run도 같은 양을 읽음) | O (같은 이름은 건너뜀) | `Promise.all` + finally close로 실패가 예외로 드러난다(유일하게 안전). 단 `--after-client-id` 재시작이 대상자를 건너뜀(A7-009) | 대상자마다 schedules 전체로 bump + `clientNames/all`(stale 0건이어도, A7-013) | 계산 없음 | — |
| `export-firestore-json.js` (backup:export) | 모든 루트 컬렉션 / `backups/…/*.jsonl`, summary.json | O (listCollections + count, `--yes` 없으면 exit 2) | 해당 없음(읽기 전용) | O (실행마다 새 폴더, `--out` 재사용 시 덮어씀) | 오류 시 부분 파일이 남고 summary.json이 없어 불완전 표시 | 해당 없음 | 자체 직렬화(Timestamp만) | 자격증명 복사본(A7-030), 덤프 권한 기본값·복원 스크립트 없음(A7-033), 파생 컬렉션까지 읽음(A7-032) |
| `check-roles-data.js` (check:roles) | users 전체(읽기) | 없음(수백 건) | — | O | — | — | `VALID_ROLES` 사본(A7-030) | 문제 있으면 exit 1 |
| `measure-schedule-api-load.js` (measure:schedule-api) | schedules·houseCoachShifts count() 수십 회 + 돌봄코치 연간 select(clientId) | 없음(count 위주) | — | O | 폴백 catch가 모든 오류를 삼킴 | — | 저장 경로와 다른 읽기 모델(**A7-001**) | 임계 1,000/35,000이 구조적으로 무의미 |
| `measure-read-budget.js` (measure:read-budget) | users·clients·todos·patterns count + 돌봄코치 연간·월 근무·활성 clients 문서 실제 수신(≈7~9천 건) | **없음**(A7-014) | — | O | — | — | 손으로 적은 상수 모델(28 vs 27) | 경보 35,000 / 실패 50,000 |
| `release-verify.js` (release:verify:*) | 하위 npm 스크립트 16단계, `artifacts/release-gates/`에 기록 | 마이그레이션 dry-run에 `--yes`를 붙여 우회 | dry-run 단계 포함 | — | `spawnSync` 1MB 초과 시 ENOBUFS(A7-015), :64의 없는 스크립트로 늘 실패(A1-004) | — | — | production 읽기 전용 가드는 죽은 코드(A7-040) |
| `role-smoke.js` / `role-smoke-core.js` (smoke:remote*) | 원격 HTML 4개 + 역할 4종 로그인 후 POST 3건(빈 본문 400/403 기대) | 해당 없음(쓰기 없음) | — | O | — | — | — | 비엄격은 env 없으면 경고 후 exit 0(A7-035), 자격증명은 env로만, 응답 본문 200자만 출력 |
| `vercel-readiness.js` / `readiness-core.js` | 로컬 env·저장소 파일 점검 | — | — | O | — | — | — | 배포 환경이 아닌 셸 env 검사, SA `project_id` 미대조(A7-016) |
| `local-http-smoke.js` (smoke:http) | next dev를 임시 포트에 띄워 6개 라우트 + manifest 확인 | — | — | O | 자식 프로세스 정리(SIGINT·exit) | — | — | 더미 Firebase env, CI 미실행(A7-021) |
| `seed-e2e.js` | 에뮬레이터에 계정·대상자·근무 시드 | 에뮬레이터 env 없으면 exit 1(안전) | — | O (set 덮어쓰기, 사용자 있으면 updateUser) | 부분 시드는 다음 실행이 덮어씀 | — | — | 비밀번호 test1234는 에뮬레이터 전용 |
| `run-playwright.js` | Playwright CLI 래퍼 | — | — | O | — | — | — | 타입 스트리핑 플래그 이유 주석 없음(A7-045) |
| `generate-pwa-icons.js` | 아이콘 PNG 생성(일회성) | — | — | O | — | — | — | npm 스크립트 없음, sharp 미선언(A7-046) |
| `lib/migrationRunner.ts` | parseDryRun·bumpScheduleCacheSources·confirmEstimatedReads·runMigration | — | parseDryRun은 fail-open(A7-010) | — | bump는 400건 batch 순차 commit, 롤백 없음(A7-007) | 조직·대상자·근무자 게이트 + scheduleVersions를 저장 경로와 같은 함수로 | `@/server` 함수 재사용, 테스트로 키 고정 | `tests/scripts/migrationRunner.test.ts` |
| `lib/firebaseAdmin.ts` | getMigrationDb | — | — | — | — | — | — | `FIRESTORE_EMULATOR_HOST`면 자격증명 없이 에뮬레이터에 연결, 대상 프로젝트 출력 없음(A7-011) |

**package.json scripts ↔ 파일 ↔ 호출처**

| npm 스크립트 | 파일 | 존재 | 호출처 |
| --- | --- | --- | --- |
| smoke:http | local-http-smoke.js | O | 수동(CI 미실행) |
| smoke:remote / :roles / :preview / :production | role-smoke.js(+core) | O | release-verify는 :preview·:production만 |
| smoke:vercel-readiness(:strict) | vercel-readiness.js(+core) | O | release-verify는 :strict |
| migrate:roles · day-activity-extended · midnight-split · recalc-surcharge-break | migrate-*.ts | O | release-verify는 앞 세 개(recalc는 미포함) |
| backfill:client-names | backfill-client-names.ts | O | 수동 |
| backup:export | export-firestore-json.js | O | 수동 |
| check:roles | check-roles-data.js | O | release-verify |
| measure:schedule-api / measure:read-budget | measure-*.js | O | release-verify는 전자만 |
| release:verify:preview / :production | release-verify.js | O | 수동(:64의 `migrate:type-a-bonus-cap`은 **없음**, A1-004) |
| test:e2e:emulator | seed-e2e.js + run-playwright.js | O | CI emulator job |
| test:e2e:local / :remote / test:a11y | run-playwright.js | O | 수동(CI 미실행) |
| (없음) | generate-pwa-icons.js | 파일만 | 일회성 |

### 4.2 CI 게이트 (`.github/workflows/ci.yml`, ②)

| 검사 | 막는 것 | 못 막는 것 |
| --- | --- | --- |
| `npm run lint` (`eslint . --max-warnings=0`, static) | 루트 9·scripts 20·src 553·tests 10 파일의 next/core-web-vitals + typescript 규칙, 미사용 변수(warn → 실패), react-hooks, jsx-a11y 6규칙 | 타입 오류, `.only`·skip·고정 대기 같은 테스트 품질(A7-042), 보안 lint. vibecoding은 코드 파일이 없어 범위 밖(명시적 제외 아님, A7-043) |
| `npx tsc --noEmit` (static) | src 553·scripts/*.ts 9·tests/*.ts 6·루트 ts 4의 strict 타입 | `.js`(scripts 11·tests/e2e·설정) 미검사, `noUncheckedIndexedAccess` 꺼짐, `@types/react` 18이라 React 19 타입 변화 미반영(A7-031) |
| `npm test` (`vitest run`, 148 files·1386 tests, 약 18초) | 순수 로직·훅·구조 규칙 14개·서버 단위·scripts 순수 코어 3종 | Firestore 상호작용, 브라우저, migrate-* 본체(A7-019), 커버리지 하한, include 밖에 놓인 새 테스트(A7-038), domain의 `firebase-admin` import(A7-023) |
| `npm run build` (static) | 컴파일, tsconfig 전체 타입 검사(tests·scripts 타입 오류도 차단), Next lint(src) | Firebase env 없이 빌드해 런타임 env 누락, 런타임 렌더 예외 |
| `git diff --check` (static) | 사실상 없음 — 깨끗한 작업 트리라 대상이 없다(A7-022) | PR 커밋의 공백 오류 |
| `npm run test:rules` (emulator, 44건) | 역할별 읽기 범위, 쓰기 전면 차단, `get()` 20회 예산(schedules·todos) | 비활성 계정, 비로그인 대부분, users 쓰기(권한 상승), 레거시 roles 폴백, worker의 clients·todos 읽기, auditLogs·staffAttendance 읽기, reportCaches·reportSources(A3-021), 복합 인덱스(A7-028) |
| `npm run test:integration` (emulator, 35건) | 근무 저장·삭제 트랜잭션(겹침·가산 캡·형제 재배분·캐시 게이트·신호·공휴일 색인 폴백), 급여·자부담 좁힌 조회 동등성 | 인증·권한(`requireScheduleEditor` 스텁), 락·레이트리밋(A7-036), `/api/schedules` 외 라우트 20여 개(A3-005~008), HTTP 파싱 오류 |
| `npm run test:e2e:emulator` (emulator, 13건, desktop Chromium, `next dev`) | 로그인·메뉴·뷰 전환·근무 추가/삭제·2인 지원·staff 범위·저장·도움말·모바일 레이아웃 수치 | 렌더 예외(A7-006), 접근성(A6-026), 태블릿·모바일 프로젝트, 프로덕션 빌드 동작, 인쇄·엑셀, `.only`와 실패 증거(A7-020) |
| Upload Playwright report (`if: failure()`) | (의도) 실패 증거 보존 | 리포터 `list`·재시도 0이라 `playwright-report/` 없음, `test-results/`엔 숨김 파일뿐 → 사실상 빈 업로드(A7-020) |
| **CI에 없는 것** | — | `smoke:http`·`test:e2e:local`(A7-021), `test:a11y`(원격 URL 필요, A6-026), `smoke:vercel-readiness`, `smoke:remote*`, `release:verify*`(audit 포함, 수동), `check:roles`, `measure:*`, `npm audit`·Dependabot(A7-018), 마이그레이션 에뮬레이터 실행(A7-019) |

### 4.3 저장소 `tests/` 품질 (②)

| 파일 | 줄 · 건수 | 검증하는 것 | 평가 |
| --- | --- | --- | --- |
| `tests/firestore/firestore.rules.test.ts` | 924 · 44 | 역할별 읽기 범위, 직접 쓰기 차단, 20회 get 예산, 디렉터리 요약 경계 | 좋음. 비활성·비로그인·users 쓰기·레거시 폴백 공백(A3-021). '스키마 검증' 쓰기 거부는 중복·낡은 이름(A7-037) |
| `tests/integration/schedules.route.test.ts` | 731 · 33 | 실제 트랜잭션: 겹침·2인 지원·가산 캡·삭제 형제 복원·월 게이트·증분=전체·신호·겸직 | 매우 좋음. 인증 스텁, 락·레이트리밋 삭제, 부등식 단언 2곳(A7-036) |
| `tests/integration/reportCache.route.test.ts` | 111 · 2 | 좁힌 조회 = 전체 조회 요약 동등성 | 좋음(같은 도메인 함수를 기대값으로 쓰는 동등성 검사) |
| `tests/e2e/calendar.emulator.spec.js` | 365 · 13 | 로그인 후 실제 흐름 13개 | 가치 높음. 오류 검출기 무력(A7-006), 시드 공유·순서 의존·`next dev` 우회(A7-027) |
| `tests/e2e/critical-pages.spec.js` | 30 · 4 + 조건부 skip 1 | 4개 경로 콘솔 오류·가로 넘침 | 비로그인 로그인 화면 위주(A6-026), 로그인 후 검사는 SMOKE 계정이 없으면 늘 skip이고 로그인 실패도 skip(A7-039), CI 없음(A7-021) |
| `tests/e2e/a11y.spec.js` | 21 · 4 | axe wcag2a/aa critical만 | 얕음(비로그인·critical만·domcontentloaded 직후, A6-026), CI 없음 |
| `tests/e2e/helpers.js` | 46 | 공용 수집기·로그인 | :19 정규식도 실제 오류 문구와 불일치(콘솔 오류 수집이 따로 있어 덜 위험, A7-006) |
| `tests/scripts/deploymentReadiness.test.ts` | 109 · 4 | readiness-core 순수 판정 | 좋음. `failureCount` 2·3 고정이 목·구현 세부에 묶임(A7-029), 키 파싱 오류·프로젝트 불일치 케이스 없음(A7-016) |
| `tests/scripts/migrationRunner.test.ts` | 109 · 6 | 게이트 bump 키·배치 400건·가드 | 좋음. 스크립트 본체(migrate-*) 테스트 0(A7-019) |
| `tests/scripts/roleSmokeConfig.test.ts` | 52 · 3 | role-smoke 순수 설정 | 단순·적절. `toHaveLength(3)`은 목록을 늘릴 때 같이 고칠 것 |

### 4.4 단위 테스트 표본 품질 (③)

| 파일 | 케이스(vitest list) | 실제 동작·경계 검증 | 구현 복제·오동작 고정 | 주요 약점 | 판정 |
| --- | ---: | --- | --- | --- | --- |
| `src/architecture/architecture-boundaries.test.ts` | 14 | 레이어 방향·라우트 어댑터·`/api` 경로 대조·순환·1행 주석·600줄 래칫을 소스 스캔으로 강제 | 없음 | 구멍 셋(A7-023), 래칫 상한이 정적(A7-039·A5-051) | 양호(현재 위반 0) |
| `src/domain/schedule/workCalculation.test.ts` | 36 | 손계산 기대값(근거 주석), 휴게 계단·30분 격자·야간/일요일 비합산·4h 캡·LTC 단가 91,104/105,120원 | 자부담 = 활동지원 `toEqual` 반복은 사양 선언이지만 같은 코드 경로라 약함 | 자정 넘김 요일 비대칭 조합 없음(A7-025) | 양호 |
| `src/domain/schedule/overlap.test.ts` | 37 | 서비스 조합 매트릭스, 기관 서비스 동시 담당, 2인 지원 진리표·정원 3·교대·자정 넘김·인력 축 불변 | 없음(메시지 문구 일부 결합) | 06:00 맞닿음·공백 인력 없음(A7-025) | 양호 |
| `src/domain/schedule/pairSupport.test.ts` | 9 | 짝 탐색·함께 표시 계획·정원·외톨이 표시 | `undefined as unknown as string`으로 신규 id 모사(타입 우회) | 소비처(저장 경로)와 만나지 않음(A5-015·A1-044) | 양호 |
| `src/domain/client/carryover.test.ts` | 19 | 연도 경계 리셋, 시작 연도 시드, 월말 자정 분할, 레거시 폴백, 가산 소진 | 빈 이력 360h 고정은 순수 함수 특성이며 호출부 가드를 지키지 못함(A7-004) | 확장형(주간활동) 차감 입력이 없음(A2-002) | 양호하나 사고 회귀 방어 미달 |
| `src/domain/access/roles.test.ts` | 13 | 겸직 합집합·레거시 폴백·coach 전체 읽기 불가·정규화 | 없음 | admin 양성 케이스·rules 동치 검증 없음 | 양호 |
| `src/domain/audit/auditLog.test.ts` | 11 | 화이트리스트 요약과 비밀번호·메모 누출 부재 단언 | `expireAt: expect.any(Date)`는 값 미검증 | TTL 730일, pairSupport 요약, update 액션(A7-026) | 보통 |
| `src/domain/voucher/voucherUsage.ts` | 0(전용 테스트 없음) | 간접 호출뿐(`computeVouchers`만) | — | `ltcScheduleAmount`·`costInVoucher`·59h 경계·활동지원만 합산 규칙 미고정(A2-011) | 공백 |
| `src/server/cache/reportCache.test.ts` | 25 | 가짜 DB가 읽기 횟수·범위를 기록, 월·대상자·공휴일·근무자 축 무효화 | 읽기 범위 날짜는 구현 파생(의도적) | 대상자 월 캐시 0건(A7-005), 집계 결과는 보지 않음(monthlyUsage.test 담당) | 양호(공백 1) |
| `src/server/cache/scheduleMonthGate.test.ts` | 6 | 달별 1건·대상자 맵·미상 변경 시 맵 생략·변경 대상자 계산 | 없음 | — | 양호 |
| `src/services/client-month-schedules.service.test.ts` | 11 | 월 카운터 신호·캐시·30명 청크·폴백·권한 밖·5분 갱신·포커스 재요청 없음 | 없음 | 구독 해제 미검증(A7-024), IndexedDB 계층 미실행(A4-005) | 양호 |
| `src/features/calendar/components/useCalendarData.test.tsx` | 6 | 무스코프 구독 금지·레이어 꺼짐 시 구독 없음 | 빈 배열 `every`는 구독이 없어도 참(A7-024) | rerender·해제·coach·실패 경로 없음(A7-004·A7-024) | 보통 |
| `src/features/calendar/components/useScenarioEditor.test.tsx` | 5 | 디바운스 중 언마운트 저장, 실패 시 confirm 유지 | 언마운트 단언 `{year:2026, month:8}`은 버그가 있어도 같은 값 | props 고정(rerender 0) — A5-001 | 보통 |

### 4.5 앞 단계 Important를 테스트가 못 막은 이유 (③)

| 유형 | 해당 발견 | 이 표본에서의 근거 |
| --- | --- | --- |
| 순수 함수만 촘촘하고 호출부·계약 테스트 없음 | A2-005, A2-006, A2-007, A5-003, A3-005~A3-008 | pairSupport 참조 비테스트 파일 27 vs 테스트 파일 10, server 라우트 3/36, bulk·auto·CSV 테스트의 pairSupport 0건 |
| 픽스처가 내부 필드를 주입해 불일치를 가림 | A2-004 | 발견 문서가 직접 지적(시니어 한도 직접 주입) |
| 두 계산이 같은 테스트에서 만나지 않음 | A2-002 | carryover.test에 확장형 입력이 없고 clientMonthSummary.test는 월 한도(①)만 본다 |
| 훅 테스트가 props·시간을 고정 | A5-001 | useScenarioEditor.test의 rerender 0건 |
| 양쪽을 목으로 막아 만나지 않음 | A3-003, A6-004 | useCalendarData.test가 `fetchMonthlyUsage`를 성공 목으로, 서비스 테스트가 firebase/firestore 전체를 목으로 막는다 |
| 화면 계층 테스트 0건 | A6-001~A6-006·A6-008 | HouseCoachModal·PayrollPanel·SelfPayPanel·DashboardView·HolidayPanel·ClientList 등 이름 참조 0건 |

계층별 테스트 파일 / 소스 파일 수(③ 집계): domain 72/85, server 11/56(routes 3/36 — parse-availability·parse-roster·worker-summary), services 8/25, features 44/153, components 2/14, utils 5/6, lib 0/2, app 0/52.

### 4.6 테스트 위생 집계 (③, src·tests·e2e·scripts 전체 grep)

| 항목 | 개수 | 비고 |
| --- | ---: | --- |
| `.skip`(조건부 포함) | 1 | `tests/e2e/critical-pages.spec.js:19`, 로그인 실패도 건너뜀(A7-039) |
| `.only` / `fit` / `fdescribe` | 0 | |
| `.todo` / `xit` / `xdescribe` / `skipIf` / `runIf` / `fixme` | 0 | |
| `waitForTimeout` | 0 | e2e 8초 대기는 A0-003으로 별도 보고 |
| 테스트 안 `setTimeout` | 2 | 둘 다 `flush = setTimeout(0)` 한 틱 |
| 가짜 타이머 사용 파일 | 1 | useScenarioEditor.test.tsx |
| 단언 토큰이 없는 케이스 | 0 | 약 1,322 블록 스캔 |
| 스냅샷 단언 | 0 | |
| 약한 단언(toBeDefined 18 · toBeTruthy 35 · `not.toThrow()` 16) | 69 | 그 밖에 toBeFalsy 1, 인자 없는 `toHaveBeenCalled()` 60 |
| coverage 설정·임계 | 없음 | vitest.config.ts·package.json(A7-038) |

### 4.7 설정 파일 점검 (②)

| 파일 | 상태 | 위험·메모 |
| --- | --- | --- |
| `package.json` | scripts 27개, `overrides`로 uuid 정리 | `@types/react` 18 ↔ React 19.2.5, `@types/node` 20 ↔ Node 22, `engines` 없음(A7-031), eslint 8(EOL), 사용처 0 devDependency 1개(A0-005). 커밋된 `npm run *` 허용과 결합된 운영 쓰기 스크립트 노출(A7-003) |
| `vitest.config.ts` · `vitest.emulator.config.ts` · `vitest.setup.ts` | include로 에뮬레이터 테스트를 정확히 분리, RTL cleanup 보강 | 고아 테스트 가드·coverage 없음(A7-038), `@` 별칭이 tsconfig와 3중 복제 |
| `playwright.config.js` · `.emulator` · `.remote` | 3종 모두 `list` 리포터 | `forbidOnly`·`retries` 없음(A7-020), emulator는 desktop 1개 프로젝트, `reuseExistingServer`는 로컬에서 켜짐 |
| `next.config.js` | `optimizePackageImports`만 | 보안 헤더·`poweredByHeader` 없음(A0-008) |
| `tsconfig.json` | strict, `include **/*.ts(x)`, `exclude node_modules` | tests·scripts·설정 ts가 빌드 타입 검사에 들어감(의도된 기본값), `.js` 미검사, vibecoding 명시 제외 없음(A7-043) |
| `.eslintrc.json` | next/core-web-vitals + next/typescript | `overrides` 없음(파일별 disable 10개, A7-042), `.only` 규칙 없음, ignorePatterns는 next-env.d.ts뿐 |
| `tailwind.config.js` · `postcss.config.js` | content는 `./src/**`만 | 문제 없음 |
| `firebase.json` | firestore·auth 에뮬레이터 127.0.0.1:8085/9099, rules·indexes 연결 | UI·다른 에뮬레이터 없음(적절), `.firebaserc` 없음(배포는 `--project` 필요), 포트 하드코딩 다섯 곳(A7-044) |
| `.gitignore` | `*.env`·`.env*.local`·`backups/`·`artifacts/release-gates/`·`.claude/worktrees/` | `.env.production`·`.env.development`·`.env.test`·서비스 계정 JSON 미무시(A7-017), `.claude/settings.local.json` 미무시(A7-003) |
| `.env.example` | 값 비움, GEMINI 서버 전용 경고 있음 | 공유 PC 캐시 토글 2종 누락(A1-001) |
| `.claude/settings.local.json` | git 추적 중 | `npm run *`·`gh auth *`를 승인 없이 허용(A7-003) |

## 5. 앞 단계에서 넘어온 확인 거리

| ID | 결과 | 근거 |
| --- | --- | --- |
| A0-001 · A0-002 | **재확인** | `npm audit --omit=dev` 재실행으로 같은 숫자: 운영 15건(critical 2: next·websocket-driver, high 11, moderate 2), 전체 71건. next 15.5.20에 걸리는 범위는 <15.5.24·<=15.5.27이고 범위 안 갱신(15.5.28 이상)이 된다. Server Actions(`use server` 0건)와 `next/image`(0건)를 쓰지 않아 해당 권고의 실제 노출은 제한적이다(추정). CI에 audit·Dependabot이 없어 자동 알림 경로가 없다(A7-018) |
| A0-003 | **미병합 확인** | PR #74 브랜치(`origin/ccr-84e7cb4b-e2e-timeout`, `c80325f`)의 변경은 `playwright.emulator.config.js`의 `expect.timeout` 8,000 → 20,000 한 줄과 changelog·errors 문서다. master는 아직 8,000(:45)이다. 고친 뒤에도 trace·리포트가 남지 않아(A7-020) 다음 실패의 증거가 없고, `login()`의 최대 3초 대기와 이중 로드 우회(:20-31)는 그대로다(A7-027) |
| A0-004 | **재확인** | `CLAUDE.md:205` '(42 tests)'는 실제 `it` 44건과 다르고(:56의 44는 맞다), `CLAUDE.md:103` '13개 규칙'은 실제 14개다. 통합 35 = schedules 33 + reportCache 2, e2e 13은 일치. vitest 148 files / 1386 tests는 로컬 재현으로 통과(17.6초). 테스트 출력에 Gemini 오류·구독 오류 `console.error` 소음이 남지만 실패는 아니다 |
| A0-005 · A0 §7 | **재확인 + 답** | `@testing-library/user-event`는 import 0건. 같이 0건으로 보이지만 쓰이는 것: `@testing-library/dom`(RTL 16 peer), `jsdom`(`// @vitest-environment jsdom`), `tsx`(migrate·backfill 5개 스크립트). `clsx`는 7개 파일이 쓴다(A1-057). `sharp`는 선언되지 않은 전이 의존성이다(A7-046). '`@types/react` 18 유지 이유'는 코드에서 보이지 않는다 — 19 타입으로 src 전체 오류 0건(A7-031) |
| A0-008 | **설정 쪽 확정** | `vercel.json`·`middleware.ts`·`src/proxy.ts` 없음, `next.config.js`에 `headers()`·`poweredByHeader` 없음, 저장소 어디에도 CSP·X-Frame-Options·HSTS·Referrer-Policy·Permissions-Policy 문자열이 없다. `src/app/layout.tsx:57`의 상수 inline 스크립트(글자 크기 부트스트랩) 때문에 CSP를 도입하면 nonce·해시가 필요하다. 판정은 B5 |
| A1-004 | **재확인 + 보강** | `release-verify.js` 단계는 16개이고 :64(10번째)의 `migrate:type-a-bonus-cap`만 package.json에 없다(나머지 단계의 npm 스크립트는 전부 있다). 조사 시점에는 그보다 앞선 5번째 `npm audit --audit-level=high`(:59)가 exit 1이라 거기서 먼저 멈춘다(권고 DB 기준). 6번째 `git diff --check`(:60)는 깨끗한 트리에서 무의미하다(A7-022). 실패 실행에는 result.json이 없다(A7-040). 문서가 안내하는 `npm run` 이름 중 package.json에 없는 것은 이 1건뿐이다(`docs/changelog.md:781`) |
| A1-005 | **세분화** | 비싼 쪽은 midnight-split(활동지원·자부담 전 기간 + holidays)이다. day-activity dry-run은 legacy service 쿼리(0건) + clients 전체 + patterns라 상대적으로 싸다. midnight-split은 split 대상자가 0명이어도 근무 전체를 읽은 뒤 끝난다(A7-008, 에뮬레이터 재현). dry-run 출력이 1MB를 넘으면 ENOBUFS(A7-015). :62 roles는 `--yes` 없이(가드 자체가 없다), :63·:65는 `--yes`로 부른다 |
| A1-010 | **확인 + 남은 것** | 마이그레이션 TS 5개가 domain을 직접 import하고 에뮬레이터에서 tsx로 실제 실행됐다. `migrationRunner.test.ts`도 TS를 직접 import한다. 남은 것은 `.js` 4개의 `buildCredential` 복사본과 `VALID_ROLES` 사본(A7-030). A2·A3가 넘긴 '`.js` 미러와 원본 계산 대조'는 미러가 없어 대조할 대상이 없다 |
| A1-018 | **재확인·재현** | migrate-roles는 가드 없이 users 전체를 읽는다(수백 건이라 비용은 작다). 에뮬레이터에서 `--dry-run`만으로 실행됐고, npm에서 `--` 없이 `--dry-run`을 주면 argv로 전달되지 않아 실제 쓰기가 된다(A7-010). 쓰기 실패가 삼켜져 exit 0이 된다(A7-002). measure의 폴백은 인덱스 부재뿐 아니라 모든 오류에서 돌봄코치 전체를 읽는다(A7-001). 커밋된 `.claude/settings.local.json`이 `npm run *`를 승인 없이 연다(A7-003) |
| A1-001 · A1-026 | **재확인** | 공유 PC 토글 2종은 `.env.example`에 여전히 없다(기본값: 영속 캐시 켬, 로그아웃 때 안 비움). `docs/module-index.md:130`의 '89 files / 710 tests'는 그대로 낡았다 |
| A3-005 ~ A3-008 | **테스트 쪽 사실** | scripts는 서버 라우트를 부르지 않고 `@/server/cache/*`·`scheduleVersions`의 bump 함수만 재사용하며, 이 함수들은 `migrationRunner.test.ts`가 간접으로 덮는다. 통합 테스트는 인증 스텁(:22)과 매 테스트 락·레이트리밋 문서 삭제(:95-99, :134)로 이 둘을 관찰하지 못하고(A7-036), 다루는 라우트는 `/api/schedules` POST·DELETE와 급여·자부담 요약뿐이다. server 라우트 테스트 파일은 36개 중 3개다 |
| A3-021 | **같은 사실 재발견** | ②의 Important 후보가 검증에서 A3-021 중복으로 판정됐다(§3 기각·중복). 보강 항목은 A3-021 제안에 합친다 |
| A3 §9 넘김 | **일부 확인** | 구조 테스트 정규식(A3-047)과 `server/**`의 firebase-admin 직접 import(A3-041)는 A7-023의 규칙 확장과 함께 고친다. 복합 인덱스 정적 점검은 A7-028. 마이그레이션이 `queueScheduleMonthGateBumps` 경로를 쓰는지(C-024)는 C-066 일치. '에뮬레이터가 못 잡는 쓰기 500건' 점검은 이 단계에서 보지 않았다 |
| A2 §9 넘김 | **일부 확인** | `.js` 미러 대조는 대상 없음(A1-010). 가산 재배분 보조 함수가 통합 테스트에만 있다는 점(A2-028)은 다시 보지 않았다 |
| A4 §9 넘김 | **일부 확인** | A4-005는 ③이 같은 사실을 다시 찾아 중복 처리했다. A4-018(services 테스트 공백)·auth-context 테스트(A4-001)·1행 경로 주석 필수화(A4-022)·services의 UI 라이브러리 import 금지(A4-024)는 이 단계 읽기 범위 밖이라 보지 않았다 — A4-024의 규칙 확장은 A7-023과 같은 파일이다 |
| A5 §9 넘김 | **일부 확인** | A5-015는 ③의 2인 지원 계약 후보가 중복으로 합쳐졌다. 인증 후 axe는 A6-026과 같다. UnifiedCalendar 래칫(A5-051)은 상한이 자동으로 줄지 않는 정적 값(625 vs 현재 624)임을 확인했다(A7-039). 메뉴 바깥 클릭 Playwright(A5-011)·1행 경로 주석 필수화(A5-055)는 보지 않았다 |
| A6 §9 넘김 | **확인** | `test:a11y`는 `playwright.remote.config.js`(원격 URL 필수)로만 돌아 CI에서 돌릴 수 없는 구조이고(package.json:33), 로컬 서버 설정에는 연결돼 있지 않다. `test:e2e:local`·`smoke:http`도 CI에 없다(A7-021). 화면 테스트 공백이 생긴 이유는 §4.5로 분류했다 |
| 계획 §2 vibecoding | **확인** | lint·tsc·build·vitest 어디에도 섞이지 않는다 — 코드 파일이 0개라서이고 명시적 제외는 없다(A7-043) |

그 밖에 함께 확인한 것:

| 항목 | 결과 |
| --- | --- |
| lint·tsc 범위 | eslint 대상은 루트 9·scripts 20·src 553·tests 10 파일, 오류·경고 0. tsc 대상은 src 553·scripts 9(.ts만)·tests 6·루트 4(vitest 설정 3 + next-env)·`.next` 11. `next build`가 같은 tsconfig로 타입 검사해 tests·scripts의 타입 오류도 배포 빌드를 막는다. `.js`(scripts 11·tests/e2e·설정)는 lint만 받는다(`allowJs`는 켜져 있으나 `checkJs`·include에 .js 없음) |
| package.json ↔ scripts | 1:1로 맞는다. scripts 20개 중 npm에서 안 부르는 것은 `generate-pwa-icons.js`(일회성)와 `role-smoke-core`·`readiness-core`(라이브러리)뿐이다. release-verify는 tsc·test:integration·smoke:http를 돌리지 않는다(문서 쪽은 A1-033) |
| 고아 테스트 | src 145 + tests 10 = 155 파일이 vitest 148 · 에뮬레이터 3 · e2e 4로 모두 어느 설정에 속한다(A7-038은 재발 가드 부재) |
| roles 정규화 순서(③ U-07) | `getUserRoles`는 순서를 보장하지 않고 `normalizeRoles`만 권한 순으로 정렬한다. CLAUDE.md의 '`role` = `roles[0]`'은 저장 시 정규화가 전제다(`primaryRole`은 입력 순서와 무관하게 최고 권한을 돌려준다) |
| IndexedDB 잔존(③ U-08) | `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`일 때만 로그아웃 때 비운다 — A4-006·A1-001과 같은 사실 |
| B4 후보(② 제안) | 루트 레이아웃 `force-dynamic`은 이미 A6-089 |

## 6. A1 주장 대조 결과

`A1-주장목록.md`의 A7 절 7건과, 읽기 담당이 함께 확인한 CLAUDE.md·ci.yml 서술 10건을 대조했다. 묶음 사이에 판정이 갈린 것은 근거를 합쳐 하나로 정했다(① '확인 불가'는 범위 밖이라는 뜻이라 다른 묶음 판정을 따랐다).

| 구분 | 일치 | 부분 일치 | 불일치 | 확인 불가 | 합계 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A1 표 (C-065~C-071) | 1 | 6 | 0 | 0 | 7 |
| 추가 서술 | 4 | 2 | 4 | 0 | 10 |
| **합계** | **5** | **8** | **4** | **0** | **17** |

- **C-065 부분 일치 → A1-044 · A5-015** — '새 근무 경로는 표시를 만들지 않는다'를 고정하는 단언은 `monthCopy.test.ts`뿐이다. patternApply·bulkSchedulePlan·autoRosterPlan·CSV 파서 테스트는 0건(② ③ 같은 결과). 판정 함수 쪽 테스트는 촘촘하다.
- **C-066 일치** — `bumpScheduleCacheSources`가 저장 경로와 같은 함수로 세 축 게이트와 `scheduleVersions`를 올리고, 근무를 고치는 스크립트 네 개가 모두 쓴다(②는 헬퍼만 봐 '부분'이라 했고 ①이 호출처를 확인했다). 단 실패 경로에서는 복구되지 않는다(A7-002·A7-007).
- **C-067 부분 일치 → A1-018 · A1-005 · A7-010 · A7-013** — 가드와 `--dry-run`의 같은 읽기량, 하루 경계는 맞다. migrate-roles 가드 없음, release:verify `--yes` 우회, fail-open dry-run 인식, 쓰기 수 미집계가 어긋난다.
- **C-068 부분 일치 → A7-001** — count()·select·폴백 구조는 맞고, 폴백이 모든 오류에서 돌며 판정 기준이 저장 경로와 맞지 않는다.
- **C-069 부분 일치 → A1-004 · A7-015 · A7-040** — 산출물 폴더와 gitignore는 맞고, 끝까지 돌지 못한다.
- **C-070 부분 일치 → A7-023** — 사실은 맞고 게이트가 `firebase-admin`을 못 막는다.
- **C-071 부분 일치 → A6-026 · A7-021** — 스크립트·spec은 있고 `/help`·`/settings/{화면}`을 덮지 않으며 CI에서 돌지 않는다.
- 추가 서술 일치: CLAUDE.md:55 'vitest 148 files / 1386 tests'(로컬 재현), CLAUDE.md:56 'test:rules 44 · test:integration 35 · test:e2e:emulator 13'(코드 개수), CLAUDE.md:103-104 '순환 참조 0건·1행 경로 주석 일치·신규 파일 600줄 상한을 테스트가 막는다'(상대 import까지 넣어도 순환 0), CLAUDE.md:48 '에뮬레이터 테스트는 `vitest.emulator.config.ts`로 분리'(고아 0).
- 추가 서술 부분 일치: CLAUDE.md:273 '`carryover.test.ts`가 이 방향을 고정' → A7-004(순수 함수 특성만 고정), CLAUDE.md:45·ci.yml의 `git diff --check` 게이트 → A7-022(명령은 있고 대상이 없다).
- 추가 서술 불일치: CLAUDE.md:205 '42 tests' → A0-004, CLAUDE.md:103 '13개 규칙' → A0-004, CLAUDE.md:51 'CI가 매 푸시마다' → A7-021, ci.yml:5 '원격 자격증명 없이 돌릴 수 있는 것 전부' → A7-021.

## 7. 예비 점수 (A7 범위, 100점)

최종 점수는 A8에서 전 단계를 합쳐 정한다. 아래는 이 단계 발견만 본 예비값이다. 2026-07-15 평가(`docs/code-review.md`)는 테스트 76·문서·운영 68이었고, 앞 단계 테스트 예비값은 A2 68 · A3 55 · A4 50 · A5 45 · A6 35, A1의 문서·운영 예비값은 72다.

| 축 | 예비 점수 | 이유 |
| --- | ---: | --- |
| 테스트 | 62 | 단위 1386건이 18초에 돌고 `.only`·`.todo`·고정 대기·단언 없는 케이스가 0건이며, 에뮬레이터 테스트를 별도 설정으로 분리해 고아 테스트가 0건이다. 통합 테스트는 과거 버그를 정확값으로 고정하는 이 저장소에서 가장 좋은 테스트이고, 도메인 테스트는 근거가 달린 손계산 기대값을 쓰며, 구조 테스트 14개가 레이어를 강제한다. 감점은 게이트가 말한 것보다 약하다는 점이다 — e2e 오류 검출기(A7-006), `git diff --check`(A7-022), 구조 테스트 정규식(A7-023), Playwright CI 설정(A7-020), 이월 사고의 회귀 테스트(A7-004). 회귀 방어가 순수 함수에 몰려 호출부·계약 테스트가 없어 앞 단계 Important 다수가 기존 테스트를 통과했고(§4.5, server 라우트 3/36), 마이그레이션 본체·`.js` 스크립트·대상자 월 캐시·`singleFlight`는 테스트가 0이다(A7-019·A7-030·A7-005) |
| 문서·운영 | 58 | 읽기 예상치 가드(`confirmEstimatedReads`)와 그 테스트, 저장 경로와 같은 함수로 올리는 `bumpScheduleCacheSources`, 에뮬레이터에서 도는 TS 마이그레이션(미러 해소), 에뮬레이터를 강제하는 시드, 비밀이 없는 추적 파일과 gitignore된 `backups/`·`artifacts/`, CI 두 job 분리가 좋다. 감점은 문서가 승인 게이트로 안내하는 release:verify가 끝까지 돌 수 없고(A1-004, 조사 시점에는 audit 단계에서 먼저 멈춤) 닿아도 측정 단계가 의미 없는 판정을 내린다는 점이다(**A7-001**). readiness가 셸 env를 보고 `project_id`를 대조하지 않으며(A7-016), 대량 재작성 스크립트의 실패 처리·복구·감사·백업·대상 프로젝트 표시가 없고(A7-002·A7-007·A7-011), dry-run 인식이 fail-open이다(A7-010). CI 하드닝·audit·Dependabot이 없고(A7-018) CI 범위 설명이 실제보다 넓으며(A7-021), 로컬 허용 설정이 커밋돼 있다(A7-003) |

## 8. 다음 단계로 넘기는 것

- **A8 Part A 종합**: §7 예비값. Important는 A7-001 1건이고 Critical은 없다. '테스트'·'문서·운영' 항목에 A7-001과 하향 5건(A7-002~006)의 성격(게이트가 말한 것보다 약함, 실패 경로 미처리)을 반영한다. 앞 단계 테스트 공백(A2-011·A3-005~008·A4-005·A4-018·A5-015·A6-027)과 §4.5의 '왜 못 막았나' 분류를 함께 본다.
- **B1 모듈화**: 구조 테스트의 구멍 셋(A7-023)과 A3-041·A3-047·A4-024의 규칙 확장을 한 번에, `.js` 스크립트의 자격증명 복사본·역할 목록 사본(A7-030), 래칫 상한을 줄이는 방향(A5-051·A7-039). 아키텍처 테스트 규칙은 14개다(계획 문서 B1의 '13개'도 함께 고친다).
- **B2 리팩토링**: 죽은 `SMOKE_WRITE_MODE` 가드(A7-040), 레거시 마이그레이션 2개(A7-041 — 운영 확인 뒤), eslint overrides(A7-042), `@types` 버전(A7-031), 아이콘 스크립트(A7-046), user-event(A0-005), BulkWriter 쓰기 헬퍼(A7-002).
- **B3 주석**: `carryover.test.ts` 주석 과장(A7-004), 래칫 주석(A7-039), `run-playwright.js` 플래그 이유(A7-045), ci.yml 머리 주석(A7-021).
- **B4 최적화**: 측정 게이트 재설계(A7-001)와 `measure:read-budget`의 무가드 실측(A7-014)을 함께 — 둘 다 읽기 예산을 재는 도구다. backfill 전체 실행의 쓰기·캐시 콜드(A7-013), 백업의 파생 컬렉션 읽기(A7-032), midnight-split 비용(A1-005·A7-008), 대상자 월 캐시 테스트(A7-005)와 singleFlight 부재(A3-037).
- **B5 보안**: 커밋된 허용 설정(A7-003), `.gitignore` env 패턴(A7-017), CI 하드닝·npm audit·Dependabot(A7-018), readiness의 프로젝트 불일치(A7-016)·setup 비밀값 점검(A7-034), 백업 덤프 권한·복원(A7-033), 마이그레이션 감사 로그(A7-011), 보안 헤더(A0-008 설정 쪽 확정), rules 테스트 보강(A3-021).
- **운영자 확인이 필요한 것**
  - 운영 DB에서 roles 백필·주간활동 확장형 폐지가 끝났는지(A7-041) — 끝났으면 게이트에서 뺀다.
  - 과거 마이그레이션 실행이 중간에 실패한 적이 있는지(A7-002·A7-007) — 있었다면 그 달의 캐시 게이트를 수동으로 올려야 한다.
  - `.claude/settings.local.json`을 저장소에 둘 의도였는지(A7-003).
  - PR #74 병합 여부(A0-003).
- **문서 정정 거리**: CLAUDE.md:51 '매 푸시마다'와 ci.yml 머리 주석(A7-021), CLAUDE.md:273 '`carryover.test.ts`가 이 방향을 고정'(A7-004), CLAUDE.md:103·:205 수치(A0-004), `docs/module-index.md:130`(A1-026), `firebase-vercel-release.md:255`의 `SMOKE_WRITE_MODE` 문장(A7-040), CLAUDE.md의 'domain은 React·Firebase import 금지를 테스트가 강제'(A7-023이 고쳐지기 전까지는 `firebase-admin` 제외).
- **테스트 추가 순서(제안)**: ① release 게이트를 끝까지 돌게 하는 정리(A1-004 → A7-001 → A7-015) ② 마이그레이션 판정 순수 함수화 + 에뮬레이터 왕복 1건(A7-019, A7-002 실패 주입 포함) ③ e2e 오류 검출기·Playwright CI 설정(A7-006·A7-020) ④ 이월 실패 분기·대상자 월 캐시(A7-004·A7-005) ⑤ rules 보강(A3-021) ⑥ 구조 테스트 구멍(A7-023).
