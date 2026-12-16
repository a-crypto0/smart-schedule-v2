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
  (2026-11-09 이후 **12단계** — 레거시 마이그레이션 dry-run을 뺐다. 지금 목록은 `scripts/release-verify-core.js`.)
- "blocked" 항목의 사유가 정확함: 역할 테스트 계정 env 부재, `vercel env pull`의 sensitive 값 마스킹, `SETUP_BOOTSTRAP_SECRET_ROTATED` 미설정.

### 바로잡을 점 / 누락
1. **"blocked = 검증 불가"는 과한 표현.** 보안상 로컬에서 막히도록 설계됐을 뿐, 방법이 있으면 검증 가능하다(2장). 직전 세션은 `vercel env pull`만 시도해 마스킹에 막혔다.
2. **기존 무료한도 게이트(`measure:schedule-api`)는 필요하지만 불충분.** 이 스크립트는 `/api/schedules` *변경 시 중복검사 읽기 범위*(월±1일 schedules + houseCoachShifts + 대상자 연간 돌봄코치)만 측정하고 단일 수치를 35k로 게이트한다. **여러 사용자가 무거운 패널을 여는 곱셈(viewer × 월 이동)** 은 모델링하지 않는다 → 게이트는 통과하면서도 실제 일일 읽기는 한도에 근접/초과할 수 있다.
   (지금은 다르다 — `measure:schedule-api`는 저장 1건 단위 P95·최악을 count() 표본으로 재고(2026-11-09), 일일 총합은
   `measure:read-budget`이 읽기·쓰기·삭제 세 축으로 모델링한다. 아래 "7차" 절.)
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
- 신규 읽기전용 엔드포인트 `GET /api/reports/payroll`·`/api/reports/self-pay`(admin 전용, `src/app/api/reports/*`)가 `src/server/cache/reportCache.ts`(문서 작성 당시 src/lib/reportCache.ts)로 월 요약을 계산·캐시(`reportCaches/{payroll|selfPay}-YYYY-MM`). 패널(`PayrollPanel`·`SelfPayPanel`)은 월 전체 schedules 직접 구독을 제거하고 요약 1건만 fetch + "새로고침" 버튼(강제 재계산) 추가. 시급 적용·CSV는 그대로 클라이언트.
- **무효화:** `reportSources/{kind}-{key}` 버전 카운터를 `/api/schedules`·`/api/house-coach-shifts`·`/api/holidays` 쓰기 "이후" **best-effort**로 증가(원래 트랜잭션은 손대지 않음 → 핵심 일정 기능 무위험). 캐시는 계산 시점 버전을 저장하고 버전이 같으면 재계산 없이 반환.
- **효과:** 변경 없는 월은 조회 시 버전 docs + 캐시 doc ≈ **수 건 읽기**. 연말 12개월 스윕(≈72k) → 각 월이 마감 시점에 한 번 계산돼 있으면 ≈ 십수 건. 재계산은 그 달 데이터가 실제 바뀐 경우에만 발생.
- **신뢰 모델:** best-effort 무효화라 (드물게) 버전 증가 유실 시 캐시가 잠깐 낡을 수 있어, 패널 "새로고침"으로 항상 강제 재계산 가능. 급여 정합성 최우선.

**Lever 3 — 근태 패널 staff 스코핑 [저위험·인덱스 불필요] ✅**
- 근태(`staffAttendance`)는 휴가/병가 등 **건수가 적은** 기록이며 패널은 한 번에 한 명만 표시. `subscribeStaffAttendanceForStaff(staffId)`(`where("staffId","==",id)` — 단일 필드 자동 인덱스, **복합 인덱스/배포순서 위험 없음**)로 전환하고 연(年)은 클라이언트 필터 → 연도 이동 시 추가 읽기 0.

**Lever 4 — `auditLogs` 보존 필드 [저장 1 GiB 대비] ✅(필드만)**
- 모든 감사 로그 빌더(`src/domain/audit/auditLog.ts`)에 `expireAt`(timestamp + `AUDIT_LOG_RETENTION_DAYS`=730일) 추가. **실제 자동삭제는 Firebase Console에서 `auditLogs.expireAt`에 TTL 정책을 켜야 동작**(아래 배포 절차). 복지/근무 감사로그 보존기간은 **법적 요건**에 맞춰 조정.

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
- `src/server/cache/reportCache.ts`(신규 — 당시 경로 src/lib/reportCache.ts) — 급여/자부담 서버 집계·캐시·버전 무효화.
- `src/app/api/reports/payroll/route.ts`·`self-pay/route.ts`(신규) — admin 전용 읽기 엔드포인트.
- `src/services/report.service.ts`(신규) — 패널용 fetch 클라이언트.
- `src/features/settings/components/PayrollPanel.tsx`·`SelfPayPanel.tsx`(당시 경로 src/components/settings) — 월 전체 구독 제거 → 캐시 fetch + 새로고침.
- `src/app/api/schedules/route.ts`·`house-coach-shifts/route.ts`·`holidays/route.ts` — best-effort 버전 무효화 호출(트랜잭션 외부).
- `src/services/staff-attendance.service.ts`·`StaffAttendancePanel.tsx` — 근태 staff 스코핑.
- `src/domain/audit/auditLog.ts`(당시 src/utils) — 모든 감사 로그에 `expireAt` 필드(+ 테스트 갱신).
- `firestore.rules` — `reportCaches`/`reportSources` 클라이언트 차단.
- `src/domain/admin/dataReset.ts`(당시 src/utils) — 데이터 초기화에 `reportCaches`/`reportSources` 포함.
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
  > ⚠️ 대체됨(3차 D): 로그아웃 삭제는 `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`일 때만이다. 지금 기본은
  > 영속이고 로그아웃해도 남는다 — 공유 PC 배포 설정은 `firebase-vercel-release.md`의 Environment Contract.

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
- 소비처(당시 `domain/client/carryover.ts` — 지금은 `domain/schedule/careCoachLimit.ts`)는 `clientId` + `service === "돌봄코치"`만 합산했는데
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


---

## 4차 최적화 (claude/firebase-read-optimization-7elqpz)

> 배경: 관리자 4 + 사회복지사 6명인데도 한도에 근접했고, 목표는
> **관리자 5 + 사회복지사 20 + 지원인력 150 = 175명**이다.
> 3차까지의 조치는 전부 "동작 1회당 읽기"를 줄였지만, 정작 **가장 큰 소비원은
> 화면에 그리지도 않는 데이터를 읽는 것**이었다.

### 3차에서 남긴 전제가 틀렸다

3차 문서 §"확인했지만 바꾸지 않은 것"은 이렇게 적었다:

> admin·coach의 무필터 월 근무 구독(≈6,000건)은 달력의 본질적 데이터라 유지.

**본질적 데이터가 아니었다.** 달력은 대상자를 고르기 전에는 근무를 한 건도 그리지 않는다 —
`useCalendarViewModel`의 `filteredSchedules`가 빈 선택에서 `[]`를 반환한다. 그런데
`getVisibleClientScope`가 빈 선택을 `getDefaultClientScope`로 흘려보내 admin·coach에게
`null`(무스코프 = 센터 전체)을 돌려줬다. 즉 **관리자가 빈 달력을 보는 동안 월 전체를 읽고
통째로 버렸다.** 요약 문서 레이어를 만들기 전에, 안 그리는 것을 안 읽는 것만으로
최대 버킷이 사라졌다.

### 적용 내용

**1단계 — 그리지 않는 것은 읽지 않는다 (마이그레이션 0)**
- `getVisibleClientScope` → `getCalendarClientScope`. `null`을 절대 반환하지 않는다.
  선택 UI가 있는 역할(admin·staff·coach)은 고른 대상자만, 지원인력은 담당 범위.
  빈 배열이면 구독 헬퍼가 쿼리 없이 `[]`를 콜백한다(읽기 0).
- 주거코치 근무를 `layers.coach`가 켜졌을 때만 구독(기본값이 꺼짐인데 항상 읽었다).
- 인력 디렉터리 구독을 패턴 구독과 분리(담당 목록이 바뀔 때 ≈150건이 함께 재구독됐다).
- `historicalCacheKey`에서 대상자 스코프 제거 — 응답 범위는 역할이 정하는데 키에 선택을
  넣어 내용이 같은 응답을 대상자를 고를 때마다 다시 받았다.
- 관리자 대시보드 조회를 오늘까지로(관리자 화면은 todo·오늘 일정만 그리는데 8일치를
  스코프 없이 읽었다 ≈1,600건).

**2단계 — 검증 조회를 관여 축으로 (마이그레이션 0)**
- `fetchSchedulesForMutationScope` 신설. 저장·드래그는 그 대상자 + 그 근무자, 자동추천은
  그 대상자 + 후보 인력 전원. admin 기준 3일치 센터 전체(≈600건) → 수십 건.
- `fetchSchedulesForRangeValidation`(축 선택적) 신설. 패턴 적용은 패턴의 대상자·근무자 축,
  이달 복사는 선택 대상자 + 원본 근무자 축, CSV 가져오기는 파일이 만들 근무의 축.
  일괄 작성·수정은 축 대신 **실제로 손대는 날짜 범위**만 읽는다(월 전체 → 며칠).
- ⚠️ staff·worker는 종전 스코프 경로 그대로다. rules는 필터가 아니라 **거부기**라
  staff가 `workerId` 축으로 조회하면 담당 밖 문서가 섞여 쿼리 전체가 거부된다.
