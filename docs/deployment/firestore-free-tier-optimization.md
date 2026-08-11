# Firestore 무료한도(Spark) 검토 및 읽기 최적화

> 작성: 2026-06-20 / 브랜치: `claude/youthful-goodall-jatkkm`
> 목적: ① 배포 완성도 주장 재검토, ② 미검증 항목 검증 방법, ③ 직원 30명 + 지원인력 100여명 규모에서 Firebase 무료(Spark) 한도를 넘지 않기 위한 데이터(특히 읽기) 최적화.

Spark 무료 한도(자격 DB 1개 기준): **읽기 50,000/일, 쓰기 20,000/일, 삭제 20,000/일, 저장 1 GiB, 송신 10 GiB/월.**

---

## 1. 배포 완성도 검토

### 결론
직전 세션의 "릴리스 검증 ~96%" 자체는 **정직하고 근거가 탄탄**하다. 다만 그 수치는 *릴리스 검증 준비도*의 자기평가이며, 사용자의 실제 목표(130명 운영)에서 더 중요한 **운영 규모 읽기 안전성**은 포함하지 않는다. 그 차원은 현재 **검증 안 됨 + 위험 있음**(아래 3장)이다.

### 근거가 확인된 부분 (코드/문서 직접 확인)
- 로컬 게이트가 실제 존재·통과 가능: `lint`, `npm test`(31 files/144 tests), `test:rules`(23 tests), `build`, `audit --audit-level=high`, `git diff --check`, `smoke:http`. 증거는 `docs/deployment/firebase-vercel-release.md`(2026-06-19)에 기록됨.
- 릴리스 게이트 오케스트레이터 `scripts/release-verify.js`가 13개 체크를 순차 실행(로컬 + strict readiness + roles dry-run + check:roles + measure:schedule-api + remote role/e2e/a11y).
- "blocked" 항목의 사유가 정확함: 역할 테스트 계정 env 부재, `vercel env pull`의 sensitive 값 마스킹, `SETUP_BOOTSTRAP_SECRET_ROTATED` 미설정.

### 바로잡을 점 / 누락
1. **"blocked = 검증 불가"는 과한 표현.** 보안상 로컬에서 막히도록 설계됐을 뿐, 방법이 있으면 검증 가능하다(2장). 직전 세션은 `vercel env pull`만 시도해 마스킹에 막혔다.
2. **기존 무료한도 게이트(`measure:schedule-api`)는 필요하지만 불충분.** 이 스크립트는 `/api/schedules` *변경 시 중복검사 읽기 범위*(월±1일 schedules + houseCoachShifts + 대상자 연간 돌봄코치)만 측정하고 단일 수치를 35k로 게이트한다. **여러 사용자가 무거운 패널을 여는 곱셈(viewer × 월 이동)** 은 모델링하지 않는다 → 게이트는 통과하면서도 실제 일일 읽기는 한도에 근접/초과할 수 있다.
3. 이 클론에서는 라이브 Vercel deployment 상태·원격 smoke 결과·실측 Firestore Usage를 **재확인할 수 없다**. 1·2장은 코드·문서 기반 검토 + 검증 절차 제공이다.

---

## 2. 미검증 항목 검증 방법

| 막힌 항목 | 왜 막혔나 | 검증 방법 |
| --- | --- | --- |
| 역할별 API smoke (admin/staff/coach/worker) | `SMOKE_*_LOGIN_ID/PASSWORD`, `SMOKE_FIREBASE_API_KEY` 부재 | Firebase에 **전용 테스트 계정 4개** 생성(`/setup` 또는 admin UI) → env에 로그인ID/PW + 웹 API key 설정 → `npm run smoke:remote:roles`(또는 `release:verify:production`)를 **production 대상 로컬 실행**. 무쓰기(invalid no-write payload)라 운영 데이터 영향 없음. |
| `check:roles`, `measure:schedule-api`, `migrate:roles --dry-run` | `vercel env pull`이 `FIREBASE_SERVICE_ACCOUNT_KEY`를 빈 값으로 마스킹 | **Vercel 우회**: Firebase Console → 프로젝트 설정 → 서비스 계정 → **새 비공개 키 생성**으로 service account JSON을 직접 받아 `FIREBASE_SERVICE_ACCOUNT_KEY`(또는 split `FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY`)로 로컬 설정 → 스크립트 실행(읽기 전용; `migrate`는 `--dry-run`). 대안: **GitHub Actions** 시크릿 주입 후 CI 실행. |
| `SETUP_BOOTSTRAP_SECRET_ROTATED=true` | post-setup 시크릿 상태 미설정 | bootstrap admin 프로비저닝 완료 + 시크릿 제거/회전 확인 후 Vercel(Production+Preview)에 `SETUP_BOOTSTRAP_SECRET_ROTATED=true` 설정 → `smoke:vercel-readiness:strict` 통과. (코드 변경 아님) |
| 패널 읽기 무료한도 실측 | 기존 게이트가 패널 곱셈 미모델링 | 최적화 적용 후 **Firebase Console → Usage**에서 대표적 하루(월말 급여 포함) 읽기량 확인, 사용량 알림 설정. |

