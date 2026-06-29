# Schedule Manager Agent Context

> 마지막 업데이트: 2026-06-06
> 목적: Codex/Claude 계열 에이전트가 `smart-schedule-v2`의 최신 상태를 빠르게 파악하기 위한 운영 문서입니다.

## 프로젝트

| 항목 | 내용 |
| --- | --- |
| 앱 | 근무표 관리 시스템 |
| 경로 | `C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes` |
| 브랜치 | `codex-firestore-scale-fixes` |
| 기준 커밋 | `5ac33ad` |
| 배포 | Vercel |
| 데이터 | Firebase Auth + Cloud Firestore |

`C:\ST`에는 별도 로컬 변경이 있을 수 있습니다. 명시 요청 없이 되돌리거나 덮어쓰지 않습니다.

## 실행과 검증

```powershell
cd C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes
npm.cmd run dev
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run smoke:http
npm.cmd run smoke:remote
npm.cmd run smoke:remote:roles
npm.cmd run smoke:vercel-readiness
npm.cmd run smoke:vercel-readiness:strict
npm.cmd run test:rules
npm.cmd audit --audit-level=high
git diff --check
```

최신 검증 결과: lint 통과, Vitest 20 files / 62 tests 통과, Next build 통과, Firestore rules 20 tests 통과, high audit 통과, diff check 통과, `npm.cmd run smoke:http`(`/login`, `/dashboard`, `/calendar`, `/settings`) 통과.

## 기술 스택

- Next.js 15.5.18 App Router, React 19, TypeScript
- TailwindCSS, `@dnd-kit/core`, `react-hot-toast`
- Firebase Web SDK, Firebase Admin SDK, Firestore Rules
- Vitest, Firebase Rules Unit Testing
- `html2canvas`, `jspdf`, `jspdf-autotable`

## 서버 API 경계

브라우저 직접 쓰기를 최소화하고 서버 API에서 권한, 스키마, 감사 로그를 처리합니다.

| API | 역할 |
| --- | --- |
| `/api/clients` | 대상자 create/update/soft-delete, staff 담당 대상자 서비스 설정 수정 |
| `/api/schedules` | 근무 create/update/delete, 계산/중복/한도/rate/span 검증 |
| `/api/todos`, `/api/todos/[id]/done` | 할일 create/update/delete/done |
| `/api/house-coach-shifts` | 주거코치 근무 create/update/delete |
| `/api/patterns`, `/api/patterns/[id]/active` | 반복 패턴 create/update/delete/active |
| `/api/holidays` | 공휴일 조회 proxy, 저장/삭제, API key 저장 |
| `/api/unit-prices` | 장기요양 단가 저장/삭제 |
| `/api/staff-attendance` | 직원 근태 저장/삭제 |
| `/api/admin/*` | 계정 생성, 활성 상태, 비밀번호 초기화, 데이터 초기화 |

`auditLogs`는 클라이언트 write 금지입니다. 서버 API transaction 또는 batch 안에서 감사 로그를 기록합니다.

## Firestore Rules

- `clients`, `schedules`, `todos`, `houseCoachShifts`, `patterns`, `holidays`, `settings`, `unitPrices`, `staffAttendance`, `auditLogs`의 직접 쓰기는 차단 또는 서버 경계로 제한했습니다.
- 대상자 CRUD/한도 수정은 `/api/clients`를 통해서만 처리합니다. staff는 담당 대상자의 서비스 설정 필드만 수정할 수 있습니다.
- `users` list는 active worker/coach 디렉터리성 조회로 축소했습니다.
- Rules 테스트는 `tests/firestore/firestore.rules.test.ts`에 있으며 최신 20 tests가 통과합니다.

## 데이터 모델 요약

주요 컬렉션: `users`, `clients`, `schedules`, `todos`, `houseCoachShifts`, `patterns`, `holidays`, `settings`, `unitPrices`, `staffAttendance`, `auditLogs`, `scheduleMutationLocks`, `scheduleMutationRateLimits`.

역할 값은 현재 코드 기준 `admin`, `staff`, `coach`, `worker`입니다. 예전 문서의 `houseCoach` 표기는 코드에 쓰지 않습니다.

