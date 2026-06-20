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
- 신규 읽기전용 엔드포인트 `GET /api/reports/payroll`·`/api/reports/self-pay`(admin 전용, `src/app/api/reports/*`)가 `src/lib/reportCache.ts`로 월 요약을 계산·캐시(`reportCaches/{payroll|selfPay}-YYYY-MM`). 패널(`PayrollPanel`·`SelfPayPanel`)은 월 전체 schedules 직접 구독을 제거하고 요약 1건만 fetch + "새로고침" 버튼(강제 재계산) 추가. 시급 적용·CSV는 그대로 클라이언트.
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
- `src/lib/reportCache.ts`(신규) — 급여/자부담 서버 집계·캐시·버전 무효화.
- `src/app/api/reports/payroll/route.ts`·`self-pay/route.ts`(신규) — admin 전용 읽기 엔드포인트.
- `src/services/report.service.ts`(신규) — 패널용 fetch 클라이언트.
- `src/components/settings/PayrollPanel.tsx`·`SelfPayPanel.tsx` — 월 전체 구독 제거 → 캐시 fetch + 새로고침.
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