---

## 3. 무료한도 데이터 최적화

### 3.1 검증 결과

**쓰기 — 안전(여유 큼).** 모든 쓰기는 `/api/*` 서버 경계 통과. 행동당 증폭 2배(문서 1 + `auditLogs` 1) + 일정 변경 시 rate-limit 1 / lock 삭제 1~3. 130명 일반 사용 시 일일 ~600, 피크 ~1,500 쓰기 → 20k의 7% 수준. 삭제도 극소.

**저장 — 중기 위험.** `auditLogs`가 보존정책 없이 무한 증가(연 ~250MB 추정) → 약 3년 후 1 GiB 근접. (읽기/쓰기와 별개 차원; 4번 항목 참조.)

**읽기 — 진짜 위험(소스 직접 확인).** 일부 리스너가 **컬렉션 전체를 viewer마다 재읽기**한다.

| 진입점 | 쿼리 | 1회 오픈 읽기(추정) |
| --- | --- | --- |
| `PayrollPanel.tsx:22`, `SelfPayPanel.tsx:19` → `schedule.service.ts:160` | 해당 월 schedules **무필터** | ~6,000 docs |
| `StaffAttendancePanel.tsx:45` | 연 전체 staffAttendance **무필터** | ~7,500 docs |
| `StaffAttendancePanel.tsx:43` + `AccountList.tsx:133` | users 전체 중복 구독 | ~130 docs ×2 |
| `src/lib/firebase.ts`(변경 전) | 로컬 캐시 없음 → 모든 (재)마운트가 서버 재읽기 | — |

**완화 요인(확인됨):** 설정 페이지는 활성 탭만 렌더(`settings/page.tsx:163`, lazy mount), 무거운 패널은 **admin 전용**(`adminOnly:true`). 따라서 worker/staff 100/30명이 아니라 **소수 admin 파워유저**가 위험원이다.

**남는 실질 위험:** ① admin의 **연말 정산(급여 12개월 스윕 ≈ 72k 읽기/세션)**, ② 월말 다수 admin 동시 급여 조회, ③ 캐시 부재로 인한 캘린더 월 이동 반복 재읽기.

> 핵심 통찰: 서버 API로 옮겨도 Admin SDK 읽기는 **같은 DB 단위 할당량에 카운트**되므로 단순 서버화로는 읽기가 줄지 않는다. 효과는 **로컬 캐시 + 쿼리 스코핑 + 집계 캐시**에서 나온다.

### 3.2 구현 내용 (이번 PR)

**Lever 1 — Firestore `persistentLocalCache`(멀티탭) 활성화 [전역·고효과·저위험] ✅**
- `src/lib/firebase.ts`: `getFirestore(app)` → `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`. SSR/빌드(Node)는 IndexedDB가 없으므로 `getFirestore` 폴백, HMR·영속 캐시 불가 환경은 try/catch 폴백.
- **효과:** 이미 받은 문서의 재마운트·월 재이동·새로고침·멀티탭·동시 중복 리스너가 서버 재읽기 없이 캐시 제공(서버에서 실제 가져온 문서만 과금). 모든 사용자·패널·캘린더 반복 탐색의 누적 읽기를 크게 절감. CLAUDE.md가 명시 허용한 옵션(서비스워커와 무관).