**멀티롤(겸직)**: `users` 문서는 `roles: UserRole[]`(보유 역할 전체)를 정본으로 쓰고, `role`은 대표 역할(=`roles[0]`, 표시·하위호환용)로 유지합니다. 한 계정이 여러 역할을 동시에 가질 수 있습니다(예: 주거코치 + 지원인력). 권한/가시성은 "보유 역할 중 하나라도 허용하면 허용"하는 합집합 의미입니다. 모든 역할 판정은 순수 헬퍼 `src/utils/roles.ts`(`getUserRoles`/`hasRole`/`hasAnyRole`/`canEditScheduling`/`canReadAllClients` 등)와 Firestore rules의 `rolesOf()`/`hasRole()`를 통해 일관 처리하며, `roles`가 없는 레거시 문서는 `[role]`로 폴백합니다.

## 완성도

2026-06-06 기준 추정:

| 영역 | 등급 | 퍼센트 |
| --- | --- | ---: |
| 제품 기능 | A | 98.5% |
| 보안/권한 | A+ | 99% |
| 유지보수 | A | 98% |
| 종합 | A | 99% |

근거: 핵심 기능 구현, 운영 쓰기 서버 API화, `clients` 직접 쓰기 차단, 감사 로그 확장, 자동화된 local/remote/role smoke와 readiness 점검, uuid advisory override, unit/build/rules/high-audit 검증 통과. 남은 리스크는 운영 시크릿이 필요한 Preview role smoke 실행과 Next 내부 PostCSS moderate advisory 2건입니다.

## 자동화된 운영 점검

- `npm.cmd run smoke:http`: Next dev server를 임시 포트에서 띄운 뒤 주요 라우트 HTML 렌더를 확인하고 종료합니다. 더미 public Firebase env를 사용하므로 인증/저장 동작 검증은 아닙니다.
- `npm.cmd run smoke:remote`: `SMOKE_BASE_URL` 또는 `VERCEL_PREVIEW_URL`이 있으면 원격 주요 라우트 HTML을 확인합니다. URL이 없으면 skip합니다.
- `npm.cmd run smoke:remote:roles`: 원격 라우트와 역할별 API 권한 smoke를 엄격하게 실행합니다. Firebase API key와 admin/staff/coach/worker 테스트 계정 env가 필요합니다.
- `npm.cmd run smoke:vercel-readiness`: Vercel/Firebase 파일과 env 상태를 점검합니다. 로컬 시크릿 누락은 경고입니다.
- `npm.cmd run smoke:vercel-readiness:strict`: 배포 직전 gate입니다. env 누락을 실패로 처리합니다.

## Headroom

Headroom은 개발 보조 도구입니다. 앱 의존성으로 넣지 않습니다.

```powershell
$Headroom = "C:\Users\민경배\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\Scripts\headroom.exe"
& $Headroom wrap codex --memory
```

## 다음 계획

1. 운영/Preview env에서 `npm.cmd run smoke:remote:roles` 실행.
2. 운영/Preview env에서 `npm.cmd run smoke:vercel-readiness:strict` 실행.
3. Next 내부 PostCSS moderate advisory 2건의 upstream 업데이트 가능성 확인. `npm audit fix --force`는 사용하지 않습니다.
4. 대형 리팩토링/최적화: `UnifiedCalendar`, `ClientList`, `SummaryPanel`을 hook/selector/component 단위로 단계적 분리.

## 최근 통합 (claude/gifted-volta-l7HpC → master, 2026-06-09)

codex hardening(서버 API·감사로그·근태·급여 등)을 기준(master)으로 두고, 아래 고유 개선을 추가 병합:

