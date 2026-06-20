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

### 3.2 이번 PR에서 구현한 것

**Lever 1 — Firestore `persistentLocalCache`(멀티탭) 활성화 [전역·고효과·저위험] ✅ 구현**
- `src/lib/firebase.ts`: `getFirestore(app)` → `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`. SSR/빌드(Node)에서는 IndexedDB가 없으므로 `getFirestore` 폴백, HMR·영속 캐시 불가 환경은 try/catch 폴백.
- **효과:** 이미 받은 문서의 재마운트·월 재이동·새로고침·멀티탭·**동시 중복 리스너(`subscribeAllUsers` 등)** 가 서버 재읽기 없이 캐시 제공(서버에서 실제 가져온 문서만 과금). 모든 사용자·모든 패널·캘린더 반복 탐색의 누적 읽기를 크게 절감한다. CLAUDE.md가 명시 허용한 옵션(서비스워커와 무관).
- **남는 비용:** 각 디바이스/세션의 *최초* 로드(급여 ~6k, 근태 ~7.5k)는 그대로 1회 발생 → 연말 12개월 스윕 등 버스트는 Lever 3로 마감.

### 3.3 권장 후속 (별도 PR로 분리 권장)

**Lever 2 — 근태 패널 스코핑 [중·트레이드오프 있음]**
- 패널은 `selectedStaffId` 한 명만 표시하므로, 특정 staff만 보는 흐름에서는 `where("staffId","==",id)` 스코프(연 ~250 docs)가 7,500→250으로 큰 절감.
- 단, admin이 *전 staff를 순회*하면 30×250 = 7,500으로 동일하고 round-trip이 늘어, 영속 캐시가 적용된 연(年) 쿼리(1회 7.5k 후 캐시)가 더 나을 수 있다. `firestore.indexes.json`에 `staffId+date` 복합 인덱스 **선배포** 필요. → 사용 패턴 측정 후 결정 권장.

**Lever 3 — 급여/자부담 집계 캐시 [연말·동시 admin 버스트 차단, Spark 안전 마감]**
- 읽기전용 서버 엔드포인트 `/api/reports/payroll`·`/api/reports/self-pay`: Admin SDK로 월 데이터를 읽어 요약 계산 후 `reportCaches/{payroll|selfPay}-YYYY-MM`에 캐시. 패널은 **요약 문서 1건만 구독**.
- 무효화: `/api/schedules`·`/api/house-coach-shifts` 쓰기 시 `scheduleMonthVersion/{YYYY-MM}` 카운터 +1(쓰기 1). 캐시에 계산 버전 저장 → 버전 불일치 시에만 재계산(월 전체 읽기 1회).
- 효과: 같은 월을 몇 번/몇 명이 열든 변경 없으면 ~1 doc. 12개월 스윕 72k → ~12 읽기. (신규 컬렉션·규칙·무효화 훅으로 surface가 커서 별도 PR 권장.)

**Lever 4 — `auditLogs` 보존정책 [저장 1 GiB 대비, 중기]**
- 만료 타임스탬프 필드 + Firestore **TTL 정책**(예: 12~24개월). 단, 복지/근무 기록 감사로그는 **법적 보존요건**이 있을 수 있으므로 보존기간은 운영정책에 맞춰 결정해야 한다(코드로 일괄 삭제를 강제하지 않음). TTL 삭제의 Spark 삭제 할당량 영향은 적용 후 Usage로 확인.

### 3.4 운영 권장
- Firebase Console **Usage** 탭에서 월말 포함 대표 하루 읽기량을 실측해 50k 이내를 확인한다.
- admin 운영 가이드: 연말 정산 시 급여/자부담의 *불필요한 12개월 연속 탐색*을 지양(Lever 3 적용 전까지). 같은 월 재조회는 캐시로 무료.
- 연말 다수 admin 동시 사용이 잦으면 Lever 3 적용 후에도 여유를 재평가한다.

---

## 변경 파일 (이번 PR)
- `src/lib/firebase.ts` — `persistentLocalCache`(멀티탭) 활성화 + SSR 폴백.
- `docs/deployment/firestore-free-tier-optimization.md` — 본 문서.

## 검증
- `npm run lint` / `npm test` / `npm run build` / `npm run smoke:http` 통과로 회귀 없음 및 SSR/빌드에서 캐시 init이 throw하지 않음 확인.
- 브라우저 수동: DevTools에서 캘린더 월 **재**이동 시 Firestore Listen 재요청이 캐시로 대체되는지 확인.