**Lever 2 — 급여/자부담 서버 집계 캐시 [연말·동시 admin 버스트 차단] ✅**
- 신규 읽기전용 엔드포인트 `GET /api/reports/payroll`·`/api/reports/self-pay`(admin 전용, `src/app/api/reports/*`)가 `src/server/cache/reportCache.ts`(문서 작성 당시 `src/lib/reportCache.ts`)로 월 요약을 계산·캐시(`reportCaches/{payroll|selfPay}-YYYY-MM`). 패널(`PayrollPanel`·`SelfPayPanel`)은 월 전체 schedules 직접 구독을 제거하고 요약 1건만 fetch + "새로고침" 버튼(강제 재계산) 추가. 시급 적용·CSV는 그대로 클라이언트.
- **무효화:** `reportSources/{kind}-{key}` 버전 카운터를 `/api/schedules`·`/api/house-coach-shifts`·`/api/holidays` 쓰기 "이후" **best-effort**로 증가(원래 트랜잭션은 손대지 않음 → 핵심 일정 기능 무위험). 캐시는 계산 시점 버전을 저장하고 버전이 같으면 재계산 없이 반환.
- **효과:** 변경 없는 월은 조회 시 버전 docs + 캐시 doc ≈ **수 건 읽기**. 연말 12개월 스윕(≈72k) → 각 월이 마감 시점에 한 번 계산돼 있으면 ≈ 십수 건. 재계산은 그 달 데이터가 실제 바뀐 경우에만 발생.
- **신뢰 모델:** best-effort 무효화라 (드물게) 버전 증가 유실 시 캐시가 잠깐 낡을 수 있어, 패널 "새로고침"으로 항상 강제 재계산 가능. 급여 정합성 최우선.

**Lever 3 — 근태 패널 staff 스코핑 [저위험·인덱스 불필요] ✅**
- 근태(`staffAttendance`)는 휴가/병가 등 **건수가 적은** 기록이며 패널은 한 번에 한 명만 표시. `subscribeStaffAttendanceForStaff(staffId)`(`where("staffId","==",id)` — 단일 필드 자동 인덱스, **복합 인덱스/배포순서 위험 없음**)로 전환하고 연(年)은 클라이언트 필터 → 연도 이동 시 추가 읽기 0.

**Lever 4 — `auditLogs` 보존 필드 [저장 1 GiB 대비] ✅(필드만)**
- 모든 감사 로그 빌더(`src/utils/auditLog.ts`)에 `expireAt`(timestamp + `AUDIT_LOG_RETENTION_DAYS`=730일) 추가. **실제 자동삭제는 Firebase Console에서 `auditLogs.expireAt`에 TTL 정책을 켜야 동작**(아래 배포 절차). 복지/근무 감사로그 보존기간은 **법적 요건**에 맞춰 조정.

### 3.3 배포 시 주의
- **Firestore 규칙 동반 배포:** `reportCaches`/`reportSources` 클라이언트 차단(`allow read,write: if false`) 블록 추가 → 새 코드와 함께 `firestore:rules`를 배포해야 클라이언트가 캐시 컬렉션에 접근하지 않는다(서버 Admin만 사용).
- **인덱스:** 본 PR은 신규 복합 인덱스를 요구하지 않는다(집계 캐시는 `date` 단일 범위 자동 인덱스, 근태는 `staffId` 동등 자동 인덱스).
- **auditLogs TTL(선택):** Firebase Console → Firestore → TTL → 컬렉션 `auditLogs`, 필드 `expireAt`로 정책 생성. TTL 삭제의 Spark 삭제 할당량 영향은 적용 후 Usage로 확인(현재 삭제량이 극소라 여유 충분).

### 3.4 운영 권장
- Firebase Console **Usage** 탭에서 월말 포함 대표 하루 읽기량을 실측해 50k 이내를 확인한다.
- 급여/자부담은 변경 없는 과거 월을 다시 열 때 캐시로 ≈수 건만 읽으므로 연말 정산도 안전권. 데이터를 방금 바꿨는데 수치가 낡아 보이면 패널 "새로고침"으로 강제 재계산.
- 연말 다수 admin 동시 사용이 매우 잦아지면 적용 후에도 Usage로 여유를 재평가한다.

---

