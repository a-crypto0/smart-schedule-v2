# 모듈 인덱스

프로젝트: smart-schedule-v2 / 최종 업데이트: 2026-07-11

> vibecoding s09 **이주 모드**로 재편. 이전 운영 워크스트림 지도(release-operations·data-schedule-performance·frontend-quality)는 `docs/modules/_archive/`에 보존한다(역사 승계 — §이주 대응표).
> 이 지도는 **레이어 기반 코드 아키텍처**를 그린다. 전면 개편(재작성 수준) 로드맵은 계획서 참조.

## 레이어 개요

| 레이어 | 위치 | 역할 |
| --- | --- | --- |
| frontend | `src/features/`, `src/app/(main)/`, `src/components/ui/` | 화면·컴포넌트·훅 (도메인별 수직 슬라이스) |
| backend | `src/app/api/**/route.ts`, `src/lib/firebase-admin`, `src/lib/mutationRateLimit` | HTTP 경계·인증·레이트리밋 |
| service | `src/services/` (Firestore I/O) + `src/domain/` (순수 비즈니스 로직) | 데이터 접근 + 계산 |
| db | `firestore.rules`, `firestore.indexes.json`, `src/lib/firebase` | 스키마·권한·인덱스 |

## domain 레이어 (순수 로직 — 프레임워크·Firebase 무관, 단위테스트 동반)

| 모듈 | 버전 | 담당(대표 파일) | 상태 |
| --- | --- | --- | --- |
| `domain-schedule` | 1.0.0 | `domain/schedule/*` — workCalculation, overlap, monthlyAttribution, scheduleMutation, scheduleExport, summaryAggregation, workerSuggestion, todoFilters, scheduleErrorMessage | 이주완료 |
| `domain-client` | 1.0.0 | `domain/client/*` — clientLimits, carryover, clientMutation | 이주완료 |
| `domain-payroll` | 1.0.0 | `domain/payroll/*` — payroll, coachPayroll, selfPay, rateSheet, rateTableImport, staffAttendance | 이주완료 |
| `domain-voucher` | 1.0.0 | `domain/voucher/*` — voucherAutoFill, patternDeviation, patternApply | 이주완료 |
| `domain-coach` | 1.0.0 | `domain/coach/*` — coachAutoRoster (+ houseCoachRoster 테스트) | 이주완료 |
| `domain-audit` | 1.0.0 | `domain/audit/*` — auditLog | 이주완료 |
| `domain-access` | 1.0.0 | `domain/access/*` — roles, permissions, signup | 이주완료 |
| `domain-shared` | 1.0.0 | `domain/shared/*` — dateHelpers, csv-parser, apiErrorStatus | 이주완료 |

## service 레이어 (Firestore/Auth 접근)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `data-*` | `services/*.service.ts` — schedule, todo, pattern, house-coach, holiday, monthly-rate, report, settings, staff-attendance, unit-price, signup, audit-log, api-client | 유지 |
| `report-cache` | `lib/reportCache.ts` — 급여·자부담 캐시 버전 게이팅 | 유지 |

## backend 레이어 (HTTP 경계)

| 모듈 | 담당 | 상태 |
| --- | --- | --- |
| `api-schedules` `api-clients` `api-todos` `api-patterns` `api-house-coach-*` `api-holidays` `api-unit-prices` `api-monthly-rates` `api-staff-attendance` `api-reports-*` `api-admin-*` `api-signup` `api-setup` `api-account` | `app/api/**/route.ts` | 유지 (Phase 2에서 계산 로직을 domain으로 위임 예정) |

## frontend 레이어 (화면 슬라이스 — Phase 3 재구축 대상)

| 모듈 | 담당(현 위치) | 상태 |
| --- | --- | --- |
| `feature-calendar` | `components/calendar/*` (UnifiedCalendar 등) | Phase 3 분해 예정 |
| `feature-clients` `feature-accounts` `feature-payroll` `feature-coach-roster` | `components/settings/*` | Phase 3 분해 예정 |
| `feature-dashboard` | `components/dashboard/*` | Phase 3 |
| `ui-primitives` | `components/ui/*` (Button, Modal, Input …) | 유지 (도메인 무관) |
| `view-helpers` | `utils/*` 잔여 29개 — agenda, matrix, calendarBuckets, calendar-print, scheduleDisplay, workerColors, clientLimitsView, auditLogView, navigation, fontScale … | Phase 3에서 features/로 이동 예정 |

## 레이어 간 연결점 (격리 경계)

- frontend → service: `features/*`·`components/*`가 `services/*.service.ts`를 통해서만 Firestore 접근 (직접 SDK 호출 금지).
- backend → domain: `app/api/**/route.ts`가 `domain/*`의 순수 계산과 `firebase-admin`으로 검증·트랜잭션 수행. auditLogs 클라이언트 쓰기 차단.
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
| (구) 운영 지도 3모듈 | `docs/modules/_archive/` (동결) |

> 남은 뷰 헬퍼(`utils/` 29개)·god 컴포넌트 분해·API 경계 위임은 Phase 2~3에서 이 표에 계속 반영한다.