- `/api/reports/monthly-usage`의 `refresh=1`을 admin 전용으로. reportCache에 single-flight
  추가(캐시가 식은 직후 동시 진입 N명이 같은 조직 전체 조회를 N번 내던 것을 합친다).

**3단계 — 전원이 똑같이 읽는 참조 데이터를 문서 1건으로 (마이그레이션 필요)**
- `holidayIndex/{YYYY}` — 연 1건. 2개년 낱개(연 15~20건 × 2) → 2건.
- `directories/workers` — 활성 worker/coach 요약 1건. users 낱개 ≈150건 → 1건.
  화면이 쓰는 필드만 담아 무관한 인력의 `loginId`·`email`이 staff에게 나가지 않는다.
- 둘 다 원본 쓰기와 **같은 batch/transaction**에서 갱신된다(그래야 쓰기가 1건으로 끝난다).
- ⚠️ 증분 갱신은 `set(..., { merge: true })`라 **문서가 없으면 만든다.** 그래서 "원본 전체에서
  만들었다"는 표시(`complete`)를 두고, 그 표시는 **전체 재작성만** 찍는다. 읽는 쪽은 표시가
  없으면(= 조각이거나 없으면) 원본 구독으로 **폴백**한다 — 실패 방향이 항상 "조금 더 읽되 정확"이다.
  표시가 없었다면 관리자가 계정 1건만 수정해도 그 한 명만 담긴 요약이 전체로 위장돼
  **근무 모달의 지원인력 목록이 비고 배정이 막혔을 것**이다.
- **백필은 앱이 자동으로 한다(자가 치유).** 클라이언트가 조각/누락을 감지하면
  `POST /api/directories/rebuild`로 재생성을 요청하고, 서버가 원본에서 통째로 다시 만든다.
  이미 붙어 있는 `onSnapshot`이 완전한 문서로 다시 발화해 폴백이 자동으로 풀린다 —
  새로고침도 운영자 개입도 없다.

**4단계 — 지원인력 월 근무를 근무자별 버전 게이팅 캐시로**
- `reportCaches/workerMonth-{uid}-{YYYY-MM}` + `reportSources/schedulesWorker-{uid}-{YYYY-MM}`.
  ≈40건 → ≈6건(버전 3 + 캐시 1 + 담당 대상자 조회).
- 게이트를 **근무자별**로 두는 것이 핵심이다. 조직 단위 `schedules` 버전이면 누가 어디서
  1건만 저장해도 지원인력 150명 캐시가 전부 식어 입력 시간대엔 상시 콜드가 된다.
- 지원인력은 근무 편집 권한이 없어 실시간이 필요 없다 — 화면 복귀(visibilitychange·focus)에
  재요청한다.
  > ⚠️ 대체됨(2026-10-16, 10-15 한도 초과 대응): `focus`는 뺐다. `visibilitychange`에서 마지막으로 받은 지 10분
  > (`MY_MONTH_REFRESH_MS`)이 지났을 때만 다시 받는다. 창 포커스·탭 복귀 재요청이 한도 초과의 큰 몫이었다.
- DELETE 트랜잭션에 쓰기 상한 검사 추가(POST에만 있었다). 근무자별 버전이 늘면서 150건
  배치가 Firestore 상한(500)에 닿을 수 있게 됐다.

**0단계 — 예산 측정기 교체**
`measure:read-budget`이 동작 1회당 읽기만 세고 역할별 인원 × 세션을 곱하지 않아
**통과해도 일일 한도를 넘을 수 있었다**(false-safe). 세션당 읽기에 인원과 콜드 세션 수를
곱해 일일 총합을 게이트한다(경보 35,000 / 실패 50,000).

### 효과 (모델 — 실측 아님)

월 근무 6,000건 · 활성 대상자 100명 · 인력 150명 · 활성 패턴 100건 가정,
관리자 5 + 주거코치 1 + 사회복지사 20 + 지원인력 150, 하루 콜드 세션 2회:

| 한 세션에 여는 대상자 수 | 세션 1회/일 | 세션 2회/일 |
| ---: | ---: | ---: |
| 3명 | 20,500 (41%) | 32,000 (64%) |
| 5명 | 23,900 (48%) | 38,900 (78%) |
| 8명 | 29,100 (58%) | 49,200 (98%) |
| 15명(담당 전체) | 41,100 (82%) | 73,200 (146%) |

조치 전 같은 가정에서 **약 167,700(335%)**이었다.

### 남은 항목 — 사회복지사·관리자의 "대상자 여러 명 한 달" 조회

위 표가 말하는 것은 분명하다. **남은 비용은 (여는 대상자 수 × 대상자당 월 근무)에
정확히 비례한다.** 대상자를 팀 단위(3~8명)로 보면 한도 안이고, 사회복지사 20명이 각각
담당 15명을 전부 펼쳐 하루 두 번 콜드로 열면 넘는다.

이 항목은 **화면에 실제로 그리는 데이터**라 스코프를 더 좁힐 수 없다. 낱개 실시간 리스너를
쓰는 한 문서 1건당 1 읽기는 피할 수 없기 때문이다. 다음 단계는 둘 중 하나다.

1. **대상자별 월 캐시**(4단계의 대상자 축 버전) — `schedulesClient-{clientId}-{YYYY-MM}`.
   15명 = 900건 → 60건. 대신 편집자 화면에서 **다른 사람의 변경이 실시간으로 보이지 않는다**
   (본인 저장은 mutation 직후 재요청으로 즉시 반영된다). 협업 동시성을 포기하는 결정이라
   운영자 판단이 필요하다.
2. **캐시 + 라이브 dirty 신호** — 페이로드는 캐시에서 받고, 대상자·월별 **버전 문서만**
   실시간 구독해 바뀐 대상자-월만 다시 받는다. 실시간을 유지하면서 15명 기준 ≈75건.
   `scheduleVersions/{clientId}-{YYYY-MM}` 신설 + rules(대상자 기준 읽기 권한) +
   `in` 청크 10 유지(rules의 `get()` 20회 상한) 가 필요하다.
   (2026-11-26 정정, B5-024: Firestore 문서의 접근 호출 상한은 **쿼리 요청 10회**다 — 20회는 다건 읽기·트랜잭션·
   일괄 쓰기. 에뮬레이터만 쿼리도 20회까지 통과시킨다. 브라우저의 rules 판정 `in` 청크는 이제 9다 — 사용자 1 + 대상자 9.)

권장은 2번이다. 1번은 이 앱이 여러 사람이 같은 근무표를 동시에 다루는 도구라는 점과 어긋난다.

### 배포 순서

1. 코드 배포(머지).
2. `npx firebase-tools deploy --only firestore:rules --project smart-schedule-v2`
   — `holidayIndex`·`directories` 읽기 규칙. **사람이 하는 일은 이것뿐이다.**
3. 끝. 누군가 앱을 열면 파생 요약이 자동으로 만들어진다.

**신규 복합 인덱스는 없다.** 2단계가 쓰는 `(workerId,date)`·`(clientId,date)`,
4단계가 쓰는 `(workerId,date)`는 모두 이미 배포돼 있다 — 배포 순서 사고 위험이 없다.
rules를 나중에 배포해도 클라이언트는 폴백으로 정상 동작한다(읽기만 늘고, 재생성 요청은
나가지 않는다 — `permission-denied`는 재생성으로 고쳐지지 않기 때문이다).

#### 자가 치유의 비용 상한

인증된 사용자면 누구나 재생성을 요청할 수 있으므로 상한이 중요하다.

| 상황 | 비용 |
| --- | --- |
| 정상(완전한 문서) | 공휴일 2건 + 디렉터리 1건. 재생성 요청 없음 |
| 배포 직후(문서 없음) | 세션당 원본 폴백(≈180건) + 재생성 요청 **세션당 최대 1회**. 첫 사용자가 완성시키면 이후 전원 정상 |
| 재생성 1회 | `holidays`(≈40) + `users`(≈150) ≈ 190건 |
| 이미 완전한데 요청이 옴 | **문서 2건 읽고 즉시 반환** |
| rules 미배포 | 폴백만. 재생성 요청은 나가지 않는다 |

요약이 완전한데도 원본과 어긋났다면(누군가 Firestore를 직접 편집한 경우) 관리자가
`POST /api/directories/rebuild?force=1`로 강제 재생성할 수 있다.

### 배포 후 확인

0. Firestore에서 `directories/workers`와 `holidayIndex/{올해}`에 `complete: true`가
   찍혔는지(자가 치유 완료). 안 찍혔으면 rules 배포와 앱 접속 여부를 확인한다.
1. 관리자로 달력 진입(대상자 미선택) → DevTools에서 `schedules`·`todos` 읽기 **0**.
2. 근무 1건 저장 → 클라이언트 검증 조회가 수십 건 이내.
3. 코치 레이어 off → 주거코치 읽기 0. 켜면 그때 읽는지.
4. 지원인력 달력 2회차 진입 → `/api/schedules/mine`이 캐시 히트.
   **관리자가 다른 지원인력 근무를 저장한 직후에도** 히트를 유지하는지(4단계의 핵심).
5. `npm run measure:read-budget -- --admins=5 --staff=20 --workers=150 --sessions=2`
6. Firebase Console → Usage로 대표적 하루 실측(경보 35,000 / 위험 45,000).