- **자부담 = 활동지원 계산식 동일화**(`utils/workCalculation.ts`): `자부담`을 `BREAK_SERVICES`에서 제거(휴게 공제 없음) + `TYPE_A_SERVICES`에 추가(가산 일 4h 캡). `calcWork(자부담) ≡ calcWork(활동지원)`.
- **활동지원 이월 연도 경계 처리**(`utils/carryover.ts`): 이월 시작월이 연 후반(예 10월)이면 전년도→당해로 누적. `UnifiedCalendar` 이월 히스토리 로드가 필요 시 전년도 데이터까지 포함.
- **자동 배치 추천**(`utils/workerSuggestion.ts` + `ScheduleModal`): 해당 시간 배정 가능 여부 + 당일 부하 기준 지원인력 추천(✅/⛔ 칩 UI).
- **CSV 파서 RFC 4180 준수**(`utils/csv-parser.ts`): 따옴표·이스케이프(`""`)·필드 내 쉼표/줄바꿈/CRLF 처리.
- 단위 테스트 추가: `carryover`(연도 경계), `csv-parser`, `workerSuggestion`, `workCalculation`(자부담=활동지원).
- 참고(미수정): `api/schedules/route.ts` DELETE 핸들러의 `돌봄코치` 문자열이 인코딩 깨짐(`?뚮큵...`)으로 보임 — 기존 master(codex)에 존재하던 사안. 별도 확인 권장.

## 멀티롤(겸직 계정) 도입 (claude/jolly-brahmagupta-4za4s1)

주거코치가 지원인력(활동지원)을 겸할 때 계정 2개가 필요하던 문제를 해결. `role` 단일값을 `roles: UserRole[]`로 확장(완전 멀티롤).

- **데이터 모델**: `users.roles` 정본 + `role`(대표) 유지. 신규 헬퍼 `src/utils/roles.ts`. 레거시 `role`-only 문서는 `[role]`로 폴백.
- **서버 경계**: `/api/schedules`·`/api/patterns`는 `hasRole(worker,"worker")`, `/api/house-coach-shifts`는 `hasRole(coach,"coach")`로 배정 검증. `requireScheduleEditor`/`requireAdmin`은 `roles` 기반. `/api/admin/accounts`는 `roles` 배열을 받음.
- **교차 이중배정 방지**: 같은 사람의 주거코치 근무(`houseCoachShifts`)와 지원인력 근무(`schedules`)가 시간상 겹치면 양쪽 API에서 거부(교차 컬렉션 overlap 검사 추가).
- **디렉터리 쿼리/Rules**: `users` 조회를 `roles array-contains[-any]`로 전환. Rules `users.list`는 `resource.data.roles.hasAny([...])`. `firestore.indexes.json`에 `roles(CONTAINS)+isActive` 인덱스 추가.
- **UI**: 계정 생성/CSV에서 역할 다중 선택(CSV는 `coach/worker`처럼 `/` 구분). 배지/라벨 다중 표시.
- **검증**: lint·`vitest`(25 files/109 tests)·build·`test:rules`(23 tests)·`smoke:http` 통과.
- **⚠ 배포 필수 단계**: 새 코드/규칙 배포와 함께 **`npm run migrate:roles`** 를 실행해 기존 `users`에 `roles`를 백필해야 합니다(미실행 시 인력/코치 선택 목록이 비어 보임). 자격증명은 서버와 동일한 `FIREBASE_*` env 사용, `--dry-run` 지원.

## 주간활동(확장형) 폐지 + 디자인 개선 (claude/wizardly-heisenberg-2ik2k1)

- **주간활동(확장형) 서비스 폐지**: SERVICES/SERVICE_ABBR/SERVICE_COLORS, `workCalculation` NO_BONUS, `overlap` FACILITY에서 제거. 대신 대상자 한도(설정→대상자→한도)에서 주간활동 옆 **"확장형" 체크 + 시간 입력**(`clients.주간활동ExtendedHours`) → **활동지원 월 한도에서 자동 차감**(`src/utils/clientLimits.ts`, SummaryPanel 배정/잔여에 반영). 복지부 이월 계산(`carryover.ts`)은 변경하지 않음.
- **⚠ 배포 필수 단계**: 새 코드 배포 "전에" **`npm run migrate:day-activity-extended`** 실행(미실행 시 기존 확장형 일정의 수정·패턴 적용이 `invalid-schedule-input`으로 거부됨). `schedules`/`patterns`의 service를 `주간활동`으로, `clients.serviceLimits["주간활동(확장형)"]`을 `주간활동ExtendedHours`로 변환. `--dry-run` 지원.
- **디자인 개선(달력)**: ScheduleCard 색상 반전(연한 틴트 카드+진한 글자+솔리드 약어 배지, `SERVICE_COLOR_STYLES` 대비 ≥4.5:1), 이름 표시 모드(`scheduleDisplay.ts` — worker는 대상자명, 복수 대상자는 "대상자·인력"), 색상 범례(`ServiceLegend`), 아젠다 목록 뷰(`AgendaView`+`utils/agenda.ts`, worker/모바일 기본·localStorage `calendarViewMode` 영속), dnd-kit Mouse/Touch 센서 분리(터치 스크롤 허용, 250ms 롱프레스 드래그), worker `/calendar` 직접 진입 빈 화면 수정.
- **PWA**: `src/app/manifest.ts`(standalone, start_url=/dashboard) + `public/icons/*`(재생성: `node scripts/generate-pwa-icons.js`, sharp는 Next 동반 의존성) + iOS `appleWebApp` 메타 + 대시보드 `InstallPrompt`(Android beforeinstallprompt / iOS 수동 안내). 서비스 워커는 의도적으로 미도입(인증 HTML 캐싱 리스크) — 오프라인 열람이 필요해지면 Firestore `persistentLocalCache` 또는 serwist를 별도 검토. 스토어 출시가 필요해지면 Capacitor 래핑(4~6주, Apple $99/yr + Play $25)을 별도 프로젝트로 진행.
- `smoke:http`가 `/manifest.webmanifest`도 점검.

