# Schedule Manager Agent Context

> 마지막 업데이트: 2026-08-25 (바우처 현황 표 통일 · 달력 다중 선택 · 패턴 부분 적용)
> 목적: 에이전트가 `smart-schedule-v2`의 **현재 상태**를 빠르게 파악하기 위한 문서입니다.
> 변경 이력(브랜치별)은 `docs/changelog.md`에 있습니다 — 이 문서는 "지금 어떻게 되어 있는가"만 담습니다.

## 프로젝트

| 항목 | 내용 |
| --- | --- |
| 앱 | 근무표 관리 시스템 (장애인 활동지원·요양·주거코치) |
| 기본 브랜치 | `master` |
| 배포 | Vercel |
| 데이터 | Firebase Auth + Cloud Firestore |
| 주 사용자 | 고령 지원인력 + 엑셀에 익숙한 사회복지사 |

## 어디를 먼저 읽을까

| 알고 싶은 것 | 문서 |
| --- | --- |
| 모듈 지도(레이어·디렉터리·테스트 하네스) | `docs/module-index.md` |
| 데이터 흐름과 ⚠️ 경계 변환 지점 | `docs/구동흐름도.md` |
| 과거 사고와 재발 방지 | `docs/errors.md` |
| 브랜치별 변경 이력 | `docs/changelog.md` |
| 운영 스크립트 절차 | `docs/development/operations-scenarios.md` |
| ⛔ `vibecoding/` 폴더 | `vibecoding/_사본-안내-편집금지.md` — 전역 스킬의 **읽기 전용 백업 사본**이라 편집 금지 |
| 남은 리팩토링 계획 | `docs/modularization-plan-2026-08-09.md` |

## 실행과 검증

```bash
npm run dev
npm run lint                  # 경고 0 (--max-warnings=0)
npx tsc --noEmit
npm test                      # vitest — 에뮬레이터 없이 도는 것만
npm run build
npm run test:rules            # Firestore rules (에뮬레이터 필요)
npm run test:integration      # schedules 라우트 트랜잭션 (에뮬레이터 필요)
npm run test:e2e:emulator     # Playwright + 인증 (에뮬레이터 필요)
npm run smoke:http
git diff --check
```

에뮬레이터가 필요한 테스트는 `vitest.emulator.config.ts`로 분리돼 있습니다 —
`npm test`에 넣으면 "돌지 않는데 도는 것처럼 보이는" 상태가 되기 때문입니다.

**CI**(`.github/workflows/ci.yml`)가 매 푸시마다 두 job을 돌립니다:
`static`(lint · tsc · vitest · build · diff check)와 `emulator`(rules · integration · e2e).
로컬 Java는 **21 이상**이어야 합니다(firebase-tools 요구).

최신 검증(2026-08-25): lint · tsc · vitest **81 files / 638 tests** · build ·
test:rules 36 · test:integration 14 · test:e2e:emulator 9 · diff check 전부 통과.

## 기술 스택

- Next.js 15 App Router, React 19, TypeScript
- TailwindCSS, `@dnd-kit/core`, `react-hot-toast`, `date-fns`, `read-excel-file`
- Firebase Web SDK, Firebase Admin SDK, Firestore Rules
- Vitest(+jsdom·Testing Library), Firebase Rules Unit Testing, Playwright
- 브라우저 네이티브 인쇄(과거 `html2canvas`/`jspdf` 경로 제거)

## 코드 구조 (레이어)

```
app        라우트 어댑터만 (page 3줄 / api route 6줄 이내)
features   화면 슬라이스 — 오케스트레이션은 훅, 렌더는 소컴포넌트
components ui/ · layout/ 두 폴더만 (기능별 폴더 금지)
services   Firestore·API I/O
domain     순수 로직 (11개 디렉터리) — React·Firebase·@/utils·@/app import 금지
server     Admin SDK·HTTP 경계·캐시·레이트리밋 — @/features·@/components·@/utils import 금지
```

이 규칙은 문서가 아니라 **테스트가 강제**합니다 —
`src/architecture/architecture-boundaries.test.ts`(13개 규칙). 순환 참조 0건,
1행 경로 주석과 실제 경로 일치, 신규 파일 600줄 상한도 여기서 막습니다.

디렉터리별 담당 파일은 `docs/module-index.md`를 봅니다.

## 서버 API 경계

브라우저 직접 쓰기를 최소화하고 서버 API에서 권한·스키마·감사 로그를 처리합니다.