---

## 5차 최적화 (claude/firebase-read-optimization-7elqpz — 같은 브랜치 이어서)

4차가 "남은 항목"으로 넘긴 **사회복지사·관리자의 대상자 여러 명 한 달 조회**를 2안(캐시 +
라이브 dirty 신호)으로 접는다. 함께 주거코치의 열람 범위를 **검색으로 연 대상자만**으로
좁힌다 — 둘 다 같은 서버 엔드포인트를 쓰고 rules 배포도 한 번으로 끝나기 때문이다.

### 왜 스코프로는 더 줄일 수 없었나

4차 표가 말한 대로 남은 비용은 `여는 대상자 수 × 대상자당 월 근무`에 **정확히 비례**했다.
화면에 실제로 그리는 데이터라 조건을 더 걸 수 없고, 낱개 실시간 리스너를 쓰는 한
문서 1건 = 1 읽기를 피할 방법이 없다. 그래서 **읽는 단위를 바꿨다**:
무거운 payload는 서버 집계 캐시로 받고, 실시간으로는 "이 대상자가 바뀌었다"는 신호만 듣는다.

```
대상자 선택
  ├─ 실시간(admin·staff): scheduleVersions where clientId in [선택]   대상자당 1건
  └─ 요청: GET /api/schedules/by-clients                              히트 시 대상자당 4건
             └─ reportCaches/clientMonth-{clientId}-{YYYY-MM}
                게이트: reportSources/schedulesClient-{clientId}-{YYYY-MM}
```

**신호와 게이트를 나눈 이유.** 신호(`scheduleVersions/{clientId}`)는 대상자 단위라 rules가
단순하고 `in` 쿼리 하나로 15명을 덮는다. 게이트(`reportSources`, 서버 전용)는 월 단위라
다른 달 저장이 이 달 캐시를 깨지 않는다. 4차 `workerMonth`에서 검증한 패턴 그대로다 —
**무효화 입도를 소비 입도에 맞춘다**는 같은 규칙의 다른 축이다.

외부 검토 문서(2026-08-26)가 제안한 packed projection은 채택하지 않았다. 15명 기준 읽기가
오히려 많고(≈120 vs ≈45), outbox를 재생할 production 스케줄러가 이 저장소에 없다
(vercel.json 없음 · Firebase 스케줄 함수는 Blaze 필요). 위 방식은 **읽을 때 파생**하므로
drift가 구조적으로 불가능하다.

### 적용 내용

| # | 무엇을 | 어떻게 |
| --- | --- | --- |
| 1 | 대상자별 월 근무 캐시 | `getOrComputeClientMonthSchedules` — 전월·당월·익월 3축 게이트, 월 ±1일 범위, `singleFlight`(같은 소스 버전을 읽은 요청끼리만 — 저장 전에 시작한 계산에 얹히면 저장 전 근무를 받는다) |
| 2 | 라이브 dirty 신호 | `scheduleVersions/{clientId}` — 저장·삭제 **트랜잭션 안에서** 증가(따로 두면 저장은 됐는데 화면이 안 바뀐다) |
| 3 | 조회 경로 | `GET /api/schedules/by-clients` — 최대 30명, 역할별 재인가(admin 전체 / staff 담당 ∪ 팀 / coach 활성 대상자 / worker 거부) |
| 4 | 구독 교체 | `subscribeClientMonthSchedules` — 신호 구독 + 재요청, 실패 시 폴백은 **선택 대상자로 스코프된** 기존 경로뿐(센터 전체 폴백 없음) |
| 5 | 주거코치 열람 축소 | rules의 `clients`·`schedules`·`todos`에서 `isCoach()` 제거 — `get`도 `list`도 안 된다 |
| 6 | 대상자 검색 | `GET /api/clients/search` — `directories/clients` 요약 1건에서 메모리 필터, `{id,name,team}`만 최대 20건 |
| 7 | 이력 캐시 선택적 무효화 | 저장 응답의 `affectedMonths`와 캐시 키의 커버 범위를 교차 비교해 **관계된 달만** 지운다 |
| 8 | `PatternList` 무필터 구독 | `subscribeClients` → `subscribeClientsForUser` (staff에게 쿼리 전체가 거부되던 버그도 함께 해소) |

⚠️ **`directories/clients`는 관리자만 직접 읽는다.** 센터 전 대상자의 이름·팀이
들어 있어 다른 역할에게 열면 `clients`를 담당 ∪ 팀으로 좁힌 것과 주거코치의 "검색만" 경계가 한 번에
무너진다. 그래서 `directories/{id}` 규칙을 **문서 id마다 읽는 역할을 적어** 못 박았다 — 와일드카드로
두면 새 요약을 추가할 때마다 조용히 같은 범위로 새어 나간다. 관리자는 `clients` 원본을 어차피 전부
읽으므로, 관리자 홈이 원본 ≈150건 대신 이 1건을 듣는다(2026-11 A6-084 — rules 배포 전에는 원본 폴백).

### 주거코치 경계를 rules만으로 표현할 수 없는 이유

Firestore 규칙은 문서 단위로 허용/거부만 하고 **"검색으로 찾았는지"는 판단할 수 없다.**
그래서 "검색으로만 열람"은 **열거를 막고 서버 경계를 거치게** 하는 방식으로 강제한다.
단건 `get`까지 막는 이유는, 검색이 준 id로 대상자 문서를 통째로 읽으면 바우처·장기요양
금액이 그대로 노출되기 때문이다.

유지되는 coach 권한: `houseCoachShifts`(코치들의 근무표 — 대상자 정보가 아니다) ·
`directories/workers` · `holidays`·`holidayIndex` · `settings/houseCoachConfig`(근무 코드만 — 팀 목록·코치 급여 파라미터는 닫았다, 설계 D3-06) ·
`unitPrices` · `users` 디렉터리 조회. **할일은 제외**(센터 공통 포함) — 근무표 열람 전용 역할이다.

### 효과 (모델 — 실측 아님)

4차와 같은 가정(월 근무 6,000 · 활성 대상자 100 · 인력 150 · 활성 패턴 100,
관리자 5 + 주거코치 1 + 사회복지사 20 + 지원인력 150):

| 한 세션에 여는 대상자 수 | 4차 (세션 2회/일) | 5차 (세션 1회/일) | 5차 (세션 2회/일) |
| ---: | ---: | ---: | ---: |
| 3명 | 32,000 (64%) | 15,900 (32%) | 22,800 (46%) |
| 5명 | 38,900 (78%) | 16,300 (33%) | 23,600 (47%) |
| 8명 | 49,200 (98%) | 16,900 (34%) | 24,700 (49%) |
| 15명(담당 전체) | 73,200 (146%) | 18,200 (36%) | **27,500 (55%)** |

세션당으로는 사회복지사 1,006 → 196, 관리자 1,361 → 536, 주거코치 1,361 → 82(15명 기준).

**표의 모양이 바뀐 것이 핵심이다.** 4차까지는 대상자 수에 비례해 가팔랐고 15명에서 한도를
넘겼다. 지금은 3명(22,800)과 15명(27,500)의 차이가 21%뿐이다 — 대상자를 몇 명 열든 근무
읽기가 `대상자당 5건`(캐시 4 + 신호 1)으로 고정됐기 때문이다. **담당 15명을 전부 펼쳐도
한도의 절반을 쓴다.**

### 이제 가장 큰 항목은 저장 경로다

일일 총합 22,800건 중 **9,000건(≈40%)이 저장·드래그·일괄 작업의 검증 조회**다
(근무 1건당 약 30건 × 하루 300건, 보수적 상한). 세션 읽기를 더 깎아도 총합은 이 아래로
내려가지 않는다. 다음에 손댈 곳이 있다면 여기다 — 다만 **지금 한도의 절반이라 시급하지 않고**,
검증 조회는 겹침·한도 판정의 정확성과 직결돼 함부로 줄이면 사고가 난다(과거 버그 4건이 전부
이 경로였다). 손댄다면 스코프가 아니라 **판정 자체를 서버 캐시로 접는** 방향이어야 한다.

쓰기는 근무 1건당 +2(대상자 축 게이트 · 신호)다. 현재 600~1,500 / 한도 20,000이라 여유가 있다.

### 배포 순서

1. 코드 배포(머지).
2. `npx firebase-tools deploy --only firestore:rules --project smart-schedule-v2`
   — `scheduleVersions` 읽기 + `directories/{id}` 축소 + coach 권한 축소. **사람이 할 일은 이것뿐이다.**
3. 끝. 신규 복합 인덱스 없음(`scheduleVersions.clientId`는 단일 필드 = 자동 색인).

rules를 늦게 배포해도 화면은 동작한다 — 신호 구독이 거부되면 선택 대상자로 스코프된
폴백으로 내려간다(읽기만 늘고 기능은 유지). 다만 **주거코치 권한 축소는 rules 배포 시점부터**
적용된다.

`directories/clients`는 첫 대상자 검색 때 자가 치유로 만들어진다(4차의 `rebuildDerivedDocs`
확장) — 백필 명령은 없다.

### 배포 후 확인

1. 사회복지사로 담당 15명 선택 → DevTools에서 `schedules` 직접 읽기 **0**,
   `scheduleVersions` 15건, `/api/schedules/by-clients` 1회.