## 변경 파일 (이번 PR)
- `src/lib/firebase.ts` — `persistentLocalCache`(멀티탭) 활성화 + SSR 폴백.
- `src/server/cache/reportCache.ts`(신규 — 당시 경로 `src/lib/reportCache.ts`) — 급여/자부담 서버 집계·캐시·버전 무효화.
- `src/app/api/reports/payroll/route.ts`·`self-pay/route.ts`(신규) — admin 전용 읽기 엔드포인트.
- `src/services/report.service.ts`(신규) — 패널용 fetch 클라이언트.
- `src/features/settings/components/PayrollPanel.tsx`·`SelfPayPanel.tsx`(당시 경로 `src/components/settings/`) — 월 전체 구독 제거 → 캐시 fetch + 새로고침.
- `src/app/api/schedules/route.ts`·`house-coach-shifts/route.ts`·`holidays/route.ts` — best-effort 버전 무효화 호출(트랜잭션 외부).
- `src/services/staff-attendance.service.ts`·`StaffAttendancePanel.tsx` — 근태 staff 스코핑.
- `src/utils/auditLog.ts` — 모든 감사 로그에 `expireAt` 필드(+ 테스트 갱신).
- `firestore.rules` — `reportCaches`/`reportSources` 클라이언트 차단.
- `src/utils/dataReset.ts` — 데이터 초기화에 `reportCaches`/`reportSources` 포함.
- `docs/deployment/firestore-free-tier-optimization.md` — 본 문서.

## 검증 (이번 PR, 로컬)
- `npm run lint` ✅ (0 warnings)
- `npm test` ✅ 31 files / 144 tests (auditLog 빌더 `expireAt`, dataReset 목록 갱신 포함)
- `npm run build` ✅ (`/api/reports/payroll`·`self-pay` 라우트 컴파일 확인)
- `npm run test:rules` ✅ 1 file / 23 tests (Firestore 에뮬레이터)
- `npm run smoke:http` ✅ `/login` `/dashboard` `/calendar` `/settings` `/manifest.webmanifest` 200
- 브라우저 수동(권장): DevTools에서 캘린더 월 **재**이동·급여 패널 재오픈 시 Firestore 읽기 급감, 급여/자부담 "새로고침"이 강제 재계산하는지 확인.

---

## 2차 최적화 (claude/ui-permissions-performance-fixes-it5qmm)

> 배경: 사용자 5명 기준으로 일 읽기 약 30,000이 소모돼(무료 한도 50,000/일의 60%) 목표 규모
> (사회복지사 30명 + 지원인력 100명)로는 확장이 불가능했다. 원인은 사용자 수가 아니라
> **동작 1회당 읽기량**이었다.

### 위 1차 문서와 달라진 사실