| API | 역할 |
| --- | --- |
| `/api/clients` | 대상자 create/update/soft-delete, staff 담당 대상자 서비스 설정 수정 |
| `/api/schedules` | 근무 create/update/delete, 계산·중복·한도·가산 재배분·캐시 무효화 |
| `/api/todos`, `/api/todos/[id]/done` | 할일 create/update/delete/done |
| `/api/house-coach-shifts` | 주거코치 근무 create/update/delete (**admin 전용**) |
| `/api/house-coach-config` | 근무 코드 프리셋·코치 파라미터 (admin) |
| `/api/patterns`, `/api/patterns/[id]/active` | 반복 패턴 create/update/delete/active |
| `/api/schedule-scenarios` | what-if 시나리오 create/update/delete (**만든 사람 + admin만**) |
| `/api/holidays` | 공휴일 조회 proxy, 저장/삭제, API key 저장 |
| `/api/unit-prices`, `/api/monthly-rates` | 장기요양 단가·월 시급 |
| `/api/staff-attendance` | 직원 근태 저장/삭제, 연차 부여값 |
| `/api/team-config` | 팀 목록 (admin) |
| `/api/reports/*` | 급여·자부담·월 사용량 집계 (reportSources 버전 게이팅 캐시) |
| `/api/schedules/mine` | 지원인력 본인 월 근무 (근무자별 버전 게이팅 캐시) |
| `/api/directories/rebuild` | 파생 요약 문서 자가 치유 (조각·누락 감지 시 원본에서 재생성) |
| `/api/signup` | 자가 회원가입 (무인증 + 이중 레이트리밋) |
| `/api/admin/*` | 계정 생성·활성 상태·비밀번호 초기화·가입 승인·데이터 초기화 |

`auditLogs`는 클라이언트 write 금지입니다. 서버 트랜잭션/배치 안에서 기록합니다.

**근무 저장 트랜잭션**은 이 저장소에서 가장 복잡한 경로입니다 — 읽기 순서·조회 범위·
재배분·캐시 무효화가 얽혀 있고 과거 버그 4건이 전부 여기서 나왔습니다.
손대기 전에 `docs/구동흐름도.md` §1을 읽으세요.

## 읽기 예산 (Spark 무료 한도)

읽기 50,000/일이 이 앱의 실질적 설계 제약이다. 사용자 수가 아니라 **동작 1회당 읽기**가
비용을 정하고, 그것이 역할별 인원만큼 곱해진다. 지켜야 할 규칙 셋:

1. **화면에 그리지 않는 것은 구독하지 않는다.** 달력은 대상자를 고르기 전에 근무를 한 건도
   그리지 않는다 — 그래서 `getCalendarClientScope`는 `null`(무스코프)을 절대 반환하지 않는다.
   레이어가 꺼져 있으면(주거코치) 구독도 걸지 않는다.
2. **검증 조회는 관여하는 축만 읽는다.** 겹침·일일 한도는 같은 근무자 또는 같은 대상자
   안에서만 성립한다(`fetchSchedulesForMutationScope`). ⚠️ 단 staff·worker에게 `workerId`
   축을 걸면 안 된다 — rules는 필터가 아니라 거부기라 담당 밖 문서가 섞이면 쿼리 전체가 거부된다.
3. **전원이 똑같이 읽는 데이터는 문서 1건으로 접는다**(공휴일·인력 디렉터리).
   그리고 **캐시 무효화 입도를 소비 단위에 맞춘다** — 조직 단위 버전으로 게이팅하면
   누가 어디서 1건만 저장해도 전원의 캐시가 식어 상시 콜드가 된다.

`npm run measure:read-budget`가 일일 총합을 게이트한다. 상세는
`docs/deployment/firestore-free-tier-optimization.md`.

## Firestore Rules

- `clients`·`schedules`·`todos`·`houseCoachShifts`·`patterns`·`holidays`·`settings`·
  `unitPrices`·`staffAttendance`·`auditLogs`·`scheduleScenarios`의 직접 쓰기는 차단하거나
  서버 경계로 제한합니다.
- 대상자 CRUD·한도 수정은 `/api/clients`로만. staff는 담당 대상자의 서비스 설정 필드만 수정 가능.
- `users` list는 활성 worker/coach 디렉터리 조회로 축소.
- `scheduleScenarios` 읽기는 **admin이거나 `ownerId == uid`**일 때만.
- ⚠️ Firestore는 목록 쿼리에서 **한 문서라도** 규칙에 걸리면 쿼리 전체를 거부합니다.
  staff용 조회에는 반드시 권한 스코프(`getValidationClientScope`)를 겁니다.
- 테스트: `tests/firestore/firestore.rules.test.ts` (32 tests).

## 데이터 모델 요약

주요 컬렉션: `users`, `clients`, `schedules`, `todos`, `houseCoachShifts`, `patterns`,
`holidays`, `settings`, `unitPrices`, `monthlyRates`, `staffAttendance`, `auditLogs`,
`scheduleScenarios`, `reportCache`, `reportSources`, `scheduleMutationLocks`,
`scheduleMutationRateLimits`.