## 디자인 개선 2차 (claude/wizardly-heisenberg-2ik2k1, 2026-06-12)

리서치(Material 3·KWCAG 2.2·토스/Deputy 패턴) 기반 앱 전반 개선. **다크모드는 의도적 제외**(고령 사용자 연구: 인지 성능 저하·글자 후광 — 라이트 기본, 추후 선택 옵션만 검토).

- **모바일 하단 탭 바**: `layout/BottomTabBar.tsx`(+`utils/navigation.ts` getBottomTabs — worker/coach 2탭, admin/staff 3탭), 아이콘+라벨 상시, safe-area 보정, md 이상은 기존 헤더 내비(`hidden md:flex`). 설정 탭바에 우측 페이드 스크롤 단서 + 활성 탭 자동 노출. 로그아웃 확인 모달.
- **폼 표준**: `.form-input`/`.form-select`(h-11=44px 터치, **text-base=iOS 포커스 줌 방지**)/`.form-label`/`.form-error` + `aria-invalid` 스타일 — 모달/로그인용. 밀집 설정 화면은 `.settings-input`(h-9) 유지(후속 통합 과제). `ui/PasswordInput`(표시 토글), 로그인·비밀번호 변경·모달 3종 htmlFor/id 연결, 한도 모달 필드 단위 오류. `ui/Modal`은 role=dialog + 44px 닫기 + Esc isOpen 게이트 + 80dvh.
- **글자 크기 설정**: `ui/FontSizeControl`(대시보드 하단 — worker/coach 도달 가능 유일 위치), html[data-font-scale] 112.5%/125% + localStorage `fontScale`, 루트 레이아웃 부트스트랩 스크립트(suppressHydrationWarning). **인쇄는 항상 font-size 100% 고정**(print 블록). px 고정 글자는 text-xs(rem)로 전환 — **예외: ScheduleCard 배지 text-[10px]**(calendar-print.ts가 리터럴 클래스에 의존). `--muted-foreground` 42%(대비 5.5:1).
- **대시보드**: `dashboard/NextShiftHero`(worker 다음 근무, `isWorkerOnlyUser` — utils/roles로 추출), `ui/Skeleton` + 구독 첫 스냅샷 플래그(대시보드·아젠다 뷰), worker 스탯 2개 축소, 빈 상태 CTA(44px), SummaryPanel 토큰화 + max-w-[90vw] + no-print.
- **z-index 맵**: backdrop z-30 < 헤더/하단 탭/SummaryPanel z-40 < Modal z-50.
- **localStorage 키**: calendarViewMode, calendarLegendOpen, pwaInstallDismissed, patternGroupState, fontScale.
- 범위 외 기록: 설정 테이블 모바일(AccountList는 이미 카드형 — 작업 불요 확인; PayrollPanel/RateTablePanel은 가로 스크롤+고정 첫 열 권장), 하단 탭용 별도 워커 탭, 다크모드.

## 달력 PDF 내보내기 → 네이티브 인쇄 단일화 (claude/wizardly-hopper-dd4msz, 2026-06-20)