2. 관리자가 그중 한 대상자를 저장 → 사회복지사 화면이 몇 초 안에 갱신(실시간 유지).
3. 관리자가 **다른** 대상자를 저장 → 그 대상자만 재요청, 나머지는 캐시 히트.
4. 주거코치 로그인 → 대상자 목록이 비어 있고 검색으로만 추가된다.
   검색 결과에 금액 필드가 없고, 달력에 할일이 뜨지 않으며, 주거코치 근무는 정상.
5. 당월 근무를 저장 → 현황 패널이 `/api/reports/monthly-usage`를 **다시 부르지 않는다**
   (과거 달 저장에서는 부른다).
6. `npm run measure:read-budget -- --admins=5 --staff=20 --workers=150 --sessions=2`

---

## 6차 (계획) — 2026-10-15 한도 재초과

5차 모델(세션 2회 기준 ≈27,500)에도 불구하고 한도를 넘었다. 모델 밖 경로의 전수 조사와
단계별 대책은 `docs/firestore-read-reduction-plan-2026-10-15.md`에 있다.

---

## 7차 — 측정 모델·쓰기 예산·번들 예산 (2026-11-10, 수정 로드맵 2-9)

> 종합분석 B4-002 · B4-003 · A7-014 · B4 §8 2-f. 모델을 코드와 맞춘 날은 출력 첫 줄과
> `scripts/lib/readBudgetModel.ts`의 `MODEL_UPDATED_AT`에 있다. 세션 구성·저장 경로를 바꾸면 함께 고친다.

### 바뀐 것

- `measure:read-budget`(이제 `tsx scripts/measure-read-budget.ts`)이 **읽기·쓰기·삭제**를 함께 센다. Spark는 삭제를
  쓰기와 따로 센다(20,000/일) — 날짜 락 delete가 여기에 든다. 종료 코드는 **평균일**(경보 70% · 실패 100%)과 동작 1회 S2·S3
  (저장 1건의 돌봄코치 연간·인력 1명 월 근무가 하루 읽기의 10% 초과 — 조회 창이 넓어진 회귀)만 본다. 월초 피크일과
  S1(현황 이월 재계산 1요청 — A3-004가 받아들인 요청당 2달 상한이라 목표 규모에서 늘 10%를 넘는다)은 NOTE로 안내만 한다.
- 세션 항목을 2순위 단계 1~6에 맞췄다 — 관리자 홈 대상자 요약 1건(A6-084), 가입 대기 앞 4명(A6-022), 관리 개요 집계(A6-052),
  사회복지사의 users 구독 없음(A6-008), 지원인력은 `/api/clients/mine` 요약(B5-011), 현황 이월 히트 = 2 × 월 + 3.
  빠져 있던 항목도 넣었다(B4-003 ②) — 현황 패널의 그 해 단가표(관리자·사회복지사 — 사회복지사는 데스크톱에서 기본 열림),
  관리 개요의 올해 공휴일·단가표·이달 시급, 지원인력 `/api/schedules/mine`의 담당 대상자 조회. 공휴일 수는 count()로 잰다.
  운영 데이터 없이 고른 값은 출력에 "(추정)"이 붙고 전부 인자로 바꿀 수 있다(출력의 "가정" 절).
- 저장 1건 = 브라우저 검증 + 서버 트랜잭션 + 저장자 달력 재요청(대상자-월 미스) + 같은 대상자를 보던 사람의 재요청(히트) +
  그 근무자가 다음에 연 `/api/schedules/mine`의 미스(저장이 `schedulesWorker` 게이트를 올린다 — 히트보다 월 ±1일 근무 ≈44건 더,
  캐시 쓰기 1). 근무자 미스는 근무자가 그날 달력을 연다고 본 상한이다. 일괄은 근무가 들어간 지원인력마다 같은 미스를 센다.
  서버 몫은 `measure:schedule-api` 모델(`singleSaveReads`)로 계산하고 실측 p95를 `--save-server-reads`로 넣을 수 있다.
  예전 "근무 1건당 30 × 월 근무/20"을 대체한다.
- 일괄 작업(지난달 복사·패턴 적용·이달 채우기)은 화면 안내용 `src/domain/schedule/bulkOperationCost.ts`와 같은 식이다.
  패널 검증 조회의 추정은 서비스가 실제로 내는 조회 대비 ±20% 안임을 단위 테스트가 고정한다(`bulkOperationCost.reads.test.ts`).
  화면에 "예상 읽기 N · 쓰기 M건"을 띄우는 것은 아직 하지 않았다(후속).
- **측정 자체의 읽기 가드**(A7-014): 1단계 count() ≈15건 + 디렉터리 2건으로 규모를 안 뒤 2단계 예상을 먼저 출력하고, 문서를 받는
  `--detail`(담당 분포)이 있거나 합이 2,500(한도의 5%)을 넘으면 `--yes` 없이는 멈춘다(`scripts/measurement-guard.js`).
  예전 1회 ≈7,000~9,000건 → 목표 규모 ≈400건. `measure:schedule-api`도 같은 상한을 쓴다 — 평소 ≈1,400이라 release:verify는 그대로 돈다.
- **번들 예산**: CI static job이 빌드 직후 `npm run check:bundle-budget`을 돌린다. 라우트별 First Load JS(Next 빌드 표와 같은 값)를
  `scripts/bundle-budget.json`(2026-11-10 빌드 + 10%)과 대조한다. 일부러 키웠으면 `node scripts/check-bundle-budget.js --suggest`로 다시 잡는다.
  2026-11-24부터 레이아웃 포함 수치(`withLayouts`)도 함께 본다(12차 ⚠️ — 사용자 결정).

### 모델 결과 (목표 규모 — 실측 아님)

admin 5 · staff 20 · worker 150 · coach 3, 활성 대상자 150 · 그 달 ±1일 근무 6,200 · 세션 2회/일 · 단건 저장 60건/일:

| | 읽기 | 쓰기 | 삭제 |
| --- | ---: | ---: | ---: |
| 평균일(게이트) | ≈40,300 (81%) | ≈1,100 (5%) | ≈70 |
| 월초 피크일(전 대상자를 30명 묶음 5개로 + 가입 일일 상한) | ≈79,900 (160%) | ≈17,200 (86%) | ≈270 |

- 세션 1회: admin ≈770 · staff ≈290 · worker ≈27 · coach ≈280. 단건 저장: staff 읽기 ≈190 · admin ≈130, 쓰기 9, 삭제 1.
- 평균일이 경보선(35,000)을 넘는다 — 목표 규모 인자로 돌리면 `measure:read-budget`은 WARN(종료 코드 1)이다. B4-003의 중간 추정
  (≈42,000, ±40%)과 같은 쪽이고, 예전 "지금 한도의 절반"은 보수 추정·평균일 기준이었다. 큰 몫은 사회복지사 세션(≈11,400),
  단건 저장(≈10,200 — 근무자 미스 상한 포함), 지원인력 세션(≈8,100), 관리자 세션(≈7,700)이다. 실측(아래 운영자 확인) 전까지는 추정이다.
- 피크일은 읽기 한도를 넘는다. 평균일 여유가 ≈9,700이라 30명 묶음 하나(지난달 복사 ≈8,300 · 패턴 적용 ≈7,100)가 하루에 겨우
  들어간다 — 월초 한 달치 일괄 입력은 여러 날에 나눈다(이틀에 나눠도 하루 ≈60,000).

### 새로 드러난 것 — 일괄 청크의 쓰기 상한

날짜순 계획(지난달 복사·패턴 적용)은 150건 청크 하나에 여러 대상자가 섞인다. 청크의 트랜잭션 쓰기는 근무 300(문서 + 감사)에
게이트·신호가 대상자·근무자마다 붙어, 한 청크에 대상자·근무자가 각 ≈60명을 넘으면(300 + 근무자 + 대상자 × 2 > 480) `MAX_SCHEDULE_TRANSACTION_WRITES`(480)를 넘어
409 `schedule-batch-writes-exceeded`가 된다(코드 산술 추정 — 에뮬레이터로 확인하지 않았다). 전 대상자(≈130명)를 한 번에 복사하면
첫 청크부터 거부될 수 있다. 피크일 모델의 묶음을 30명으로 둔 이유이고, `estimateBulkSaveCost().overWriteCapChunks`가 이를 센다.
→ 8차(3-4 3-a)에서 대개 해소 — 150건 넘는 새 근무를 대상자 묶음별로 보내 청크마다 대상자가 몇 명뿐이다(가짜 DB로 확인: 150명 한 번에 409 → 35청크 끝까지).
  다만 대상자가 서로 얽혀 묶음을 나눌 수 없는 센터(같은 인력이 두 대상자를 날마다 엇갈린 순서로 맡는 식)와 묶음순이 더 읽어 날짜순으로 보내는
  묶음은 여전히 날짜순 청크라 ≈50명부터 걸린다 — 30명 묶음은 그대로 지키고, 일괄 패널이 걸릴 청크를 미리 알린다(8차 리뷰 반영).

### 운영자 1회 확인(추정 대조)

1. 태평양 자정 직후 `npm run measure:schedule-api -- --year=2026 --month=11` → JSON_SUMMARY의 `estimates.general.p95`.
2. `npm run measure:read-budget -- --save-server-reads=<그 p95>`(담당 분포까지 재려면 `--detail --yes`).
3. 다음 날 관리 › 시스템 › 데이터의 "오늘 Firestore 읽기" 카드(Cloud Monitoring)와 평균일 모델을 비교한다. 차이가 크면 가정 인자
   (`--saves-per-day`·`--bulk-per-day`·`--sessions` 등)를 운영 값으로 고치고 이 표를 다시 쓴다.