**파생 요약 문서**(원본 쓰기와 **같은 batch/transaction**에서 갱신 — 따로 두면 어긋난다):
`holidayIndex/{YYYY}`(공휴일 연 1건), `directories/workers`(활성 지원인력·주거코치 1건).
전 사용자가 매 세션 읽는 참조 데이터를 낱개(30여 건·150여 건)로 읽던 것을 접은 것이다.
⚠️ 증분 갱신은 `merge: true`라 **문서가 없으면 만든다** — 그래서 "원본 전체에서 만들었다"는
표시(`complete`)는 전체 재작성만 찍고, 읽는 쪽은 표시가 없으면(조각이거나 없으면) 원본으로
**폴백**한다. 백필은 앱이 자동으로 한다 — 조각·누락을 감지하면 `POST /api/directories/rebuild`로
재생성하고 폴백이 스스로 풀린다(운영자가 할 일은 rules 배포뿐).
`reportCaches/workerMonth-{uid}-{YYYY-MM}`는 지원인력 본인 월 근무 캐시로,
`reportSources/schedulesWorker-{uid}-{YYYY-MM}` 버전으로만 무효화된다 —
**다른 사람 근무가 저장돼도 히트를 유지한다**(이게 이 분할의 핵심이다).

역할 값은 `admin`·`staff`·`coach`·`worker`입니다(예전 문서의 `houseCoach` 표기는 쓰지 않습니다).

**멀티롤(겸직)**: `users` 문서는 `roles: UserRole[]`가 정본이고 `role`은 대표 역할
(=`roles[0]`, 표시·하위호환용)입니다. 한 계정이 여러 역할을 동시에 가질 수 있습니다
(예: 주거코치 + 지원인력). 권한은 "보유 역할 중 하나라도 허용하면 허용"하는 합집합입니다.
역할 판정은 `src/domain/access/roles.ts`(`getUserRoles`/`hasRole`/`hasAnyRole`/
`canEditScheduling`/`canReadAllClients`)와 rules의 `rolesOf()`/`hasRole()`로 일관 처리하며,
`roles`가 없는 레거시 문서는 `[role]`로 폴백합니다.

**denormalize 되는 값**(대상자 설정이지만 근무 문서에도 저장): `clientName`,
`splitBonusAtMidnight`. 형제 재배분·명세서·삭제 복원이 대상자 문서 없이 동작해야 하기 때문입니다.

## 계산 규칙에서 자주 틀리는 곳

- **현황 표 열 정의**: `사용 = 실근무 + 가산`, `잔여 = 배정 − 사용`입니다. 도메인의
  `ServiceRow.usedHours`가 이미 가산을 **포함**하므로 `실근무 = usedHours − bonusHours`로
  파생합니다(`helpers/voucherTable.ts`). 표 아래 총합 행(`합계`)은 배정이 있는 시간(h)
  바우처만 더합니다 — 자부담·요양급여·시니어(회)는 제외.
- **이월 이력 조회가 실패하면 이월이 0이 아니라 부풀어 오릅니다.** `historicalSchedules`가
  비면 과거 월 사용량이 0으로 잡혀 월 배정이 그대로 잔여로 누적됩니다(8월 시작·복지부 180h면
  10월 이월이 360h). 실패를 빈 배열로 대신하지 말고 `historicalLoadFailed`로 노출해
  화면이 경고하게 하세요(`carryover.test.ts`가 이 방향을 고정합니다).
- **가산 일 4h 캡**은 활동지원·자부담을 합쳐 **근무자 1명·하루** 단위로 공유합니다.
  활동지원이 우선이라, 자부담이 먼저 저장돼 있어도 활동지원을 추가하면 기존 자부담 문서의
  `bonusHours`가 줄어듭니다(형제 갱신).
- **활동지원·자부담은 30분 격자**(`HALF_HOUR_ROUNDING_SERVICES`)로 실근무·가산 기준시간을
  반올림합니다. 이 집합은 표시가 아니라 **저장값 산출**에 쓰입니다.
- **월 경계**: 자정 넘김 근무의 실근무는 대상자 월 한도 계산에서만 00시 기준으로 나눕니다
  (`monthlyAttribution`). 건수·급여·근무자 실적은 시작일 달에 귀속합니다.
- **빈 칸 = 삭제**: 대상자 한도 편집에서 값을 지우면 문서의 키를 지워야 합니다
  (`clientEditorForm`의 `deleteFields`). 남겨두면 예전 한도가 계속 적용됩니다.
