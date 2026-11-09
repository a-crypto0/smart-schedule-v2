# Schedule Manager

사회복지 센터의 대상자별 지원인력 근무표, 바우처 사용 시간, 주거코치 야간 근무, 반복 패턴, 공휴일, 장기요양 단가, 직원 근태와 급여 기초 데이터를 관리하는 Next.js 애플리케이션입니다.

## 현재 기준

| 항목 | 내용 |
| --- | --- |
| 작업 경로 | `C:\Users\ahmin\Documents\schedule\smart-schedule-v2-master` |
| 작업 브랜치 | `master` |
| 기준 커밋 | `5e6745b fix(carryover): consume 가산수당 in 활동지원 voucher carryover` + 현재 working tree |
| 런타임 | Next.js 15.5.20, React 19, TypeScript, Firebase Auth/Firestore |
| 배포 대상 | Vercel + Firebase |

## 주요 구현 상태

- 서버 API 경계: clients, schedules, todos, houseCoachShifts, patterns, holidays/settings API key, unitPrices, staffAttendance, admin accounts, data reset.
- Firestore Rules: 운영 컬렉션의 브라우저 직접 쓰기 차단, auditLogs 클라이언트 쓰기 차단, users list 축소.
- 감사 로그: client/schedule/todo/houseCoachShift/pattern/holiday/unitPrice/staffAttendance/admin/data-reset 작업 기록.
- 운영 기능: 통합 달력, DnD 이동/복사, 센터 공통 todo, 반복 패턴 적용, 직원 근태, 급여 CSV, A4 가로 PDF 저장/브라우저 인쇄 분리.
- 성능: `/calendar`와 `/settings`의 무거운 패널을 동적 로드하며, 2026-07-15 build 기준 First Load JS는 각각 약 310kB·253kB입니다.
- 최적화: 달력 날짜별 항목 bucket, 대상자 담당자 lookup, SummaryPanel 대상자별 schedule grouping을 순수 유틸로 분리했습니다.
- 프론트엔드 구조: 얇은 App Router 위에 `features/app-shell`, `features/dashboard`, `features/calendar`, `features/settings` 워크스페이스를 두고, 데스크톱 사이드바·모바일 앱 바·운영 요약형 대시보드·설정 콘솔로 재설계했습니다.
- 서버 구조: `server/http`의 표준 API 오류 응답 경계를 대표 mutation 라우트에 적용했습니다.
- 운영 배포 게이트: Preview/Production release verify, 역할별 smoke, 일정 API 읽기 후보 측정, Playwright 핵심 화면/접근성 검증을 자동화합니다.

## 검증 결과

2026-07-16 기준 최신 로컬 검증:

| 명령 | 결과 |
| --- | --- |
| `npm.cmd run lint` | 통과 |
| `npm.cmd test` | 통과: 56 files / 382 tests |
| `npm.cmd run build` | 통과: Next.js production build |
| `npm.cmd run test:rules` | 통과: Firestore emulator suite |
| `npm.cmd run test:integration` | 통과: 일정 API Firestore 통합 테스트 |
| `npm.cmd audit --audit-level=high` | 통과: high 없음 |
| `git diff --check` | 통과 |
| `npm.cmd run smoke:http` | 통과: `/login`, `/signup`, `/dashboard`, `/calendar`, `/settings`, `/manifest.webmanifest` 200 |
| `npm.cmd run test:e2e:emulator` | 통과: 로그인·새 앱 셸·달력·설정·근무 CRUD 5개 |

`npm audit`에는 high/critical advisory가 없습니다. 남은 moderate 6건은 `firebase-tools` 경유 OpenTelemetry·morgan과 Next 경유 PostCSS advisory이며, 자동 수정 일부가 Firebase/Next의 breaking downgrade를 제안하므로 upstream 패치 추적 대상으로 둡니다.

## 완성도 평가