### 모델 밖

리스너 증폭(변경 이력 패널·관리자 홈 오늘 근무), 30분 넘은 재접속의 리스너 재과금, 트랜잭션 경합 재시도, 공휴일 수정 뒤 현황 이월
재계산(요청당 2달 — 출력의 S1), 가입 상한 뒤 거부 요청의 읽기 1건씩. 경로별 계측기(B4 §8 2-a)가 들어오면 실측으로 바꾼다.

---

## 8차 — 일괄 저장 청크를 대상자 묶음별로 (2026-11-18, 수정 로드맵 3-4 3-a · B4-001)

> 계획 5.4(일괄 저장의 청크 재읽기)의 첫 단계. 판정은 그대로 저장 트랜잭션이 하고, **보내는 순서만** 바꿨다.

### 무엇이 많이 읽었나 — 가짜 DB 계측

실제 라우트(POST /api/schedules)를 가짜 DB에 대고 운영 모양 센터(대상자 150명, 대상자 1명 월 ≈34건)에 한 달치를 150건씩 잇따라 보내 셌다
(`src/server/schedules/bulkSaveReads.test.ts` — Firestore 과금 규칙: getAll 문서마다, 쿼리는 max(1, 문서), 트랜잭션 밖 3).
계획(지난달 복사·패턴·CSV)은 날짜순이라 150건 청크 하나가 4~5일 × 대상자 30명이었다. 트랜잭션은 청크마다 두 축의 [첫 날 − 2일, 끝 날 + 2일]을
처음부터 다시 읽고(앞 청크가 막 저장한 근무를 거듭), 청크마다 대상자·근무자 문서와 게이트·신호를 대상자 수만큼 쓰고, 신호를 받은 저장자 달력은
청크마다 그 대상자 전원을 다시 받았다(by-clients 미스 — 게이트·캐시 4 + 그 대상자 월 근무).

### 바꾼 것

`saveSchedulesBatch`가 150건 넘는 새 근무 묶음을 `orderForChunkedSave`(`src/domain/schedule/bulkSaveOrder.ts`)로 **대상자 묶음별**로 모아 보낼 수 있다 —
서버 읽기가 늘지 않을 때만(아래 리뷰 반영). 청크가 대상자 몇 명의 한 달이 된다. 서로의 판정에 영향을 줄 수 있는 두 근무(같은 대상자 · 같은 실제 인력의 같은 날·자정 넘김 이웃 날)의 앞뒤는
원래 그대로라 항목마다 같은 판정이다 — 무작위 판정 대조(`bulkSaveOrder.test.ts`)와 실제 라우트 대조(`bulkSaveOrder.route.test.ts` — 다 통과하면
근무 문서 전체가 같다). 서로 앞뒤가 엇갈리는 대상자(같은 인력이 두 대상자를 날마다 바뀌는 순서로 맡는 식)는 한 묶음이 되어 날짜순으로 나간다.

### 효과 (가짜 DB 계측 — 대상자 30명 × 1달, 다른 대상자 3월은 이미 채움)

| 센터 모양 | 서버 읽기 | 저장자 달력 재요청(청크마다) | 신호 | 쓰기 | 삭제(날짜 락) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 전담 인력(sparse) | 1,906 → **1,060** | 5,037 → **1,312** | 210 → 36 | 2,708 → 2,175 | 53 → 204 |
| 같은 날 두 대상자 공유(shared) | 4,947 → **2,039** | 13,135 → **2,437** | 360 → 49 | 5,121 → 3,751 | 57 → 339 |
| 한 방향 사슬(chained) | 5,812 → **2,758** | 15,241 → **2,724** | 390 → 50 | 5,628 → 4,136 | 58 → 368 |
| 서로 얽힘(tangled — 최악) | 4,829 → 4,829 | 13,155 → 13,155 | 360 → 360 | 같음 | 같음 |
| 인력이 날마다 바뀜(rotate) | 1,552 → 1,552(날짜순 그대로 — 묶음순이면 4,774) | 같음 | 같음 | 같음 | 같음 |

(표의 "→" 뒤는 리뷰 반영 뒤 `planChunkedSave`가 고른 순서의 값이다. 처음 커밋의 묶음순은 sparse 1,130 · chained 3,165였다 — 인력이 겹치는
대상자를 먼저 고르게 하며 줄었다.)

- **150명 × 1달을 한 번에**: 예전에는 첫 청크(대상자 150명)가 쓰기 상한(480)에 걸려 409 `schedule-batch-writes-exceeded` — 아무것도 저장되지 않았다.
  이제 35청크 끝까지 저장된다(서버 읽기 4,706 · 쓰기 10,921 · 삭제 1,007, 청크마다 대상자 ≤ 7명). ⚠️ 대상자가 서로 얽힌 센터(tangled)는 묶음을
  나눌 수 없어 날짜순 그대로라 150명 한 번은 여전히 첫 청크에서 409다 — "30명 묶음으로 나눠 넣는다"는 그대로 지킨다(하루 읽기 예산 때문에 여러 날에
  나누는 것도 그대로). 일괄 패널은 실제로 나갈 청크를 셈해(`planChunkedSave` — `overWriteCapChunks`) 걸릴 청크가 있으면 "N번째 묶음에 대상자·지원인력이
  많아 … 대상자를 30명 이하로 나눠 적용하세요"라고 미리 알린다.
- 날짜 락 삭제는 는다 — 청크가 그 대상자들의 한 달 날짜 락을 모두 잡는다(30명 기준 53 → 204, 삭제 한도 20,000/일 대비 작다). 그동안 같은 달의
  다른 저장은 잠깐 기다리거나 재시도된다(경합이 다하면 409 `schedule-busy`).
- 실패하면 저장된 앞부분이 "날짜 앞부분"이 아니라 먼저 보낸 대상자의 근무다 — 안내 문구를 "먼저 보낸 N건"으로 바꿨고, CSV는 서비스가 알려 준
  저장된 근무로 행을 뺀다.
- **지난달 복사 원본은 대상자-월 서버 캐시로**(`fetchClientMonthSchedulesOnce` → `/api/schedules/by-clients`). 원본 쿼리는 고른 대상자 × 한 달을
  그대로 읽었다(전담 센터 30명 904 · 150명 4,536). 캐시가 맞으면 대상자당 4건 + 30명 요청마다 2건(관리자) — 122 · 610. 지난달은 대개 누가 이미
  달력에서 본 달이라 맞는다. 안 맞으면 그 대상자의 월 근무를 읽고 캐시를 1건 쓴다(원본 쿼리보다 대상자당 4건 많다). 사회복지사는 서버가 담당 ∪ 팀으로
  거른다(대상자 문서 인가 1건씩 — rules·검증 스코프와 같은 술어). 대상 월 검증 조회(겹침·한도 사전 검사)는 그대로다 — 새 달이면 대개 작다.

### 모델(`measure:read-budget`, 목표 규모 — 실측 아님)

`estimateBulkSaveCost`를 대상자 묶음 청크로 다시 썼다(가짜 DB 계측과 대조 — 쓰기 ±5% · 삭제 ±15% · 읽기는 공유 인력 몫을 넣지 않아 20~30% 적다).
`MODEL_UPDATED_AT` 2026-11-18.

| | 읽기 | 쓰기 | 삭제 |
| --- | ---: | ---: | ---: |
| 평균일(게이트) | ≈40,300 → ≈40,100 (80%) | ≈1,100 → ≈1,050 | ≈70 → ≈100 |
| 월초 피크일(30명 묶음 5개 + 가입 상한) | ≈79,900 → ≈72,100 | ≈17,200 → ≈14,100 | ≈270 → ≈1,340 |
| 지난달 복사 30명 1회(관리자) | ≈8,300 → ≈6,400(원본 1,240 → 122 · 청크 1,671 → 836) | ≈3,100 → ≈2,500 | ≈40 → ≈250 |

모델은 저장자 달력 재요청을 끝에 한 번으로만 세어 왔다 — 예전 날짜순 청크마다 다시 받던 몫(위 표의 5,037 등)은 모델 밖이었다.

### 리뷰 반영 — 묶음순이 늘 싸지는 않다 (2026-11-18)

묶음순 청크는 대상자 몇 명의 **한 달**이라 근무자 축도 그 청크 인력의 한 달([첫 날 − 2일, 끝 날 + 2일])을 읽는다. 날짜순 청크는 인력마다 ≈9일 창이다.
여러 대상자를 다른 날 맡는 인력이 여러 청크에 걸치면 묶음순은 그 인력의 다른 대상자 근무(앞 청크가 저장한 것 · 일괄 밖 대상자의 기존 근무)를 청크마다
다시 읽는다. 처음 커밋은 계측 모양에 그런 인력이 없어 "어느 쪽도 늘지 않는다"고 적었지만, 리뷰 계측(30명 × 3월, 월~토 1건)에서 날짜순 1,029 →
묶음순 1,559(인력 1명이 3명) · 2,445(5~6명) · 2,947(날마다 바뀜)로 늘었다.