- **주거코치는 일요일 가산 없음**(격일제 특성). 돌봄코치·일용근로는 있습니다.
- **기관 서비스(주간활동·데이케어)는 한 인력이 여러 대상자를 동시에 담당**합니다
  (`allowsConcurrentClients`). 그래서 ① 근무자 겹침 검사에서 "같은 기관 서비스 + 다른 대상자"는
  충돌이 아니고, ② 일일 한도 합산도 근무자가 아니라 **대상자 축**으로 셉니다
  (`matchesDailyLimitScope`). 서비스가 다른 겹침(데이케어 ↔ 활동지원·주거코치 근무)과
  같은 대상자의 중복은 그대로 차단합니다.

## 자동화된 운영 점검

- `npm run smoke:http` — Next dev server를 임시 포트에 띄워 주요 라우트 HTML 렌더를 확인.
  더미 public Firebase env를 쓰므로 인증·저장 검증은 아닙니다.
- `npm run smoke:remote` — `SMOKE_BASE_URL`/`VERCEL_PREVIEW_URL`이 있으면 원격 라우트 확인.
- `npm run smoke:remote:roles` — 역할별 API 권한 smoke. Firebase API key와 역할별 테스트 계정 env 필요.
- `npm run smoke:vercel-readiness[:strict]` — 배포 직전 env·파일 점검(strict는 누락을 실패 처리).
- `npm run backup:export` — 전 컬렉션 JSONL 덤프(Spark 요금제에서도 동작).
- `npm run measure:read-budget` — 무료 한도(50,000 읽기/일) 대비 **일일 총합**을 모델링한다.
  세션당 읽기를 실데이터로 재고 역할별 인원 × 콜드 세션 수를 곱한다
  (`--admins=5 --staff=20 --workers=150 --sessions=2`). 경보 35,000 / 실패 50,000.
  쓰기는 없지만 세는 것 자체가 읽기라 한도가 빡빡한 날엔 돌리지 않는다.

## 배포 시 주의

- **인덱스 먼저**: `firestore.indexes.json`을 코드보다 먼저 배포하고 생성 완료를 확인합니다.
  순서를 어기면 해당 화면의 조회가 실패합니다(과거 `houseCoachShifts (coachId,date)`,
  `scheduleScenarios (ownerId,year,month,updatedAt)` 사례).
- **마이그레이션**: 계산 규칙을 바꾸면 기존 문서를 재계산하고 영향 월의 `reportSources`
  버전을 올려야 합니다. 소스가 안 바뀐 달은 배포해도 옛 요약이 나옵니다.
  현행 백필 스크립트는 `npm run migrate:recalc-surcharge-break`(멱등, `--dry-run` 지원)입니다.
- `scripts/migrate-*.js`는 TS 모듈을 import할 수 없어 계산 로직의 **미러**를 들고 있습니다.
  원본(`domain/schedule/*`)을 고치면 미러도 함께 고쳐야 합니다.

## 남은 과제

`docs/modularization-plan-2026-08-09.md`의 부록 C(후속 과제)와 아래:

1. 주 52시간 서버측 하드 가드(현재 클라이언트 미리보기 가드만).
   **월 배정(활동지원 시간·장기요양 금액·돌봄코치 월 59h) 하드 가드도 서버에 없다** —
   패턴 적용·일괄 작업은 `patternBudgetPlan`/`bulkSchedulePlan`으로 사전 검사하지만
   모달 단건 저장·드래그·CSV로는 배정을 넘길 수 있다.
2. staff의 근무자 축 겹침 미리보기 복원 — 서버 조회 엔드포인트 필요(저장은 서버가 이미 막음).
3. 마이그레이션 스크립트의 `.js` 미러 제거(tsx 러너 도입).
4. `MatrixView` 가상화 — 130행 × 31열을 가상화 없이 렌더.
5. PITR·예약 export 실제 활성화(운영자 1회 실행 필요) — `docs/deployment/firestore-backup.md`.
6. `PatternList`가 admin 분기에서 `clients`·`patterns`를 무필터 구독하는데 patterns 탭은
   staff에게도 열려 있다 → rules상 staff에게 쿼리 전체가 거부될 수 있다(확인 필요).
   `ClientList`의 `subscribeClientsForUser` 방식이 정답이다.
7. **사회복지사·관리자가 대상자 여러 명의 한 달을 펼치는 조회**가 남은 최대 비용이다.
   (admin·coach의 무필터 월 구독은 4차에서 없앴다 — 달력은 대상자를 고르기 전에 근무를
   그리지 않으므로 아예 읽지 않는다.) 남은 비용은 `여는 대상자 수 × 대상자당 월 근무`에
   정확히 비례하고, **화면에 실제로 그리는 데이터**라 스코프로는 더 줄일 수 없다.
   팀 단위(3~8명)면 한도 안이고 담당 15명을 전부 펼치면 넘는다.
   다음 단계 2안(대상자별 월 캐시 / 캐시 + 라이브 dirty 신호)은
   `docs/deployment/firestore-free-tier-optimization.md` 4차 절 §남은 항목에 있다.
