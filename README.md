# Schedule Manager

사회복지 센터의 대상자별 지원인력 근무표, 바우처 사용 시간, 주거코치 야간 근무, 반복 패턴, 공휴일, 장기요양 단가, 직원 근태와 급여 기초 데이터를 관리하는 Next.js 애플리케이션입니다.

## 현재 기준

| 항목 | 내용 |
| --- | --- |
| 작업 경로 | `work/smart-schedule-v2` |
| 작업 브랜치 | `master` |
| 기준 커밋 | `0d52603 chore: refresh dependency lockfile audit fixes` + 현재 working tree |
| 런타임 | Next.js 15.5.x, React 19, TypeScript, Firebase Auth/Firestore |
| 배포 대상 | Vercel + Firebase |

## 주요 구현 상태

- 서버 API 경계: clients, schedules, todos, houseCoachShifts, patterns, holidays/settings API key, unitPrices, staffAttendance, admin accounts, data reset.
- Firestore Rules: 운영 컬렉션의 브라우저 직접 쓰기 차단, auditLogs 클라이언트 쓰기 차단, users list 축소.
- 감사 로그: client/schedule/todo/houseCoachShift/pattern/holiday/unitPrice/staffAttendance/admin/data-reset 작업 기록.
- 운영 기능: 통합 달력, DnD 이동/복사, 센터 공통 todo, 반복 패턴 적용, 직원 근태, 급여 CSV, A4 가로 PDF 저장/브라우저 인쇄 분리.
- 성능: PDF 관련 무거운 의존성은 동적 import로 분리되어 `/calendar` First Load JS가 약 267kB입니다.
- 최적화: 달력 날짜별 항목 bucket, 대상자 담당자 lookup, SummaryPanel 대상자별 schedule grouping을 순수 유틸로 분리했습니다.
- 운영 배포 게이트: Preview/Production release verify, 역할별 smoke, 일정 API 읽기 후보 측정, Playwright 핵심 화면/접근성 검증을 자동화합니다.

## 검증 결과

2026-06-19 기준 최신 로컬 검증:

| 명령 | 결과 |
| --- | --- |
| `npm.cmd run lint` | 통과 |
| `npm.cmd test` | 통과: 31 files / 144 tests |
| `npm.cmd run build` | 통과: Next.js production build |
| `npm.cmd run test:rules` | 통과: 23 tests |
| `npm.cmd audit --audit-level=high` | 통과: high 없음 |
| `git diff --check` | 통과 |
| `npm.cmd run smoke:http` | 통과: 더미 public Firebase env로 `/login`, `/dashboard`, `/calendar`, `/settings` 200 |

`npm audit`에는 high/critical advisory가 없습니다. 남은 moderate 5건은 `firebase-tools` 경유 OpenTelemetry advisory와 Next 경유 PostCSS advisory이며, `npm audit fix --force`가 Firebase/Next breaking downgrade를 제안하므로 upstream 패치 추적 대상으로 둡니다.

## 완성도 평가

| 영역 | 등급 | 완성도 | 근거 |
| --- | --- | ---: | --- |
| 제품 기능 | A | 98.8% | 핵심 운영 기능과 기존 HIGH/MEDIUM/LOW TODO 대부분 구현, 로컬/원격 smoke 자동화 준비 |
| 보안/권한 | A+ | 99% | 운영 쓰기 서버 API화, `clients` 직접 쓰기 차단, rules/emulator 검증 통과 |
| 유지보수 | A | 98% | 순수 유틸 분리와 테스트 보강, smoke/readiness/role smoke 자동화 추가, 남은 대형 컴포넌트 분리 필요 |
| 종합 | A- | 96% | Production read-only UI/a11y 검증은 통과, 역할별 smoke와 Firestore 데이터 gate는 시크릿/테스트 계정 부재로 미확정 |

## 남은 계획

1. 실계정 역할별 smoke: `npm.cmd run smoke:remote:roles`를 Preview URL, Firebase API key, admin/staff/coach/worker 테스트 계정 env와 함께 실행.
2. 데이터 gate: 로컬에서 사용할 수 있는 Firebase Admin credential로 `migrate:roles -- --dry-run`, `check:roles`, `measure:schedule-api` 실행.
3. moderate advisory 5건 추적: Firebase/Next upstream 패치가 포함된 버전에서 별도 검증. `npm audit fix --force`는 breaking downgrade라 사용하지 않음.
4. 다음 리팩토링/최적화: `UnifiedCalendar`, `ClientList`, `AccountList`, `SummaryPanel`의 더 큰 hook/selector/panel 분리는 별도 브랜치에서 진행.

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
- `release:verify:*`: 로컬 gate, strict readiness, 데이터 품질, 일정 API 측정, remote smoke, Playwright 검증을 순차 실행합니다. Production 검증은 read-only만 허용합니다.