- **고르기**: `planChunkedSave`가 받은 순서와 묶음순의 청크별 서버 읽기·쓰기를 저장 트랜잭션과 같은 식으로 셈한다(`src/domain/schedule/chunkedSaveCost.ts`의
  `simulateChunkedSave` — 고정 4 · 대상자·인력 문서 · 락 · 두 축 `in` 쿼리마다 max(1, 문서) · 코치 근무 쿼리 · 돌봄코치 연간). 기존 근무를 다 넘기면
  가짜 DB로 잰 실제 라우트 읽기와 **같다**(계측 테스트가 모든 모양·두 순서에서 대조). 묶음순의 읽기가 받은 순서보다 많지 않을 때만 묶음순이고,
  받은 순서만 쓰기 상한(480)에 걸리면 묶음순이다. 패널(지난달 복사·패턴 적용·CSV)은 검증 조회로 든 기존 근무(지난달 원본 + 대상 월 ±1일)를 넘긴다 —
  창 끝(±2일째)·담당 밖 근무는 빠지지만 계측 모양에서는 그것으로 고른 순서가 늘 둘 중 적은 쪽이었다. 넘기지 않는 호출(시나리오 반영·이달 삭제 되돌리기)은
  일괄 안의 근무끼리만 센다.
- **묶을 때 인력을 모은다**: 내보낼 수 있는 묶음 중 지금 채우는 150건 청크의 인력과 많이 겹치는 대상자를 먼저 고른다(같으면 원래 먼저 나온 묶음). 묶음 사이
  어떤 위상 순서든 판정에 영향을 주는 두 근무의 앞뒤를 지키므로 판정은 그대로다(무작위 대조·실제 라우트 대조에 인력을 나눠 맡는 모양을 더했다).
- 계측(가짜 DB, 30명 × 1달, 다른 대상자 채움 — 인력이 맡는 대상자가 대상자 순서로 10명씩 떨어진 모양): 날짜순 → 고른 순서
  spread1 1,333 → 494 · spread2 1,898 → 795 · spread3 2,412 → 1,197 · spread6 3,850 → 2,440 · rotate 1,552 → 1,552(묶음순이면 4,774 — 날짜순을 고른다).
- `estimateBulkSaveCost`(화면 안내·`measure:read-budget`)에 날짜순 청크(`order: "date"`)를 되살렸다. 모델(`scripts/lib/readBudgetModel.ts`)은 두 순서를
  `planChunkedSave`와 같은 규칙으로 고르고(목표 규모 모델은 인력 1명이 대상자 ≈1명이라 묶음순 — 위 모델 표 그대로), 서로 얽힌 센터라 날짜순으로 나갈 때
  쓰기 상한을 넘을 청크(`overWriteCapChunksIfEntangled`)를 따로 알린다(30명 묶음이면 0, 150명 한 번이면 모든 꽉 찬 청크).

---

## 9차 — 사회복지사 저장 사전 검증을 서버 사전 판정으로 (2026-11-19, 수정 로드맵 3-4 3-b · B4 P03 · 계획 5.3)

> 판정 출처만 바꿨다. **최종 판정은 그대로 저장 트랜잭션**이고, 저장 경로의 읽기 축은 줄이지 않았다(CLAUDE.md 남은 과제 4).

### 무엇이 많이 읽었나

사회복지사의 근무 창·끌기는 저장 전에 서버와 같은 판정을 화면에서 돌린다. rules는 거부기라 staff에게 근무자 축(`workerId in`)을 걸 수 없어서,
같은 인력의 다른 근무를 보려면 볼 수 있는 대상자(담당 ∪ 팀) **전원**의 D−1~D+1을 `clientId in`(10명씩)으로 읽었다
(`fetchSchedulesForMutationScope`). 담당 수에 비례한다.

### 바꾼 것

- `POST /api/schedules/check`(`src/server/routes/schedules/check.ts`)가 저장과 같은 인증·본문 검사·읽기(`readScheduleSaveContext(…, "check")` — 락만 뺀다)·
  판정(`checkScheduleWriteBatch`)을 **읽기 전용 트랜잭션**으로 돌려 화면 문구에 쓰는 값만(`scheduleCheckOutcome`) 돌려준다. Admin SDK라 관여하는
  근무자·대상자 축만 읽는다. 쓰기는 자기 레이트리밋 버킷(`schedule-check-{uid}`, 60초 30회) 1건뿐이다 — 근무·감사·락·게이트·신호 0.
- 사회복지사의 실제 근무표(`ScheduleEditorApi.serverCheck`)만 쓴다. 화면은 2인 동시 지원 표시를 붙이거나 뗄 때만 저장할 대상자의 그날을 읽는다
  (`fetchSaveClientSchedules`, 대상자 축 1건). 끌기·돌봄코치 복사도 화면이 읽지 않는다(연간 누계는 서버가 읽는다).
- 관리자는 그대로 두 축 D±1 조회 + 화면 판정이다 — 평균 5.5~7.3읽기로 사전 판정(17~21)보다 싸다. 시나리오는 스냅샷으로 판정하므로 보내지 않는다.
- 사전 판정 요청이 실패하면(네트워크·5xx·429·모르는 응답) 막지 않고 판정 없이 저장으로 넘어간다. 저장이 같은 코드로 막는다.

### 효과 (가짜 DB 계측 — `src/server/schedules/scheduleCheckReads.test.ts`)

운영 모양 센터(150명, 3월은 다 채움)에서 사회복지사가 담당 K명을 보는 채로 근무 1건(06:00~08:00 활동지원)을 넣는다. 표본은 담당 대상자마다 평일·토·일.
과금 규칙: 쿼리는 max(1, 돌려준 문서), getAll은 문서마다, 트랜잭션 밖 3(users · 점검 플래그 · 레이트리밋).

| 센터 모양 · 담당 | 예전 화면 검증 조회 평균 (p95) | 사전 판정 평균 (p95) | 2인 표시를 붙이거나 뗄 때 |
| --- | ---: | ---: | ---: |
| 전담 인력(sparse) 15명 | 43 (63) | **17.2** (22) | 20.1 (28) |
| 전담 인력 25명 | 73.3 (108) | **17.4** (22) | 20.3 (28) |
| 전담 인력 40명 | 116.7 (170) | **17.4** (22) | 20.3 (28) |
| 같은 날 나눠 맡는 인력(shared) 15명 | 69 (89) | **21.3** (27) | 25.9 (34) |
| 같은 날 나눠 맡는 인력 40명 | 184.7 (238) | **21.3** (27) | 25.9 (34) |

- 사전 판정 = 저장 트랜잭션 읽기 − 날짜 락(무작위 저장 400건의 읽기 기록이 그렇다 — `server/routes/schedules/check.test.ts`). 담당 수와 무관하다.
- 관리자 검증 조회(그대로): 평균 5.5~7.3(p95 10~12). 서버 저장 트랜잭션: 평균 18.2~22.3(p95 23~28).

### 모델(`measure:read-budget`, 목표 규모 — 실측 아님, `MODEL_UPDATED_AT` 2026-11-19)

| | 읽기 | 쓰기 | 삭제 |
| --- | ---: | ---: | ---: |
| 사회복지사 단건 저장 1회 | ≈186 → ≈147 (저장 전 판정 62 → 23) | 9 → 10(사전 판정 버킷) | 1 |
| 관리자 단건 저장 1회 | ≈131 그대로 | 9 | 1 |
| 단건 저장 60건/일(사회복지사 70%) | ≈10,170 → ≈8,530 | ≈540 → ≈580 | 60 |
| 평균일(게이트) | ≈40,100 (80%) → ≈38,400 (77%) | ≈1,050 → ≈1,090 | ≈100 |
| 월초 피크일(30명 묶음 5개 + 가입 상한) | ≈72,100 → ≈70,500 (141%) | ≈14,100 → ≈14,200 | ≈1,340 |

- 모델의 사회복지사 저장 전 판정은 서버 사전 판정 하나(`saveServerReads − 날짜 락`)이고 가시 대상자 수(`staffVisibleClients`)와 무관해졌다 —
  예전 식은 15명 62 · 40명 ≈165였다. 2인 표시 저장(대상자 축 +≈3)은 드물어 넣지 않았다.
- 평균일은 여전히 경보선(70%) 위다(추정). 남은 큰 몫은 사회복지사 세션(≈11,400)·단건 저장(≈8,500 — 저장자 달력 재요청 ≈50과 근무자
  `/mine` 미스 ≈44가 저장 1건의 2/3, 계획 5.5)·지원인력 세션(≈8,100)·관리자 세션(≈7,700)이다.

## 10차 — 저장 뒤 대상자-월 재계산 없애기: write-through (2026-11-19, 수정 로드맵 3-4 3-b ② · B4 P03 · 계획 5.5)

> 저장 트랜잭션은 여전히 **권위 있는 판정**이고 검증 조회의 축은 그대로다(CLAUDE.md 남은 과제 4). 바뀐 것은 저장이 끝난 뒤 캐시를 버리느냐
> 고쳐 쓰느냐뿐이다.

### 무엇이 많이 읽었나

저장하면 그 대상자-월 게이트(`reportSources/schedulesClient-*`)가 올라 대상자-월 캐시(`reportCaches/clientMonth-*`)가 낡고, 신호를 받은 저장자 달력이
곧장 그 대상자-월을 다시 받아 서버가 그 대상자의 한 달(±1일)을 원본에서 다시 읽었다 — **저장할 때마다**. 같은 대상자를 보던 사람도 다시 받는다.