| 영역 | 등급 | 완성도 | 근거 |
| --- | --- | ---: | --- |
| 제품 기능 | A- | 90% | 연말·월경계·휴게·overnight·주 52시간 경계 결함을 서버 회귀선으로 보강 |
| 보안/권한 | A- | 89% | 토큰 401 정규화, 공유 PC 캐시 스위치(기본은 IndexedDB 영속 — 공유 PC 배포는 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0` + `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`), 계정 교차 저장소 보상·점검 추가 |
| 유지보수 | A- | 90% | 원자적 캐시 버전, 재개 가능한 초기화, 공통 입력 제한, 현재 모듈 명세 복원 |
| 종합 | A- | 90% | P0·P1 구현 및 전체 단위·Rules·통합·build·HTTP smoke 통과 |

상세 근거는 `docs/code-review.md`, 실행 결과는 `docs/test-report.md`, 정리 내역은 `docs/cleanup-report.md`를 봅니다.

## 남은 계획

1. 실계정 역할별 smoke를 Preview URL과 admin/staff/coach/worker 테스트 계정으로 실행.
2. 운영 release gate가 생성하는 `artifacts/release-gates/**`를 보호된 CI 산출물로 보존.
3. `check:roles` 문제 0건을 확인한 별도 배포에서만 레거시 `role` 폴백·인덱스 제거를 검토.
4. moderate advisory 6건은 Firebase/Next upstream 패치가 포함된 버전에서 별도 검증하고 강제 downgrade는 적용하지 않음.

## Headroom

Headroom은 앱 런타임 의존성이 아니라 개발 보조 도구입니다. `package.json`에는 넣지 않습니다.

```powershell
$Headroom = "C:\Users\민경배\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\Scripts\headroom.exe"
cd C:\Users\민경배\Documents\Codex\2026-06-19\prior-conversation-with-codex-conversation-role\work\smart-schedule-v2
& $Headroom wrap codex --memory
```

자세한 사용 흐름은 `docs/development/headroom-workflow.md`를 봅니다.

## 자동화된 운영 점검

```powershell
npm.cmd run smoke:http
npm.cmd run smoke:remote
npm.cmd run smoke:remote:roles
npm.cmd run smoke:vercel-readiness
npm.cmd run smoke:vercel-readiness:strict
npm.cmd run test:e2e:local
npm.cmd run test:e2e:remote
npm.cmd run test:a11y
npm.cmd run release:verify:preview -- --year=2026 --month=6
npm.cmd run release:verify:production -- --year=2026 --month=6
```

- `smoke:http`: Next dev server를 임시 포트에서 띄운 뒤 `/login`, `/dashboard`, `/calendar`, `/settings`가 HTML을 반환하는지 확인하고 서버를 종료합니다. 더미 public Firebase env를 주입하므로 렌더 smoke 전용입니다.
- `smoke:remote`: `SMOKE_BASE_URL` 또는 `VERCEL_PREVIEW_URL`이 있으면 원격 주요 라우트 HTML을 확인합니다. URL이 없으면 skip합니다.
- `smoke:remote:roles`: 원격 라우트와 역할별 API 권한 smoke를 엄격하게 실행합니다. `SMOKE_FIREBASE_API_KEY` 또는 `NEXT_PUBLIC_FIREBASE_API_KEY`, 그리고 `SMOKE_ADMIN_LOGIN_ID/PASSWORD`, `SMOKE_STAFF_LOGIN_ID/PASSWORD`, `SMOKE_COACH_LOGIN_ID/PASSWORD`, `SMOKE_WORKER_LOGIN_ID/PASSWORD`가 필요합니다.
- `smoke:vercel-readiness`: Vercel/Firebase 배포 파일, Firebase Admin credential 형태, public Firebase env, setup bootstrap secret 상태를 점검합니다. 로컬 시크릿이 없으면 경고로 처리합니다.
- `smoke:vercel-readiness:strict`: Preview/Production 배포 전용 gate입니다. env 누락을 실패로 처리합니다.
- `test:e2e:local`: Playwright로 핵심 화면을 모바일/태블릿/데스크톱에서 로컬 smoke합니다.
- `test:e2e:remote`: `SMOKE_BASE_URL` 또는 `VERCEL_PREVIEW_URL` 기준으로 같은 핵심 화면을 원격 smoke합니다. 2026-06-19 Production 기준 12 passed / 3 skipped입니다.
- `test:a11y`: 원격 핵심 화면의 critical 접근성 위반을 검사합니다.
- `release:verify:*`: 12단계를 순서대로 실행하고 처음 실패에서 멈춥니다 — lint · `npm test` · build · `test:rules` · `npm audit --audit-level=high` · `git diff --check` · strict readiness · `check:roles` · `measure:schedule-api` · `smoke:remote:<대상>` · `test:e2e:remote` · `test:a11y`. Production 검증은 read-only만 허용합니다.
  - 운영 데이터 읽기가 생기는 단계는 `check:roles`(users 문서 수)·`measure:schedule-api`(count()와 표본 저장마다 1건 조회, 시작할 때 예상 상한 출력)·원격 smoke/E2E뿐이며 합계 ≈1,500~3,500건입니다. 일일 한도(50,000)를 앱 사용자와 나눠 쓰므로 **태평양 자정 직후**(한국 16:00, 서머타임 해제 기간 17:00)에 돌립니다.
  - 레거시 마이그레이션 dry-run은 게이트에 없습니다(`--yes` 없이는 예상치만 보이고 멈추고, `--yes`면 수만 건을 읽습니다). 필요할 때 따로 돌리는 절차와 단계별 예상 읽기는 `docs/deployment/firebase-vercel-release.md` "Release verification gate"에 있습니다.
