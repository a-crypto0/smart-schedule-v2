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