### 바꾼 것

- 저장·삭제 트랜잭션(`src/server/routes/schedules.ts`)이 판정·재배분·무효화 계획 뒤 **마지막 읽기**로 후보 대상자-월 캐시를 읽는다
  (`src/server/schedules/clientMonthWriteThrough.ts`). 후보 = 저장·삭제하는 근무와 수정 전 문서의 (대상자, 시작일의 달), 8개 이하일 때만 — 넘으면
  (대상자가 많은 날짜순 일괄 청크) 아무것도 읽지 않는다. 캐시 문서(없어도 1건) → 있으면 그 게이트(전월·당월·익월).
- 찍힌 값 = 지금 게이트인 **맞는 캐시만** 커밋 뒤 모습(저장 문서 그대로 · 가산이 바뀐 형제 · 지운 근무는 빠짐 — `committedScheduleStates`)으로 고쳐
  커밋 뒤 게이트 값(읽은 값 + 이 커밋이 올리면 1)으로 찍는다. 문서 모양은 빌더와 같다(`clientMonthCachePayload`). 같은 커밋이다.
- 없는 캐시·낡은 캐시(마이그레이션처럼 게이트만 올린 쓰기가 있었다)·256 KiB 넘는 목록·쓰기 몫 부족은 **지금처럼 무효화만**. 고친 캐시 1건 = 쓰기 1건이고
  커밋 전 쓰기 수(POST·DELETE 식 따로)에 더하되 남은 몫만큼만 고쳐 write-through 때문에 409가 새로 나지 않는다. 마이그레이션·스크립트는 무효화만 한다.
- 근무자-월 캐시(`workerMonth-*`)는 하지 않았다 — 저장 직후 다시 받는 화면이 없고(지원인력이 다음에 열 때만), 같은 인력의 저장이 몰리면(한 대상자의
  한 달을 채울 때 ≈10건) 저장마다 +4읽기가 다음 진입 미스 1번(≈44)보다 커진다. 운영 열람 빈도를 모르니 이득이 확실하지 않다.

### 효과 (가짜 DB 계측 — `src/server/schedules/saveRefetchReads.test.ts`)

운영 모양 센터(sparse 150명, 3월은 다 채움)에서 관리자가 대상자 1명의 3월 달력을 열어 둔 채 새로 넣고 → 하루 옮기고(3/31 → 4/1은 달이 바뀐다) → 지운다.
표본 60(대상자 15 × 수·토·일·월말). 트랜잭션 = 과금 읽기 + 밖 3, 재요청 = by-clients 인가 2 + 캐시 빌더(실제 코드).

| 동작 | 예전 트랜잭션 + 재요청 = 끝에서 끝 평균 (p95) | 지금 | 쓰기 |
| --- | --- | --- | --- |
| 새로 넣기 | 17.5 + 41 = **58.5** (86) | 21.5 + 6 = **27.5** (32) | 트랜잭션 +1(고친 캐시), 재요청 캐시 다시 쓰기 1 → 0 |
| 하루 옮기기 | 22.7 + 41 = **63.7** (90) | 27 + 6 = **33** (38) | 같음 |
| 지우기 | 12 + 40 = **52** (76) | 15.2 + 14.5 = **29.7** (54) | 같음(재요청 다시 쓰기 0.3) |

- 지우기의 남은 미스는 3/31 → 4/1로 옮긴 근무를 지울 때다(15/60) — 후보가 그 근무의 달(4월)이라 4/1을 앞뒤 하루로 담는 3월 캐시는 무효화된다.
- 일괄(30명 × 1달 지난달 복사, 대상자 묶음순 — `bulkSaveReads.test.ts`): 캐시가 없으면 서버 1,060 → 1,096(대상자마다 캐시 문서 1). 달력이 그 달을 열어 둔
  채면 서버 1,204(게이트 +3씩) · 청크마다 재요청 1,312 → **151**, 고친 캐시 쓰기 +36(재요청 다시 쓰기 −36). 날짜순 청크는 후보가 8을 넘어 그대로다.
- 사전 판정(9차)은 이 읽기를 하지 않는다 — 사전 판정 = 저장 트랜잭션 읽기 − 날짜 락 − write-through 읽기(`check.test.ts`). 9차 표의 서버 저장 트랜잭션은
  캐시가 없는 세계라 +1(18.2~22.3 → 19.2~23.3).
- 동일성: 무작위 저장·삭제(수정 전 문서·형제 재배분·달 이동·자정 넘김·2인 지원·대상자 바꾸기) 150판 × 6 뒤에도 빌더 결과 = 원본 전체에서 다시 고른 것(순서까지),
  맞던 후보 캐시는 맞게·낡은 캐시는 낡게(`clientMonthWriteThrough.route.test.ts`). 에뮬레이터: 히트·미스·낡은 캐시·동시 저장·트랜잭션 중 끼어든 쓰기
  (`tests/integration/clientMonthWriteThrough.route.test.ts`).

### 모델(`measure:read-budget`, 목표 규모 — 실측 아님, `MODEL_UPDATED_AT` 2026-11-19)

| | 읽기 | 쓰기 | 삭제 |
| --- | ---: | ---: | ---: |
| 사회복지사 단건 저장 1회 | ≈147 → ≈108 (재요청 50 → 6, 트랜잭션 25 → 29) | 10 그대로(재요청 캐시 쓰기 → 트랜잭션의 고친 캐시) | 1 |
| 관리자 단건 저장 1회 | ≈131 → ≈93 | 9 그대로 | 1 |
| 단건 저장 60건/일(사회복지사 70%) | ≈8,530 → ≈6,210 | ≈580 그대로 | 60 |
| 평균일(게이트) | ≈38,400 (77%) → ≈36,100 (72%) | ≈1,090 그대로 | ≈100 |
| 월초 피크일(30명 묶음 5개 + 가입 상한) | ≈70,500 → ≈68,400 (137%) | ≈14,200 그대로 | ≈1,340 |

- 모델은 저장자가 그 대상자의 달을 열어 두고 저장한다고 본다(캐시가 맞다 — 트랜잭션은 캐시 1 + 게이트 3을 더 읽는다, `SINGLE_SAVE_FIXED_READ_ITEMS`).
  by-clients 1건의 인가 읽기를 2(users + 관리자 요약 · 사회복지사 대상자 문서)로 맞췄다 — 같은 대상자를 보던 사람의 재요청 5 → 6.
- 일괄 작업의 재요청은 보수적으로 미스 그대로 두고 청크 셈에 캐시 문서 읽기만 더했다(달력이 그 달을 열어 두면 위 계측처럼 히트가 된다).
- 평균일은 아직 경보선(70%) 위다(추정). 남은 큰 몫은 사회복지사 세션(≈11,400)·지원인력 세션(≈8,100)·관리자 세션(≈7,700)·단건 저장(≈6,200 — 그중
  근무자 `/mine` 다음 진입 미스 ≈44가 저장 1건의 40%)이다.

---

## 11차 — 저장·삭제 트랜잭션의 독립 읽기를 함께 보내기 (2026-11-19, 수정 로드맵 3-4 3-c · B4 P14 · A3-036 · 계획 5.6)

> **읽기 수는 그대로다**(평균일 모델·`MODEL_UPDATED_AT` 변경 없음). 바뀐 것은 트랜잭션이 걸리는 시간과 날짜 락을 쥐는 시간이다.
> 저장 트랜잭션은 여전히 권위 있는 판정이고 검증 조회의 축은 그대로다(CLAUDE.md 남은 과제 4).

- 트랜잭션 안의 읽기를 하나씩 기다리던 것을 의존 단계로 묶어 단계 안은 함께 보낸다(`readConcurrently` — `src/server/schedules/scheduleTransaction.ts`).
  저장: 수정 대상 → 날짜·연간 락 → 나머지 전부(대상자·인력 문서·두 축 `in` 청크·겸직 주거코치·공휴일 색인·돌봄코치 연간) → 대상자-월 캐시.
  삭제: 지울 근무 → 대상자·락 → 형제·공휴일 → 캐시. 락은 검증 조회보다 앞 단계다(함께 보내면 겹침 판정이 경합한다).
- 같은 무작위 요청(저장 400 · 공휴일 색인 없이 400 · 삭제 279)의 **읽기 집합 지문**이 바꾸기 전과 같다 — 더하거나 빼거나 범위를 바꾼 읽기가 없다
  (`src/server/routes/schedules.mutationTrace.test.ts`). 대표 동작의 과금 읽기도 같다(`src/server/schedules/transactionReadRounds.test.ts`).
- 왕복(가짜 DB, 커밋 제외): 새 근무 8 → 3 · 수정 9 → 4 · 돌봄코치 9 → 3 · 사전 판정 6 → 2 · 삭제 4~6 → 3~4 · 30명 일괄 청크 15~18 → 2.
  왕복 25ms로 둔 벽시계: 새 근무 205 → 78ms, 일괄 청크 472 → 67ms. 에뮬레이터(로컬): 새 근무 46 → 33ms, 돌봄코치 55 → 36ms.