1차에서 "적용됨"으로 기록한 **Lever 1(persistentLocalCache)은 이후 기본값이 뒤집혀 있었다.**
`src/lib/firebase.ts`가 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE === "1"`일 때만 영속 캐시를
쓰고 기본은 `memoryLocalCache()`였는데, 이 env는 리포지토리 어디에도 설정돼 있지 않다.
즉 **운영은 메모리 캐시로 동작**했고 새로고침·탭 이동·PWA 콜드 스타트마다 모든 리스너 결과를
전량 재읽기했다.

### 적용 내용

**A. 영속 캐시 기본 활성화 + 로그아웃 시 삭제**
- `src/lib/firebase.ts`: 기본을 `persistentLocalCache`(멀티탭)로 되돌리고, env를 **opt-out**
  (`NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0`)으로 의미 반전. 공유 PC 정책이 필요한 배포만 끈다.
- `clearFirestoreCache()` 신설 + `auth-context` 로그아웃에서 호출 → `terminate` 후
  `clearIndexedDbPersistence`로 IndexedDB를 비우고 `/login`으로 하드 이동한다.
  (공유 PC 잔존 우려를 캐시를 끄지 않고 해소한다.)

**B. 이월 이력 로드 지연 + 서버 집계 캐시로 대체 — 최대 소비원**
- 달력 진입 시 무조건 연초~전월 근무를 읽던 경로(admin은 센터 전체 = 추정 5만 건)를,
  소비처(현황 패널·바우처 제안)가 **열렸을 때만** 읽도록 `useCalendarData(..., loadHistorical)`로 게이트.
- 열렸을 때도 원본 근무 대신 **월별 사용량 요약**을 받는다:
  `src/domain/schedule/monthlyUsage.ts`(순수) + `getOrComputeMonthlyUsage`(reportSources 버전 캐시 재사용)
  + `GET /api/reports/monthly-usage` + `src/services/monthly-usage.service.ts`.
  요약을 합성 근무로 되돌리므로 `carryover.ts`·SummaryPanel은 **무변경**이며,
  `monthlyUsage.test.ts`가 원본 대비 이월·연간 계산 동일성을 고정한다
  (연말 12/31→1/1 자정 분할 포함).
- 응답은 호출자 가시 범위로 좁힌다 — admin/coach는 전체, staff는 담당 대상자만.

**C. 서버 충돌검사 쿼리 스코프화**
- `src/server/routes/schedules.ts`: 날짜 범위만으로 조직 전체를 읽던 충돌검사를
  `workerId in […]` + `clientId in […]` 두 축으로 좁히고 문서 id로 dedupe.
  시간 겹침·일 한도·가산 재배분은 모두 같은 근무자/대상자 안에서만 성립하므로 검증 결과는 동일하다.
- `src/server/routes/house-coach-shifts.ts`: 세 개의 범위 쿼리를 `coachId in […]` /
  `workerId in […]`로 좁힘(특히 겸직 교차검사가 센터 전체 `schedules`를 읽던 것).
- 공용 헬퍼 `src/domain/shared/inQueryChunk.ts`(클라이언트 서비스와 공유).
- **⚠ 배포 순서**: `firestore.indexes.json`에 추가한 `houseCoachShifts (coachId, date)` 인덱스를
  **코드보다 먼저** 배포해야 한다(미배포 시 쿼리 실패). `schedules`의 `(workerId,date)`·
  `(clientId,date)` 인덱스는 이미 존재한다.

**D. 구독 범위·재구독 정리**
- `getVisibleClientScope`/`getDefaultClientScope`가 매번 새 배열을 반환해 구독 effect deps의
  identity가 흔들리던 문제 → `clientScopeKey`(내용 기반 키)로 고정.
  무관한 `clients` 스냅샷 하나에 근무·할일·주거코치 리스너가 통째로 재구독(=결과 전량 재과금)되던 것을 제거.
  적용: `useCalendarData`, `useDashboardOverview`, `PatternList`.
- 공휴일 전체 컬렉션 구독 → 달력은 `subscribeHolidaysForYearRange(year-1, year)`,
  설정 개요는 `subscribeHolidaysByYear(year)`. (관리 화면 `HolidayPanel`은 전체 목록이 필요해 유지.)
- `PendingApprovalsCard`가 `subscribeAllUsers`(130+건)로 읽던 것을
  `subscribePendingApprovalUsers`(`approvalStatus == "pending"`)로 축소.

### 검증

lint · `tsc --noEmit` · vitest 64 files / 455 tests · build · `test:rules` 30 ·
`test:integration` 9(충돌검사 스코프 2축 회귀 테스트 추가) · `smoke:http` · `git diff --check` 통과.

### 배포 후 확인

- Firebase Console → Usage에서 대표적인 하루 읽기량을 재측정한다(경보 40,000/일 권장).
- 달력 진입(현황 패널 닫힘) 시 과거월 읽기가 없고, 현황을 열면 요약 1회만 나가는지 DevTools로 확인.
- 로그아웃 후 Application → IndexedDB가 비워졌는지 확인. (3차에서 이 동작은 opt-in으로 바뀌었다.)

---

## 3차 최적화 (claude/free-read-limit-exceeded-nbd2wm)

> 배경: **실사용자 1~10명인데 한도 50,000 읽기/일을 초과**했다. 이 앱은 로그인 수가 아니라
> **근무 문서 수**가 데이터 규모를 정한다 — 소수 관리자가 100여 명분 근무를 입력하므로
> 사용자가 적어도 월 수천 건 규모의 컬렉션을 반복 스캔하게 된다.
> 즉 원인은 사용자 수가 아니라 **동작 1회당 읽기량**이었다.

### 역할별 읽기량 (달력 1회 진입 기저치)

| 역할 | 1세션 추정 | 이유 |
| --- | --- | --- |
| admin | ≈ 8,000–10,000 | `getDefaultClientScope`가 `null` → 무필터 월 스캔 |
| **coach** | ≈ 8,000–9,000 | **admin과 동일 무게** — `canReadAllClients`가 `["admin","coach"]`라 coach도 `null` 스코프 |
| staff | ≈ 900–3,000 | `clientId in [담당]` 청크로 좁혀짐 |
| worker | ≈ 70–150 | `workerId== + clientId in` |

기저치만으로는 한도를 넘지 않는다. 실제 원인은 아래 **무스코프 13개월 스캔 3종**이었고,
그중 가장 큰 것은 **staff가 트리거**한다(현황 패널이 staff에게 기본 열림).

| # | 경로 | 조치 전 1회 | 언제 |
| --- | --- | --- | --- |
| **S1** | `getOrComputeMonthlyUsage`의 창 전체 스캔 | 25,000–78,000 | 현황 패널 열린 달력 진입. 캐시가 14개 월 버전 **전부** 일치해야 히트라 **연중 저장 1건이 연 캐시를 통째로 무효화** → 근무 입력 중엔 상시 콜드 |
| **S2** | `fetchSchedulesForYearValidation`의 무필터 1년치 | 25,000–45,000 | admin·coach의 돌봄코치 저장·드래그 복사·패턴적용/이달복사 패널 열기 |
| **S3** | 삭제 트랜잭션의 무필터 날짜 범위 | 2,000–9,000 | 이달 삭제(근무자 1명 30건 삭제에 센터 전체 한 달을 읽음) |

### 적용 내용

**A. S2 — 돌봄코치 연간 조회를 대상자·서비스로 스코프화 [최대 단일 절감]**
- 소비처(`domain/client/carryover.ts`)는 `clientId` + `service === "돌봄코치"`만 합산했는데
  클라이언트는 센터 전체 1년치를 읽고 있었다. **서버는 이미 정확히 좁혀 읽고 있었다**
  (`server/routes/schedules.ts`의 연간 한도 검사) — 그 쿼리를 그대로 미러링했다.
- `fetchSchedulesForYearValidation` → `fetchCareCoachAnnualSchedules(year, clientId)` /
  `fetchCareCoachAnnualSchedulesForClients(year, clientIds)`로 교체.
  `ScheduleEditorApi` 계약도 함께 좁혔다(시나리오 구현은 스냅샷 필터).
- 패널 2곳은 용도가 갈린다 → **충돌 검사는 대상 월만**(`fetchSchedulesForMonthValidation`),
  **연간 한도는 적용 시점에 관여 대상자만**. 돌봄코치 패턴이 없으면 연간 조회가 아예 안 나간다.
- 인덱스 `schedules (clientId, service, date)`는 이미 있어 **배포 순서 위험 없음**.

**B. S1 — `monthlyUsage` 캐시를 연 1건 → 월 13건으로 분할**
- 각 월 캐시를 **자기 달 `schedules-YYYY-MM` 버전만**으로 게이팅한다(공휴일 2개 연도는
  가산에 영향을 주므로 함께 게이트 — 공휴일 수정은 드물고 그때는 13개월 재계산이 맞다).
  → 저장한 그 달만 다시 계산한다.
- 엔드포인트에 `through=YYYY-MM` 추가. 이월은 전월까지만 쓰므로 **편집 중인 당월이 조립
  대상에서 빠져** 당월 저장이 이월 응답 캐시를 깨지 않는다.
- ⚠ 숫자가 바뀌지 않도록 각 월의 조회 범위를 `max(창 시작, 전월 말일)`로 잡았다
  (`monthlyUsageFetchRange`). 창 첫 달이 창 밖으로 나가지 않으므로 문서 집합이 기존과 동일하다.
  `monthlyUsage.test.ts`가 **월별 조립 = 창 전체 한 번 계산** 동일성을 고정한다.
- 병렬 처리라 공휴일 조회는 **프로미스**를 메모한다(값을 메모하면 13개월 재계산 시 2건이 26건이 된다).
- 캐시 문서 id가 바뀌므로 기존 `monthlyUsage-YYYY` 문서는 고아로 남는다(읽히지 않음).
  데이터 초기화 대상 컬렉션에는 이미 포함돼 있다.

**C. S3 — 삭제 트랜잭션 조회를 근무자 축으로 스코프화**
- 가산 캡 그룹 키가 `근무자|날짜`라 형제는 반드시 그 근무자들 안에 있다 → 무손실.
  규칙 단일 출처를 위해 `collectTypeAWorkerIds`(domain)를 추가하고 `chunkForInQuery`로 나눴다.
  POST 경로에만 적용돼 있던 스코프화를 DELETE에도 맞춘 것이다.
- 인덱스 `schedules (workerId, date)`는 이미 있어 **배포 순서 위험 없음**.

**D. 캐시 수명 — 로그아웃 시 캐시 삭제를 opt-in으로**
- 개인 기기 위주 운영이라 재로그인마다 전량 재읽기를 할 이유가 없다.
  `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`일 때만 비운다(공유 PC 배포용).
- `persistentLocalCache`에 `cacheSizeBytes: CACHE_SIZE_UNLIMITED` 추가 — 기본 40MB는
  근무 수만 건 규모에 부족해 LRU 축출 → 재읽기가 발생했다.

**E. 구독 재구독·과다 구독 정리**
- `getValidationClientScope`가 매 `clients` 스냅샷마다 새 배열을 반환해 패널 effect가
  1년치를 재조회하던 문제 → `useValidationClientScope` 훅으로 내용 기반 키 고정.
  (2차에서 `clientScopeKey`로 고친 패턴인데 이 경로만 누락돼 있었다.)
- 설정 개요가 정수 4개를 위해 `users`·`patterns` 전체를 구독하던 것을 **집계 쿼리**로 교체
  (`countUsers`/`countPatterns`). 집계는 결과 1,000건당 1회 읽기라 ~260건이 4회가 된다.
  승인 대기만 `subscribePendingApprovalUsers`로 실시간 유지(보통 0건).
- 근태 패널: `subscribeAllUsers`(130건) → `subscribeAdminAndStaffUsers`(수십 건).
- 공휴일 관리 패널: 컬렉션 전체 구독 → **연도 선택** + 해당 연도만 구독
  (전체 구독은 운영 연차에 비례해 계속 늘어난다). 과거 연도는 선택해서 그대로 조회·삭제 가능.
- 점검 플래그(`systemOperations/data-reset`)는 모든 `/api/*` 호출마다 1회 읽기였다 →
  프로세스 내 10초 TTL 캐시. 상태를 바꾸는 지점에서 `invalidateMaintenanceFlagCache()`로 비운다.

### 확인했지만 바꾸지 않은 것

- **staff의 `houseCoachShifts` 월 구독**은 달력에 실제로 표시되는 데이터다
  (`CalendarViews.tsx`가 날짜별 코치 근무 카드를 렌더). 게이트를 줄이면 기능이 사라지므로 유지.
- **admin·coach의 무필터 월 근무 구독(≈6,000건)** 은 달력의 본질적 데이터라 유지.
  영속 캐시로 재방문은 저렴하다. 더 줄이려면 월 근무를 요약 문서로 묶는 구조 변경이 필요하다.

### 별건으로 발견한 정합성 문제 (읽기와 무관)

`PatternList`가 `subscribePatterns`의 admin 분기에서 무필터 컬렉션을 구독하는데
patterns 탭은 staff에게도 열려 있다. `firestore.rules`는 staff에게 담당·팀 대상자만
허용하므로 **staff에게 쿼리 전체가 `permission-denied`로 거부될 가능성**이 있다
(Firestore는 한 문서라도 걸리면 전체를 거부한다). `ClientList`는 `subscribeClientsForUser`로
올바르게 처리한다. 이번 변경 범위 밖이라 손대지 않았다 — 별도 확인·수정 권장.

### 측정

`npm run measure:read-budget -- --year=2026 --month=8` (신규) — S1·S2·S3과 역할별 기저
읽기량을 실데이터로 세어 조치 전/후를 표로 출력한다. 쓰기는 없지만 **세는 것 자체가 읽기**라
한도가 빡빡한 날에는 돌리지 않는다.

### 배포 후 확인

1. admin으로 ① 돌봄코치 저장 ② 패턴적용 패널 열기 ③ 이달복사 패널 열기 →
   `schedules` 조회가 수십 건인지 DevTools로 확인.
2. staff로 달력 진입(현황 패널 기본 열림) → `/api/reports/monthly-usage`가 캐시 히트인지,
   **관리자가 근무 1건 저장한 직후에도** 히트인지 확인(B의 핵심).
3. 로그아웃 → 재로그인 시 IndexedDB가 **유지**되고 재읽기가 없는지 확인.
4. Firebase Console → Usage로 대표적 하루 읽기량 재측정(경보 40,000/일).
