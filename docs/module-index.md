# 모듈 인덱스

프로젝트: smart-schedule-v2 / 최종 업데이트: 2026-07-16 (기능 모듈·앱 셸 재구조화 반영)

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

| 모듈 | 버전 | 담당(대표 파일) | 상태 |
| --- | --- | --- | --- |
| [`domain-schedule`](modules/scheduling.md) | 1.1.0 | `domain/schedule/*` — workCalculation, overlap, monthlyAttribution, scheduleMutation, scheduleExport, summaryAggregation, workerSuggestion, todoFilters, scheduleErrorMessage | 운영 |
| `domain-client` | 1.1.0 | `domain/client/*` — clientLimits, carryover, clientMutation | 운영 |
| [`domain-payroll`](modules/payroll-reporting.md) | 1.1.0 | `domain/payroll/*` — payroll, coachPayroll, selfPay, rateSheet, rateTableImport, staffAttendance | 운영 |
| `domain-voucher` | 1.0.0 | `domain/voucher/*` — voucherAutoFill, patternDeviation, patternApply | 이주완료 |
| [`domain-coach`](modules/coach-and-data.md) | 1.1.0 | `domain/coach/*` — coachAutoRoster, houseCoachValidation | 운영 |
| `domain-audit` | 1.0.0 | `domain/audit/*` — auditLog | 이주완료 |
| [`domain-access`](modules/access-operations.md) | 1.1.0 | `domain/access/*`, `domain/admin/*` — roles, permissions, signup, accountConsistency | 운영 |
| `domain-shared` | 1.0.0 | `domain/shared/*` — dateHelpers, csv-parser, apiErrorStatus | 이주완료 |

## service 레이어 (Firestore/Auth 접근)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `data-*` | `services/*.service.ts` — schedule, todo, pattern, house-coach, holiday, monthly-rate, report, settings, staff-attendance, unit-price, signup, audit-log, api-client | 유지 |
| `report-cache` | `server/cache/reportCache.ts` — 급여·자부담 캐시 버전 게이팅 | 운영 |

## backend 레이어 (HTTP 경계)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `api-schedules` `api-clients` `api-todos` `api-patterns` `api-house-coach-*` `api-holidays` `api-unit-prices` `api-monthly-rates` `api-staff-attendance` `api-reports-*` `api-admin-*` `api-signup` `api-setup` `api-account` | `server/routes/**/*.ts`; `app/api/**/route.ts`는 재공개 어댑터 | 이주 완료 |
| `server-http` | `server/http/{apiErrorResponse,jsonBody}.ts` — 표준 오류·JSON 경계 | 전체 라우트 적용 |
| `server-firebase` | `server/firebase/{admin,firestore}.ts` — Admin SDK 단일 진입점 | 이주 완료 |
| `server-security` | `server/security/rateLimit.ts` | 이주 완료 |

## frontend 레이어 (화면 슬라이스)

| 모듈 | 담당(현 위치) | 상태 |
| --- | --- | --- |
| `feature-app-shell` | `features/app-shell/*` — 역할별 데스크톱 사이드바, 모바일 앱 바, 인증·로그아웃 경계 | 신규 운영 |
| `feature-access` | `features/access/*` — 로그인·가입·초기 설정·비밀번호 변경·약관 | 이주 완료 |
| `feature-coach` | `features/coach/HouseCoachModal.tsx` — 달력·설정이 공유하는 주거코치 편집 유스케이스 | 이주 완료 |
| `feature-calendar` | `features/calendar/*` — 워크스페이스, 데이터 훅, 명령·필터·뷰·요약·일괄 패널, 모달 | 분해 완료 |
| `feature-dashboard` | `features/dashboard/useDashboardOverview.ts` — 구독·권한 범위·운영 집계 + 대시보드 워크스페이스 | 조회 모델 분리 완료 |
| `feature-settings` | `features/settings/*` — 탭 계약·아이콘·지연 패널 레지스트리·권한 워크스페이스 | 라우트 분리 완료 |
| `feature-clients` | `features/settings/components/ClientList.tsx` + `client/`(표시·편집·한도 편집) + `useClientCsvImport` | 분해 완료 |
| `feature-accounts` | `features/settings/components/AccountList.tsx` + `account/useAccountManagement.ts` + 행·편집 모달 | 분해 완료 |
| `feature-payroll` `feature-coach-roster` | `features/settings/components/*` | 운영 |
| `ui-primitives` | `components/ui/*` (Button, Modal, Input …) | 유지 (도메인 무관) |
| `view-helpers` | `features/calendar/components/helpers/*`, `features/settings/components/*View.ts` | 이주 완료 |

> **번들 최적화(Phase 4):** `/calendar`(무거운 패널 5종)·`/settings`(탭 패널 11종)를 `next/dynamic`로 지연 로드 → 첫 로드 JS `/settings` 328→253kB, `/calendar` 320→309kB. 활성 화면만 로드.
> **god 컴포넌트 분해 원칙:** 오케스트레이션은 훅, 렌더는 소컴포넌트. 인라인 서브컴포넌트가 이미 있으면 파일 이동(저위험). 툴바처럼 30+ prop pass-through가 되는 추출은 YAGNI로 배제.

## 레이어 간 연결점 (격리 경계)

- frontend → service: `features/*`가 `services/*.service.ts`를 통해서만 Firestore/API에 접근한다.
- backend → domain: `server/routes/*`가 `domain/*`의 순수 계산과 `server/firebase`를 통해 검증·트랜잭션을 수행한다. `app/api`는 메서드만 재공개한다.
- service ↔ domain: `services`는 I/O, `domain`은 계산. `domain`은 Firebase·React를 import하지 않는다(순수).
- 경계 변환 ⚠️: `Client.splitBonusAtMidnight` → 저장 시 `Schedule`에 denormalize (서버 `api-schedules`).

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
| `(main)/layout.tsx` 인증·내비게이션 셸 | `features/app-shell/{AppShell,navigation}` + 6줄 라우트 layout |
| `(main)/settings/page.tsx`(250) 탭·SVG·동적 패널 | `features/settings/*` 4개 경계 + 5줄 라우트 page |
| `DashboardView.tsx` 구독·집계 로직 | `features/dashboard/useDashboardOverview.ts` 조회 모델 |
| `SummaryPanel.tsx`(695) god | `SummaryPanel.tsx`(25 디스패처) + `calendar/summary/*` |
| (구) 운영 지도 3모듈 | `docs/modules/_archive/` (동결) |

## 테스트 하네스 (회귀 방지선)

| 하네스 | 위치 | 커버 |
| --- | --- | --- |
| 단위(vitest) | `src/**/*.test.ts` (58 files / 390 tests) | domain 순수 로직·서비스·아키텍처 경계 |
| 규칙(vitest+emulator) | `tests/firestore/firestore.rules.test.ts` (25) | 역할·문서별 Firestore 읽기/쓰기 권한 |
| 통합(에뮬레이터) | `tests/integration/schedules.route.test.ts` (`npm run test:integration`) | schedules POST/DELETE 트랜잭션(생성·수정·겹침·staff범위·삭제·가산캡) |
| e2e(에뮬레이터+인증) | `tests/e2e/calendar.emulator.spec.js` (`npm run test:e2e:emulator`, 5) | 로그인·달력 렌더/뷰토글·근무 생성/삭제·설정 대상자탭 지연로드 |

> 구조 역행은 `src/architecture/architecture-boundaries.test.ts`에서 공용 컴포넌트, domain 순수성, app/API 어댑터, feature I/O와 교차 import 규칙으로 차단한다.