- 모델 밖 "트랜잭션 경합 재시도"는 락을 쥔 시간(단건 6~7 → 3~4왕복, 청크 13~16 → 2)이 줄어 덜 날 것으로 보지만 재지 않았다. 락 입도(센터 전체 날짜 단위)는
  바꾸지 않았다(사용자 결정 2026-11-24 — 지금 그대로, 배포 뒤 `schedule-busy`가 잦으면 다시 본다) — 안과 위험은 `docs/firestore-read-reduction-plan-2026-10-15.md` 5.6.

---

## 12차 — 초기 로딩: Firestore 지연 로드·앱 틀 뼈대·끌기 (2026-11-19, 수정 로드맵 3-4 3-d · B4 U01 · U04 · U07 · B4-007 · B4-009)

> **읽기 수는 그대로다**(평균일 모델·`MODEL_UPDATED_AT` 변경 없음). 세션 시작의 사용자 문서는 여전히 1건이고(리스너와 로그인이 함께 읽어도 1건),
> 저장 경로·구독은 손대지 않았다. 바뀐 것은 첫 로드 JS·로그인 상태를 기다리는 화면·끄는 동안의 다시 그리기다.

- **Firestore 지연 로드(U01)**: `src/lib/firebase.ts`는 앱·Auth만 남기고 Firestore 인스턴스·영속 캐시 설정·`clearFirestoreCache`·사용자 문서 읽기를
  `src/lib/firestore.ts`로 옮겼다(서비스는 정적으로 import — 영속 캐시 정책·env는 그대로). `lib/auth-context`는 사용자 문서를 읽을 때 `import()`로 부르고,
  로그인 화면·앱 틀은 그린 뒤 미리 받는다. First Load JS(Next 빌드 표): /login 243.3 → 143.1 · /signup 248 → 147.8 · /change-password 249.7 → 149.4 ·
  /help 251.5 → 151.3kB. 루트 레이아웃 청크까지 더한 실제 첫 로드: /terms·/setup 249.2 → 149kB, /login 250.5 → 150.2kB, /help 266.3 → 166.1kB,
  /calendar 381.2 → 382.5kB(사용자 문서 읽기 함수·나눈 청크 +1kB 안팎). 번들 예산은 줄어든 4개 라우트를 그 빌드 + 10%로 낮췄다(`scripts/bundle-budget.json`).
  ⚠️ Next 빌드 표의 라우트 크기에는 루트 레이아웃에만 있는 청크가 들어가지 않는다 — 루트 틀이 정적으로 싣는 것은
  `src/architecture/initial-load.test.ts`가 막는다. → **사용자 결정 2026-11-24(추천안)**: 번들 예산에 **레이아웃 포함 수치**(`withLayouts` —
  페이지 항목 ∪ 그 위 모든 세그먼트의 레이아웃·오류 경계 ∪ 루트 `global-error`, 같은 파일은 한 번)를 더했다. 어느 항목을 더할지는 운영 빌드를
  `next start`로 띄워 각 주소의 HTML이 부르는 청크와 대조해 정했다. 예산은 2026-11-24 빌드 + 10%이고 두 수치 중 하나라도 넘으면 CI가 실패한다.
  2026-11-24 빌드: /terms 104.9 → 150.8 · /login 143.1 → 152 · /help 151.3 → 168.1 · /dashboard 297.4 → 314.7 · /calendar 367.1 → 384.3kB
  (빌드 표 → 레이아웃 포함 — 3-d 때 바깥 스크립트로 잰 값보다 오류 경계·`global-error`만큼 ≈1~2kB 크다). auth-context가 Firestore를 다시
  정적으로 싣게 바꾼 빌드에서 /terms·/setup·/·/_not-found는 레이아웃 포함 수치(≈250kB > 165~166kB)로만 잡히는 것을 확인했다(빌드 표
  수치 103~110kB는 예산 안 — 예전 예산이었다면 통과했다).
- **앱 틀 뼈대(U07)**: 로그인 상태를 확정하는 동안 왼쪽 메뉴·머리줄 자리를 먼저 그린다. 역할을 모르므로 메뉴 항목·이름·하단 탭·화면 본문은 그리지 않는다
  (본문이 구독을 걸지 않는다 — 읽기 0). 2026-11-24 사용자 결정으로 세션이 있을 것 같은 브라우저만 뼈대이고 로그아웃한 브라우저는 가운데 준비 표시다
  (`lib/session-hint` — localStorage 한 칸, 읽기·쓰기 0). roles custom claims는 하지 않기로 결정했다(사용자 결정 2026-11-24 — 설계 메모 `docs/firestore-read-reduction-plan-2026-10-15.md` §6의 3).
- **끌기(U04)**: 근무 60건 한 달에서 화면 상태 1회 변경의 다시 그리기 카드 60·칸 42 → 0, 카드 하나 고르기 카드 요소 60 → 1, 카드 1장을 세 칸 끌어 놓기의
  카드 요소 480 → 0(`src/features/calendar/components/UnifiedCalendar.drag.test.tsx`). CPU 비용이고 읽기와는 무관하다.

---

## 13차 — 읽기 모델 고치기 (2026-12-14, 설계 실행 묶음 5 U24 · 설계 D7-02 · E42)

> **앱의 읽기는 그대로다** — 모델(`scripts/lib/readBudgetModel.ts`, `MODEL_UPDATED_AT` 2026-12-14)이 세지 않던 몫을 넣고 크게 세던 항을 고쳤다.
> 근거와 몫별 추정은 `docs/설계-체계/08-성능-읽기지도.md` '평균일 다시 세기'. 실측은 같은 단위의 계측기(`readMeter` — 설계 D7-03)로 맞춘다.

- **넣은 몫**: rules `get()`(쿼리마다 사용자 문서 1 + 사회복지사·지원인력의 `clientId in` 값마다 대상자 1 — 사회복지사 세션 15 → 95),
  서버 API 요청마다 점검 표시 1(`requireActiveUser`), 지원인력 근무표의 공휴일 색인 2, 사회복지사 근무표의 신호 다시 걸기·할 일 빈 청크·월말
  다음 달, 근무표 시나리오 목록, 관리자의 큰 관리 화면(세션마다 1.5곳 — 평균 ≈226), 급여·자부담 이번 달 미스(하루 0.3번), 현황 이월 부분 미스
  (지난달을 고친 대상자 20명/일), 리스너 증폭(오늘 근무 저장 × 열린 관리자 화면).
- **고친 항**: 두 번째 세션부터 대상자-월 브라우저 캐시 히트(관리자 −62 · 사회복지사 −77), 관리자 현황 패널 기본 닫힘(이월 히트·현황 단가표 뺌),
  주거코치 레이어 기본 꺼짐(켜는 세션 50%), 월초 일괄의 대상 달 검증(새 달 — 앞 달 하루치)과 적용 뒤 재요청(묶음순이면 write-through 히트).
- 새 가정 인자: `--admin-screens`(1.5) · `--report-opens`(0.3) · `--carryover-miss-clients`(20) · `--coach-layer`(0.5) — 모두 운영 데이터 없음(추정).

| | 읽기 | 쓰기 | 삭제 |
| --- | ---: | ---: | ---: |
| 콜드 세션 1회 — 관리자 · 사회복지사 · 지원인력 · 주거코치 | 773 → 732 · 286 → 405 · 27 → 38 · 282 → 166 | 0 · 0 · 0 · 3 | 0 |
| 지난달 복사 30명 1회(관리자) | ≈6,400 → ≈2,500(패널 검증 2,768 → 204 · 재요청 1,441 → 121) | ≈2,500 그대로(재요청 캐시 쓰기 30 뺌) | ≈250 |
| 평균일(게이트) | ≈36,100 (72%) → ≈45,900 (92%) | ≈1,090 그대로 | ≈100 |
| 월초 피크일(30명 묶음 5개 + 가입 상한) | ≈68,400 (137%) → ≈58,700 (117%) | ≈14,000 | ≈1,340 |

- 평균일은 경보선(70%) 위·실패선(100%) 아래라 `measure:read-budget`은 경보를 낸다(전과 같다). 줄이기 R1~R7(설계 실행 묶음 5 후반)은 계측기 기준선 1주 뒤다.
- 월초 피크일은 여전히 한도를 넘는다 — 월초 일괄은 여러 날에 나눈다.

---

## 14차 — 근무 창 근무 불가 알림 (2026-12-16, 설계 D4-07 다음 작업)

> **읽기가 조금 는다** — 근무 창에서 인력을 고르면 그 달의 근무 불가를 `GET /api/worker-availability`로 받는다(사용자 문서·상시·그 달 = 3,
> 키가 있으면 인력 디렉터리 +1, 점검 표시 +1). 관리자·사회복지사만 부르고, 사람·달마다 **탭 메모리 10분**(`peekWorkerAvailability` —
> `src/services/worker-availability.service.ts`)이라 창을 열 때마다 읽지 않는다. 구독하지 않고 창 포커스·탭 복귀로 다시 받지 않는다.

| | 읽기 |
| --- | ---: |
| 콜드 세션 1회 — 관리자 · 사회복지사 | 각 +4(GET 3 + 점검 표시 1) |
| 평균일(게이트) | ≈45,900 → ≈46,100 (92% 그대로) |
| 월초 피크일 | ≈58,800 → ≈59,000 |

- 모델은 세션에 한 달로 본다(`MODEL_UPDATED_AT` 2026-12-16). 말일 밤 자정 넘김 근무는 다음 달까지 두 달을 받는다(드물어 세지 않는다).