기존 "내보내기 → PDF 파일 저장" 버튼(`generateCalendarPDFFromElement`)은 html2canvas로 달력 DOM을 스크린샷해 JPEG를 jsPDF에 넣는 방식이라 PDF가 **깨져서** 저장됐다. 증상: ① 현재 달의 편집 가능한 근무 카드 내용(배지·이름·시간)이 전부 미렌더(빈 카드), ② 렌더된 한글이 자모 분해로 깨짐, ③ 셀 내용 잘림. 원인은 `html2canvas@1.4.1`(미유지보수)의 자체 렌더 엔진 한계(한글 shaping 불가 + flex 레이아웃 미칠).

- **수정**: 깨진 html2canvas 경로 폐기. 툴바 버튼을 "내보내기"→"**인쇄**"로 바꾸고 클릭 시 바로 `buildAndPrintCalendar`(실제 HTML `<table>` 재구성 + 브라우저 native print) 실행. 인쇄 대화상자에서 "PDF로 저장"을 선택하면 한글이 정상 출력된 올바른 PDF를 얻는다. `PrintModal`(2지선다 모달) 및 `handlePdfExport` 제거.
- **calendar-print.ts 정리**: `generateCalendarPDFFromElement`·`generateCalendarPDF`(미사용, Helvetica라 한글 불가) 및 `jspdf`/`html2canvas` import 삭제. `getCalendarPdfFileName`(+테스트)·`buildAndPrintCalendar`만 유지. → `jspdf`/`html2canvas`/`jspdf-autotable` npm 의존성은 이제 코드 미사용(번들 미포함). 후속 정리 시 `package.json`에서 제거 가능.
- **검증**: lint·vitest·build 통과.

## 주거코치(주거코치 역할·근무) 숨김 (claude/housing-coach-hide-content-z86s1g, 2026-06-29)

주거코치(= `coach` 역할 + `houseCoachShifts` 야간 근무)를 이 앱에서 관리하지 않기로 하여 관련 UI를 전부 숨김. **데이터/서비스/API/Firestore 규칙/타입/급여 환산 로직은 보존**해 복원 가능하게 둠.

- **단일 복원 스위치**: `src/constants/index.ts`의 `HOUSE_COACH_ENABLED`(기본 `false`). `true`로 바꾸면 숨긴 UI가 그대로 복원됨(주석 해제와 동일). 숨긴 자리마다 `// 주거코치 숨김: HOUSE_COACH_ENABLED=true로 복원` 주석 표기.
- **숨긴 UI**: 달력(레이어 토글·범례·구독·카드·모달, 인력 필터의 coach 목록 → `UnifiedCalendar`), 날짜 액션 메뉴 "주거코치 근무"(`DateActionMenu`), 계정 관리 역할 선택/필터의 "주거코치"(`AccountList`의 `SELECTABLE_ROLES`/`ROLE_FILTERS` — **기존 coach 계정 배지/라벨 표시는 유지**), 데이터 초기화·급여명세서 안내 문구(`DataResetPanel`/`PayrollPanel`).
- **CSV 일괄 등록**: `csv-parser.ts`가 `HOUSE_COACH_ENABLED=false`일 때 `coach` 토큰을 무효 처리(행 거부) + 템플릿 다중역할 예시를 `staff/worker`로 노출. 플래그 인지 테스트 추가(`csv-parser.test.ts`).
- **coach 전용 계정 비활성화**: `npm run deactivate:coach`(`scripts/deactivate-coach-accounts.js`, `--dry-run` 지원). 보유 역할이 `coach` 하나뿐인 계정만 `isActive=false`로 내림(겸직 계정은 미대상). 문서 삭제가 아니므로 계정 관리 "비활성 계정"에서 활성화로 되돌릴 수 있음. 자격증명은 서버와 동일한 `FIREBASE_*` env 사용.
- **주의**: `돌봄코치`(care coach — 대상자 서비스/급여 환산, `돌봄코치AnnualLimit`·`calcCareCoachAnnualStats`·payroll `돌봄코치`)는 주거코치와 무관하므로 그대로 둠.
- **검증**: lint·vitest(33 files/156 tests)·build 통과.
