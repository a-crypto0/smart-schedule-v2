# Schedule Manager Release Readiness Remediation Implementation Plan

> **기록(2026-07-16) — 고치지 않는다.** 실행하지 않는다 — 경로·명령은 당시 기준이다. 지금 상태는 `CLAUDE.md`다.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `codex-firestore-scale-fixes` 브랜치를 안전하게 보완하여 역할별 권한, 근무 계산, Firestore 무료 한도, Firebase/Vercel 배포 절차를 검증한 뒤 `master` 브랜치로 병합하고 사용자 배포 가능한 상태로 만든다.

**Architecture:** 클라이언트 화면의 표시 제한만 믿지 않고 Firestore Rules와 역할별 쿼리가 동일한 권한 모델을 강제하도록 정렬한다. 순수 도메인 로직은 Vitest 회귀 테스트로 먼저 고정하고, 보안 규칙은 Firebase Emulator 테스트로 검증하며, 실시간 구독 범위와 운영 모니터링으로 무료 한도 초과 위험을 관리한다.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Firebase Auth/Cloud Firestore/Firebase Admin SDK, Vercel, Vitest, Firebase Emulator Suite

---

## 현재 결론

- 검토 대상 브랜치: `codex-firestore-scale-fixes`
- 병합 대상 브랜치: 이 저장소의 기본 브랜치는 `master`이다.
- 현재 배포 판단: **병합 및 운영 배포 보류**
- 검토 방식: 코드 변경 없이 브랜치 diff, 파일 구조, 핵심 로직, Firestore Rules/API, 배포 구성, 테스트/빌드를 읽기 전용으로 검토했다.

### 이미 확인된 검증 결과

| 검증 | 결과 | 의미 |
| --- | --- | --- |
| `npm.cmd test` | PASS, 3 files / 7 tests | 현재 추가된 단위 테스트는 통과 |
| `npm.cmd run build` | PASS | TypeScript/Next.js production build 가능 |
| `git diff --check master..HEAD` | PASS | diff 공백 오류 없음 |
| `npm.cmd run lint` | FAIL | ESLint 초기 설정 질문이 열려 CI 검증으로 사용 불가 |

### 배포 전 해결해야 할 핵심 위험

| 우선순위 | 문제 | 영향 | 관련 파일 |
| --- | --- | --- | --- |
| P0 | 관리자가 담당 대상자에 포함되지 않으면 근무/패턴 작성이 차단됨 | 관리자 업무 불가 | `firestore.rules` |
| P0 | `worker`가 주거코치 근무를, `coach`가 패턴을 구독하여 권한 거부 발생 | 달력 런타임 오류 | `src/components/calendar/UnifiedCalendar.tsx` |
| P0 | 익일 종료 근무가 중복 검사에서 누락됨 | 이중 배정 저장 가능 | `src/utils/overlap.ts` |
| P0 | 선택된 반복 패턴끼리 같은 배치 내 충돌 검사가 없음 | 충돌 일정 일괄 생성 가능 | `src/utils/patternApply.ts` |
| P0 | `/api/setup` 최초 관리자 생성에 동시 요청 방어가 없음 | 복수 관리자 생성 가능 | `src/app/api/setup/route.ts` |
| P1 | 역사 근무 캐시가 사용자별로 분리되지 않음 | 계정 전환 시 과다 데이터 노출 | `src/components/calendar/UnifiedCalendar.tsx` |
| P1 | 초기 이월값이 후속 월 계산에 이어지지 않음 | 바우처 잔여 시간 오계산 | `src/utils/carryover.ts` |
| P1 | 활동지원 가산 4시간 캡이 분할 세그먼트별로 적용됨 | 야간/공휴일 가산 과다 가능 | `src/utils/workCalculation.ts` |
| P1 | 일일 한도가 다른 서비스 시간까지 합산함 | 시니어 근무 저장 오차단 | `src/components/modals/ScheduleModal.tsx` |
| P1 | 감사 로그를 활성 사용자 클라이언트가 임의 생성 가능 | 감사 내역 신뢰 불가 | `firestore.rules`, `src/services/audit.service.ts` |
| P1 | Rules/Indexes와 Admin SDK 환경변수 배포 절차가 없음 | 운영 기능 실패 또는 규칙 미적용 | `firebase.json`, `src/lib/firebase-admin.ts` |

## Firestore 무료 한도 운영 기준

Firebase 공식 문서 기준, Cloud Firestore 무료 데이터베이스 1개의 무료 한도는 일 `50,000` document reads, 일 `20,000` document writes, 일 `20,000` document deletes, 저장소 `1 GiB`, 월 outbound transfer `10 GiB`이다. 실시간 리스너에서 결과 문서가 추가/갱신될 때 읽기가 발생하며, Security Rules가 `get()` 또는 `exists()`로 의존 문서를 확인하는 경우에도 추가 읽기가 발생한다.

이번 시스템의 예상 사용자 규모는 활동지원사 약 100명, 직원 약 30명이다. 무료 요금제를 유지하려면 운영 승인 기준을 아래처럼 둔다.

| 항목 | 운영 승인 목표 | 근거 |
| --- | --- | --- |
| Reads | 대표 사용 시나리오 환산 일 `35,000` 이하 | 공식 무료 한도 대비 30% 여유 확보 |
| Writes | 대표 사용 시나리오 환산 일 `14,000` 이하 | 근무 일괄 입력/수정 급증 여유 확보 |
| Deletes | 정기 업무에서 거의 0, 초기화는 관리자 통제 | 일괄 삭제의 한도/사고 위험 방지 |
| 실시간 구독 | 작업자에게 본인/배정 대상 범위만 허용 | 동시 접속 시 읽기 증폭 억제 |
| Rules 의존 읽기 | Emulator 권한 테스트 후 Console 사용량 확인 | `get()/exists()` 비용을 추측으로 최적화하지 않음 |

참고 문서:

- Firebase Firestore billing/free quota: <https://firebase.google.com/docs/firestore/pricing>
- Firebase Rules 배포: <https://firebase.google.com/docs/rules/manage-deploy>
- Firebase CLI 구성/배포: <https://firebase.google.com/docs/cli>

## 변경 파일 지도

### 기능 및 보안 보완에서 수정할 파일

| 파일 | 책임 |
| --- | --- |
| `firestore.rules` | 관리자/직원/코치/지원인력의 읽기·쓰기 권한을 앱 정책과 일치시킴 |
| `firestore.indexes.json` | 역할별·범위별 쿼리에 필요한 복합 인덱스 유지/추가 |
| `src/components/calendar/UnifiedCalendar.tsx` | 역할별 구독 분기, 사용자별 캐시 격리, 읽기 전용 상호작용 제한 |
| `src/services/house-coach.service.ts` | 권한 거부 오류 처리와 허용 역할 구독 경계 |
| `src/services/pattern.service.ts` | 직원 배정 대상 chunk query, 구독 재생성 입력 |
| `src/components/settings/PatternList.tsx` | 대상자 로딩 이후 패턴 구독 재생성 |
| `src/components/settings/ClientList.tsx` | 직원에게 허용되지 않는 생성 UI 차단 |
| `src/utils/overlap.ts` | 익일 종료를 포함하는 날짜 구간 중복 검사 |
| `src/utils/patternApply.ts` | 배치 내부 예정 근무까지 포함하는 충돌 판정 |
| `src/utils/workCalculation.ts` | 활동지원 가산 캡 적용 단위 교정 |
| `src/utils/carryover.ts` | 초기 이월 누적 계산 교정 |
| `src/components/modals/ScheduleModal.tsx` | 서비스별 일일 한도 합산 교정 |
| `src/lib/firebase-admin.ts` | 서버 자격증명 누락 시 명확한 실패 처리 |
| `src/app/api/setup/route.ts` | 최초 관리자 bootstrap 잠금/정리 |
| `src/services/audit.service.ts`, `src/types/index.ts`, `src/constants/index.ts` 및 저장 호출부 | 신뢰할 수 없는 클라이언트 감사 로그 기능을 릴리스 범위에서 제거 |

### 새로 만들 테스트/운영 문서

| 파일 | 책임 |
| --- | --- |
| `src/utils/overlap.test.ts` | 익일 종료 및 다음날 중복 회귀 테스트 |
| `tests/firestore/firestore.rules.test.ts` | 역할별 Firestore 접근 허용/거부 테스트 |
| `docs/deployment/firebase-vercel-release.md` | Vercel 환경변수, Firebase rules/indexes, 릴리스 순서 |
| `.env.example` | 서버 환경변수 이름만 기록하는 비밀 없는 계약 |

### 별도 정리 PR 대상으로 유지할 파일

아래 항목은 현재 기능 수정과 분리해 별도 cleanup PR에서 처리한다. 릴리스 수정과 섞으면 리뷰 범위가 불필요하게 넓어진다.

- `.claude/settings.local.json`
- `.claude/worktrees/*`
- `tsconfig.tsbuildinfo`
- `.gitignore`의 `.claude/`, `*.tsbuildinfo` ignore 추가
- 실제 직접 사용 여부를 검증한 뒤 판단할 `@opentelemetry/api`

---

### Task 1: 회귀 테스트 기반선과 비대화형 검증 확립

**Files:**
- Modify: `package.json`
- Create: `.eslintrc.json`
- Create: `src/utils/overlap.test.ts`
- Modify: `src/utils/workCalculation.test.ts`
- Modify: `src/utils/carryover.test.ts`
- Modify: `src/utils/patternApply.test.ts`

- [ ] **Step 1: 현재 이슈를 재현하는 실패 테스트를 추가한다**

`src/utils/overlap.test.ts`에 익일 종료 중복 사례를 만들고, 기존 테스트 파일에 아래 동작을 각각 추가한다.

```ts
import { describe, expect, it } from "vitest";
import { checkWorkerOverlap } from "./overlap";

describe("checkWorkerOverlap overnight", () => {
  it("blocks an early morning shift overlapping the previous overnight shift", () => {
    const existing = [{
      id: "overnight",
      date: "2026-06-01",
      startTime: "22:00",
      endTime: "06:00",
      isOvernightEnd: true,
      workerId: "w1",
      clientId: "c1",
    }];

    const result = checkWorkerOverlap({
      date: "2026-06-02",
      startTime: "05:00",
      endTime: "07:00",
      isOvernightEnd: false,
      workerId: "w1",
      clientId: "c2",
    }, existing);

    expect(result.hasOverlap).toBe(true);
  });
});
```

추가해야 하는 구체적 기대 사례:

```ts
expect(calcWork({
  date: "2026-06-07",
  startTime: "18:00",
  endTime: "06:00",
  service: "활동지원",
  isOvernightEnd: true,
}, new Set(["2026-06-07", "2026-06-08"])).bonusMinutes).toBe(240);

expect(calcActiveSupportCarryover(
  "c1",
  40,
  { id: "c1", 활동지원CarryoverStartMonth: 1, 활동지원InitialCarryover: 5 } as Client,
  [{ clientId: "c1", service: "활동지원", date: "2026-01-02", hours: 10 } as Schedule],
  2026,
  2,
)).toBe(35);
```

- [ ] **Step 2: 실패 상태를 확인한다**

Run:

```powershell
npm.cmd test
```

Expected: 익일 중복, 초기 이월, 가산 캡, 배치 내부 충돌 중 최소 하나가 현재 구현에서 FAIL한다.

- [ ] **Step 3: lint 명령을 CI에서 실행 가능한 형태로 고정한다**

`package.json`의 lint script를 Next.js 대화형 초기화에 의존하지 않는 ESLint CLI로 변경하고, `.eslintrc.json`을 추가한다.

```json
{
  "scripts": {
    "lint": "eslint . --ext .js,.jsx,.ts,.tsx --max-warnings=0"
  }
}
```

```json
{
  "extends": ["next/core-web-vitals", "next/typescript"]
}
```

- [ ] **Step 4: 변경된 테스트와 lint 환경만 커밋한다**

Run:

```powershell
npm.cmd test
npm.cmd run lint
git add package.json package-lock.json .eslintrc.json src/utils/overlap.test.ts src/utils/workCalculation.test.ts src/utils/carryover.test.ts src/utils/patternApply.test.ts
git commit -m "test: add release readiness regression coverage"
```

Expected: 회귀 테스트는 구현 수정 전 의도적으로 실패할 수 있으며, lint는 대화형 질문 없이 결과를 반환한다. 실패 테스트를 가진 커밋은 다음 구현 커밋과 연속 작업으로만 푸시한다.

---

### Task 2: Firestore 권한 규칙과 역할별 달력 구독 정렬

**Files:**
- Modify: `firestore.rules`
- Modify: `src/components/calendar/UnifiedCalendar.tsx`
- Modify: `src/services/house-coach.service.ts`
- Modify: `src/services/pattern.service.ts`
- Modify: `src/components/settings/PatternList.tsx`
- Modify: `src/components/settings/ClientList.tsx`
- Create: `tests/firestore/firestore.rules.test.ts`
- Modify: `package.json`

- [ ] **Step 1: Firestore Emulator 권한 테스트 의존성과 script를 추가한다**

Run:

```powershell
npm.cmd install --save-dev @firebase/rules-unit-testing firebase-tools
```

`package.json`에 아래 script를 추가한다.

```json
{
  "scripts": {
    "test:rules": "firebase emulators:exec --only firestore \"vitest run tests/firestore/firestore.rules.test.ts\""
  }
}
```

- [ ] **Step 2: 역할별 실패/허용 권한 테스트를 먼저 작성한다**

`tests/firestore/firestore.rules.test.ts`에서 다음 행위를 검증한다.

```ts
it("allows admin to create schedules for any client", async () => {
  await assertSucceeds(addDoc(collection(adminDb, "schedules"), scheduleFor("unassigned-client")));
});

it("denies staff updating a schedule to an unassigned client", async () => {
  await assertFails(updateDoc(doc(staffDb, "schedules", "s1"), { clientId: "other-client" }));
});

it("denies coach writing a house coach shift under read-only policy", async () => {
  await assertFails(addDoc(collection(coachDb, "houseCoachShifts"), shiftFor("coach-1")));
});

it("denies worker reading other workers schedules and any house coach shifts", async () => {
  await assertFails(getDoc(doc(workerDb, "houseCoachShifts", "shift-1")));
  await assertFails(getDoc(doc(workerDb, "schedules", "schedule-for-worker-2")));
});
```

- [ ] **Step 3: Rules를 권한 모델에 맞게 변경한다**

관리자는 모든 업무 문서를 관리하고, 직원은 배정된 대상자만 수정하며, 코치와 지원인력은 조회 전용 정책을 유지한다.

```rules
match /schedules/{id} {
  allow read: if isAdminOrStaff() || isCoach()
    || (isWorker() && resource.data.workerId == request.auth.uid);
  allow create: if isAdmin()
    || (isStaff() && assignedToClient(request.resource.data.clientId));
  allow update: if isAdmin()
    || (isStaff()
      && assignedToClient(resource.data.clientId)
      && assignedToClient(request.resource.data.clientId));
  allow delete: if isAdmin()
    || (isStaff() && assignedToClient(resource.data.clientId));
}

match /patterns/{id} {
  allow read: if isAdmin()
    || (isStaff() && assignedToClient(resource.data.clientId));
  allow create: if isAdmin()
    || (isStaff() && assignedToClient(request.resource.data.clientId));
  allow update: if isAdmin()
    || (isStaff()
      && assignedToClient(resource.data.clientId)
      && assignedToClient(request.resource.data.clientId));
  allow delete: if isAdmin()
    || (isStaff() && assignedToClient(resource.data.clientId));
}

match /houseCoachShifts/{id} {
  allow read: if isAdminOrStaff() || isCoach();
  allow create, update, delete: if isAdminOrStaff();
}
```

`todos`도 직원의 배정 대상 문서만 수정 가능하게 만들고, 센터 공통 업무(`clientId == null`)를 직원이 수정할 수 있어야 한다면 해당 규칙을 명시적으로 테스트에 포함한다.

이번 릴리스의 기준은 센터 공통 업무를 관리자만 수정하고, 직원은 배정 대상자의 할일만 수정하는 것이다.

```rules
match /todos/{id} {
  allow read: if isAdminOrStaff() || isCoach()
    || (isWorker()
      && resource.data.clientId != null
      && assignedToClient(resource.data.clientId));
  allow create: if isAdmin()
    || (isStaff()
      && request.resource.data.clientId != null
      && assignedToClient(request.resource.data.clientId));
  allow update: if isAdmin()
    || (isStaff()
      && resource.data.clientId != null
      && request.resource.data.clientId != null
      && assignedToClient(resource.data.clientId)
      && assignedToClient(request.resource.data.clientId));
  allow delete: if isAdmin()
    || (isStaff()
      && resource.data.clientId != null
      && assignedToClient(resource.data.clientId));
}
```

- [ ] **Step 4: 달력 구독을 역할별로 실제 권한과 일치시킨다**

`UnifiedCalendar.tsx`에서 코치 근무 구독과 패턴 구독을 역할별로 분기한다.

```ts
const unsubs = [
  subscribeSchedulesByMonthForUser(year, month, user, setSchedules),
  subscribeTodosByMonthForUser(year, month, user, clients, setTodos),
];

if (user?.role === "admin" || user?.role === "staff" || user?.role === "coach") {
  unsubs.push(subscribeHouseCoachShiftsByMonth(year, month, setCoachShifts));
} else {
  setCoachShifts([]);
}

if (user?.role === "admin" || user?.role === "staff") {
  unsubs.push(subscribeActivePatterns(setActivePatterns));
} else {
  setActivePatterns([]);
}
```

- [ ] **Step 5: 직원 패턴 구독을 대상자 로딩 및 query 한도에 안전하게 만든다**

`PatternList.tsx`의 패턴 subscription effect가 `clients` 변경 후 다시 실행되도록 하고, `pattern.service.ts`는 대상자 ID를 chunk로 나눠 결과를 병합한다.

```ts
useEffect(() => {
  const assignedClientIds = isAdmin()
    ? []
    : getAssignedClients(user, clients).map((client) => client.id);
  return subscribePatterns(
    setPatterns,
    isAdmin() ? undefined : { role: user?.role, assignedClients: assignedClientIds },
  );
}, [user, clients, isAdmin]);
```

- [ ] **Step 6: 역할별 권한 테스트와 앱 테스트를 실행하고 커밋한다**

Run:

```powershell
npm.cmd run test:rules
npm.cmd test
npm.cmd run lint
git add firestore.rules package.json package-lock.json tests/firestore/firestore.rules.test.ts src/components/calendar/UnifiedCalendar.tsx src/services/house-coach.service.ts src/services/pattern.service.ts src/components/settings/PatternList.tsx src/components/settings/ClientList.tsx
git commit -m "fix: align firestore permissions with role subscriptions"
```

Expected: 관리자 전역 관리, 직원 배정 범위 수정, 코치/지원인력 조회 전용 테스트가 모두 PASS하고, worker/coach 달력에서 거부되는 listener가 생성되지 않는다.

---

### Task 3: 사용자별 캐시 격리와 읽기 전용 UI 경계 정리

**Files:**
- Modify: `src/components/calendar/UnifiedCalendar.tsx`
- Modify: `src/utils/permissions.ts`
- Test: `tests/firestore/firestore.rules.test.ts`

- [ ] **Step 1: 계정 전환 캐시 오염 회귀 테스트를 작성한다**

컴포넌트 테스트 환경이 아직 없으므로 우선 캐시 키 생성 함수를 순수 함수로 분리하고 Vitest로 검증한다.

```ts
export function historicalCacheKey(user: AppUser, year: number, month: number): string {
  return `historical-${user.uid}-${user.role}-${year}-${month}`;
}

expect(historicalCacheKey(admin, 2026, 6)).not.toBe(historicalCacheKey(worker, 2026, 6));
```

- [ ] **Step 2: cache key와 사용자 변경 시 상태 초기화를 구현한다**

```ts
const key = user ? historicalCacheKey(user, year, month) : "";

useEffect(() => {
  setHistoricalSchedules([]);
  setHistoricalLoadedFor("");
}, [user?.uid, user?.role]);
```

- [ ] **Step 3: 읽기 전용 사용자의 저장/삭제 UI를 렌더링하지 않는다**

`worker`와 `coach`에게 월 삭제, todo toggle, 생성/수정 handler를 전달하지 않고, 직원은 담당 대상자에서만 쓰기 버튼을 표시한다.

```ts
const canWrite = user?.role === "admin" || user?.role === "staff";
const canWriteSelectedClient = canWrite && selectedClientIds.every((id) =>
  user?.role === "admin" || isAssignedToClient(user, id, clients),
);
```

- [ ] **Step 4: 회귀 검증 후 커밋한다**

Run:

```powershell
npm.cmd test
npm.cmd run test:rules
npm.cmd run lint
git add src/components/calendar/UnifiedCalendar.tsx src/utils/permissions.ts tests/firestore/firestore.rules.test.ts
git commit -m "fix: isolate cached schedules and read-only interactions"
```

Expected: 사용자 전환 시 이전 역할의 과거 근무가 복원되지 않으며, 읽기 전용 사용자가 거부될 쓰기 동작을 시작할 수 없다.

---

### Task 4: 익일 종료 중복 검사와 반복 패턴 배치 충돌 수정

**Files:**
- Modify: `src/utils/overlap.ts`
- Modify: `src/utils/patternApply.ts`
- Modify: `src/components/modals/ScheduleModal.tsx`
- Modify: `src/components/calendar/UnifiedCalendar.tsx`
- Modify: `src/utils/overlap.test.ts`
- Modify: `src/utils/patternApply.test.ts`

- [ ] **Step 1: 시간 슬롯을 실제 날짜/분 구간으로 바꾸는 타입을 도입한다**

```ts
export interface TimeSlot {
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
  workerId: string;
  clientId: string;
  service?: string;
  id?: string;
}

function slotRange(slot: TimeSlot): { start: number; end: number } {
  const day = new Date(`${slot.date}T00:00:00`).getTime();
  const start = day + toMinutes(slot.startTime) * 60_000;
  const endBase = day + toMinutes(slot.endTime) * 60_000;
  const end = slot.isOvernightEnd ? endBase + 24 * 60 * 60_000 : endBase;
  return { start, end };
}
```

- [ ] **Step 2: 호출부가 `date`와 `isOvernightEnd`를 버리지 않도록 변경한다**

```ts
const slots = existingSchedules.map((schedule) => ({
  date: schedule.date,
  startTime: schedule.startTime,
  endTime: schedule.endTime,
  isOvernightEnd: schedule.isOvernightEnd ?? false,
  workerId: schedule.workerId,
  clientId: schedule.clientId,
  service: schedule.service,
  id: schedule.id,
}));
```

- [ ] **Step 3: 패턴 계획 생성 시 앞서 승인된 예정 일정도 충돌 대상으로 누적한다**

```ts
const plannedSchedules = [...existingSchedules];
for (const pattern of selectedPatterns) {
  const plan = buildPatternDatePlan({
    pattern,
    year,
    month,
    holidaySet,
    existingSchedules: plannedSchedules,
  });
  for (const date of plan.okDates) {
    plannedSchedules.push(scheduleFromPattern(pattern, date));
  }
}
```

- [ ] **Step 4: 테스트를 통과시키고 커밋한다**

Run:

```powershell
npm.cmd test
npm.cmd run lint
git add src/utils/overlap.ts src/utils/patternApply.ts src/components/modals/ScheduleModal.tsx src/components/calendar/UnifiedCalendar.tsx src/utils/overlap.test.ts src/utils/patternApply.test.ts
git commit -m "fix: detect overnight and batch pattern conflicts"
```

Expected: 전날 야간 근무와 다음날 새벽 근무가 충돌로 판정되고, 동일 배치의 두 패턴이 같은 근무를 동시에 생성하지 않는다.

---

### Task 5: 바우처 이월, 가산 캡, 서비스별 일일 한도 교정

**Files:**
- Modify: `src/utils/carryover.ts`
- Modify: `src/utils/workCalculation.ts`
- Modify: `src/components/modals/ScheduleModal.tsx`
- Modify: `src/utils/carryover.test.ts`
- Modify: `src/utils/workCalculation.test.ts`

- [ ] **Step 1: 초기 이월값을 후속 월의 시작 balance에 포함시킨다**

```ts
let balance = client.활동지원InitialCarryover ?? 0;
for (let month = startMonth; month < targetMonth; month++) {
  const used = usedActiveSupportHours(clientId, month, targetYear, historicalSchedules);
  const remainder = balance + monthlyBase - used;
  balance = remainder >= 0.5 ? remainder : 0;
}
```

- [ ] **Step 2: 활동지원 캡을 세그먼트 합산 후 전체 bonus에 적용한다**

```ts
let bonusMinutes = segs.reduce(
  (sum, segment) => sum + calcSegmentBonusMinutes(segment, input.service, holidaySet),
  0,
);

if (TYPE_A_SERVICES.has(input.service)) {
  bonusMinutes = Math.min(bonusMinutes, 4 * 60);
}
```

`calcSegmentBonusMinutes` 내부의 Type A cap 코드는 제거한다.

- [ ] **Step 3: 일일 한도 합산을 같은 서비스 기준으로 좁힌다**

```ts
const todayHours = existingSchedules
  .filter((schedule) =>
    schedule.id !== state.data?.id
    && schedule.workerId === form.workerId
    && schedule.service === form.service
  )
  .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
```

- [ ] **Step 4: 도메인 테스트와 커밋을 완료한다**

Run:

```powershell
npm.cmd test
npm.cmd run lint
git add src/utils/carryover.ts src/utils/workCalculation.ts src/components/modals/ScheduleModal.tsx src/utils/carryover.test.ts src/utils/workCalculation.test.ts
git commit -m "fix: correct voucher and daily limit calculations"
```

Expected: 초기 이월이 다음 달로 이어지고, 활동지원 가산은 전체 근무 기준 4시간을 초과하지 않으며, 시니어 한도는 시니어 근무만으로 판단된다.

---

### Task 6: Admin API bootstrap, 자격증명 계약, 감사 로그 신뢰 경계 강화

**Files:**
- Modify: `src/lib/firebase-admin.ts`
- Modify: `src/app/api/setup/route.ts`
- Delete: `src/services/audit.service.ts`
- Modify: `src/types/index.ts`
- Modify: `src/constants/index.ts`
- Modify: `src/components/modals/ScheduleModal.tsx`
- Modify: `src/components/modals/TodoModal.tsx`
- Modify: `src/components/modals/HouseCoachModal.tsx`
- Modify: `src/components/settings/ClientList.tsx`
- Modify: `src/components/settings/PatternModal.tsx`
- Modify: `src/components/settings/PatternList.tsx`
- Modify: `src/components/settings/AccountList.tsx`
- Modify: `firestore.rules`
- Create: `.env.example`
- Test: `tests/firestore/firestore.rules.test.ts`

- [ ] **Step 1: Admin SDK 환경변수 계약을 명시하고 누락 시 빠르게 실패시킨다**

`.env.example`에는 값 없이 키 이름만 기록한다.

```dotenv
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=

FIREBASE_SERVICE_ACCOUNT_KEY=
# 또는 아래 3개를 함께 설정
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
```

`firebase-admin.ts`는 Vercel에서 암묵적으로 `applicationDefault()`에 기대지 않도록 명시적 오류를 발생시킨다.

```ts
throw new Error(
  "Firebase Admin credentials are missing. Configure FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY.",
);
```

- [ ] **Step 2: setup 완료 sentinel을 transaction으로 선점한다**

`settings/bootstrap` 문서를 생성 선점점으로 사용하고, 실패 시 생성한 Auth user를 정리한다.

```ts
const bootstrapRef = adminDb.collection("settings").doc("bootstrap");
await adminDb.runTransaction(async (transaction) => {
  const bootstrap = await transaction.get(bootstrapRef);
  if (bootstrap.exists) throw new Error("setup-completed");
  transaction.create(bootstrapRef, { status: "creating", createdAt: new Date().toISOString() });
});

let createdUid: string | null = null;
try {
  const credential = await adminAuth.createUser({ email, password, displayName: name });
  createdUid = credential.uid;
  await adminDb.collection("users").doc(credential.uid).set(adminUserData);
  await bootstrapRef.set({ status: "completed", adminUid: credential.uid }, { merge: true });
} catch (error) {
  if (createdUid) await adminAuth.deleteUser(createdUid);
  await bootstrapRef.delete();
  throw error;
}
```

- [ ] **Step 3: 불완전한 클라이언트 감사 로그 기능을 운영 릴리스에서 차단한다**

현재 업무 문서 저장은 브라우저가 Firestore에 직접 수행하므로, 별도 `/api/audit` 호출만 추가해도 사용자가 실제 업무 변경 없이 감사 로그를 위조할 수 있다. 감사 로그는 향후 업무 mutation 자체를 서버에서 처리할 때 함께 기록하는 별도 기능으로 보류하고, 이번 운영 릴리스에서는 `audit.service.ts`, `AuditLog` 타입, `COLLECTIONS.AUDIT_LOGS`, 직접 기록 호출을 제거한다. 기존 Firestore의 `auditLogs` 데이터는 이 작업에서 삭제하지 않는다.

```ts
// ScheduleModal.tsx, TodoModal.tsx, HouseCoachModal.tsx 및 settings 컴포넌트:
// 업무 저장 성공 후의 `await logAuditEvent(...)` 호출을 제거한다.
// 감사 기능은 서버 mutation과 원자적으로 기록할 수 있는 후속 작업으로 분리한다.
```

Rules는 클라이언트 감사 로그 작성을 차단한다.

```rules
match /auditLogs/{id} {
  allow read: if isAdmin();
  allow create, update, delete: if false;
}
```

- [ ] **Step 4: API와 Rules 검증을 실행하고 커밋한다**

Run:

```powershell
npm.cmd run test:rules
npm.cmd test
npm.cmd run lint
npm.cmd run build
git add .env.example src/lib/firebase-admin.ts src/app/api/setup/route.ts src/services/audit.service.ts src/types/index.ts src/constants/index.ts src/components/modals/ScheduleModal.tsx src/components/modals/TodoModal.tsx src/components/modals/HouseCoachModal.tsx src/components/settings/ClientList.tsx src/components/settings/PatternModal.tsx src/components/settings/PatternList.tsx src/components/settings/AccountList.tsx firestore.rules tests/firestore/firestore.rules.test.ts
git commit -m "fix: secure admin bootstrap and audit logging"
```

Expected: 동시 setup 요청 중 하나만 성공하고, 이번 운영 릴리스에는 신뢰할 수 없는 감사 로그가 새로 저장되지 않으며, 자격증명 누락 시 배포 오류 원인이 분명히 표시된다.

---

### Task 7: Firestore 읽기 비용을 130명 운영 규모에 맞춰 검증한다

**Files:**
- Modify: `src/services/schedule.service.ts`
- Modify: `src/services/todo.service.ts`
- Modify: `src/services/settings.service.ts`
- Modify: `src/services/pattern.service.ts`
- Modify: `src/components/dashboard/DashboardView.tsx`
- Modify: `src/components/calendar/UnifiedCalendar.tsx`
- Modify: `firestore.indexes.json`
- Create: `docs/deployment/firebase-vercel-release.md`

- [ ] **Step 1: 역할별 기본 구독 범위를 문서와 코드에서 고정한다**

운영 기준:

```ts
export function getDefaultClientScope(user: AppUser, clients: Client[]): string[] | null {
  if (user.role === "admin" || user.role === "coach") return null;
  return clients
    .filter((client) => client.assignedStaffIds.includes(user.uid))
    .map((client) => client.id);
}

export function getVisibleClientScope(
  user: AppUser,
  clients: Client[],
  explicitlySelectedIds: string[],
): string[] | null {
  if ((user.role === "admin" || user.role === "staff") && explicitlySelectedIds.length > 0) {
    return explicitlySelectedIds;
  }
  return getDefaultClientScope(user, clients);
}
```

직원은 담당 대상자 데이터를 기본 화면에서만 실시간 구독하고, 비담당 대상자 열람은 사용자가 선택한 대상자/월 범위에 대해서만 로드한다. 관리자는 전체 데이터가 필요한 관리 화면에서만 월 범위 구독을 유지한다. `schedule.service.ts`와 `todo.service.ts`에는 `clientId in` 쿼리를 최대 10개씩 나눠 결과를 병합하는 공통 형태의 구독 함수를 추가한다.

```ts
function subscribeByClientChunks<T>(
  clientIds: string[],
  makeSubscription: (ids: string[], emit: (records: T[]) => void) => Unsubscribe,
  cb: (records: T[]) => void,
): Unsubscribe {
  const states = new Map<number, T[]>();
  const unsubs = chunk(clientIds, 10).map((ids, index) =>
    makeSubscription(ids, (records) => {
      states.set(index, records);
      cb([...states.values()].flat());
    }),
  );
  return () => unsubs.forEach((unsubscribe) => unsubscribe());
}
```

`DashboardView.tsx`는 항상 기본 담당 범위를 전달하고, `UnifiedCalendar.tsx`는 URL 또는 드롭다운에서 명시적으로 선택된 대상자 범위가 있을 때만 비담당 데이터 구독을 생성한다.

- [ ] **Step 2: 범위 쿼리에 필요한 index만 추가한다**

사용되는 쿼리와 1:1로 대응하는 인덱스만 유지한다.

```json
{
  "collectionGroup": "patterns",
  "queryScope": "COLLECTION",
  "fields": [
    { "fieldPath": "clientId", "order": "ASCENDING" },
    { "fieldPath": "isActive", "order": "ASCENDING" }
  ]
}
```

쿼리 변경 후 실제 Firebase 오류 링크가 제안하는 인덱스가 이 파일과 일치하는지 staging에서 확인한다.

- [ ] **Step 3: 대표 사용량 시나리오로 읽기/쓰기 승인 기준을 측정한다**

staging 데이터에 활동지원사 100명, 직원 30명, 한 달 근무/할일/패턴 샘플을 준비하고 아래 흐름을 실행한다.

```text
1. worker 100명: 각자 로그인 -> 달력 한 달 조회 -> 본인 근무 1건 확인
2. staff 30명: 로그인 -> 담당 대상자 대시보드 조회 -> 담당 대상자 달력 조회
3. admin 1명: 설정 조회 -> 계정 활성 상태 변경 1건 -> 월별 달력 조회
4. staff 1명: 반복 패턴 10건 적용 미리보기 -> 충돌 없는 건 저장
```

측정 승인 기준:

```text
Firestore Usage 탭에서 동일 시나리오 환산치가
- reads/day <= 35,000
- writes/day <= 14,000
- deletes/day <= 14,000
인 경우 무료 한도 운영 승인을 진행한다.
```

- [ ] **Step 4: 무료 한도 점검 결과를 운영 문서에 기록하고 커밋한다**

Run:

```powershell
npm.cmd test
npm.cmd run test:rules
npm.cmd run lint
npm.cmd run build
git add src/services/schedule.service.ts src/services/todo.service.ts src/services/settings.service.ts src/services/pattern.service.ts src/components/dashboard/DashboardView.tsx src/components/calendar/UnifiedCalendar.tsx firestore.indexes.json docs/deployment/firebase-vercel-release.md
git commit -m "perf: bound firestore subscriptions for free-tier operation"
```

Expected: 운영 문서에 staging 측정일, 시나리오, reads/writes/deletes 결과, 승인 여부가 기록되고, 역할별 기본 구독이 필요한 범위를 넘어가지 않는다.

---

### Task 8: Firebase/Vercel staging 배포와 역할별 smoke test

**Files:**
- Modify: `docs/deployment/firebase-vercel-release.md`

- [ ] **Step 1: Vercel Preview 및 Production 환경변수를 설정한다**

Vercel 프로젝트에 다음 둘 중 하나의 서버 전용 조합을 설정한다.

```text
선택 A: FIREBASE_SERVICE_ACCOUNT_KEY
선택 B: FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
```

`NEXT_PUBLIC_FIREBASE_*` 값은 클라이언트 Firebase 초기화용으로 별도로 유지하고, 서비스 계정 JSON 또는 private key는 GitHub와 저장소 파일에 저장하지 않는다.

- [ ] **Step 2: staging Firebase 프로젝트에 rules/indexes를 명시적으로 배포한다**

Run after selecting the staging project in Firebase CLI:

```powershell
npx firebase-tools login
npx firebase-tools use --add
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

Expected: CLI가 Firestore rules와 필요한 composite indexes 배포 완료를 반환한다. Vercel Git 연동 배포만으로 이 단계가 수행되었다고 간주하지 않는다.

- [ ] **Step 3: Preview 배포에서 역할별 smoke test를 수행한다**

테스트 계정별 승인 항목:

| 역할 | 성공해야 하는 동작 | 차단되어야 하는 동작 |
| --- | --- | --- |
| admin | 모든 대상자 근무 생성/수정, 계정 생성/비활성화, 설정 조회 | 없음 |
| staff | 담당 대상자 근무/할일/패턴 처리 | 비담당 대상자 수정 |
| coach | 허용된 캘린더 읽기 | 근무/할일/주거코치 저장 및 패턴 구독 오류 |
| worker | 본인 근무와 배정 대상 할일 읽기 | 타 작업자 근무, 주거코치 데이터, 모든 저장 |

- [ ] **Step 4: Firebase Console에서 읽기/쓰기 사용량과 에러를 확인한다**

검토할 지표:

```text
Cloud Firestore Usage: reads, writes, deletes
Firestore indexes: Building 또는 Error 상태 없음
Vercel Function logs: /api/setup, /api/admin/* 자격증명 오류 없음
Browser console: permission-denied listener 오류 없음
```

- [ ] **Step 5: 배포 검증 결과를 문서에 기록하고 커밋한다**

Run:

```powershell
git add docs/deployment/firebase-vercel-release.md
git commit -m "docs: record staging deployment verification"
```

Expected: 문서에 staging 프로젝트, Preview 배포 URL, 테스트 역할별 결과, Firestore usage 측정 결과, 미해결 이슈 유무가 기재되어 있다.

---

### Task 9: 병합 승인, 운영 배포, 별도 저장소 정리

**Files:**
- No application code files in this task
- Later separate cleanup PR: `.gitignore`, `.claude/*`, `tsconfig.tsbuildinfo`, optionally `package.json`

- [ ] **Step 1: 병합 직전 전체 검증을 새로 실행한다**

Run:

```powershell
npm.cmd test
npm.cmd run test:rules
npm.cmd run lint
npm.cmd run build
git diff --check master..HEAD
git status --short --branch
```

Expected:

```text
unit tests PASS
Firestore rules tests PASS
lint PASS without interactive prompt
Next production build PASS
whitespace errors 없음
추적되지 않은 예기치 않은 파일 없음
```

- [ ] **Step 2: PR 리뷰 체크리스트를 확인한다**

PR 승인 조건:

```text
[ ] P0/P1 이슈의 테스트가 존재하고 통과한다.
[ ] Firebase Admin 환경변수가 Preview와 Production에 설정되어 있다.
[ ] staging Firebase rules/indexes 배포가 확인되었다.
[ ] 역할별 smoke test가 통과했다.
[ ] 대표 시나리오 Firestore reads/writes/deletes가 운영 승인 목표 이내다.
[ ] 릴리스 중 되돌림 절차가 문서화되어 있다.
```

- [ ] **Step 3: `master` 병합 후 운영 릴리스를 순서대로 수행한다**

운영 순서:

```text
1. 운영 Firebase 프로젝트에 firestore:rules,firestore:indexes 배포
2. 배포된 인덱스가 Ready 상태인지 확인
3. Vercel Production 배포 실행 또는 GitHub 연동 배포 확인
4. admin/staff/coach/worker 기본 smoke test 반복
5. Firebase Usage와 Vercel Function 로그 확인
```

- [ ] **Step 4: 로컬/생성 산출물 정리는 별도 PR로 분리한다**

별도 PR에서 수행할 변경:

```text
Remove tracked: .claude/settings.local.json
Remove tracked: .claude/worktrees/*
Remove tracked: tsconfig.tsbuildinfo
Add ignore: .claude/
Add ignore: *.tsbuildinfo
Evaluate before removal: @opentelemetry/api
```

`@opentelemetry/api`는 소스에서 직접 import되지 않더라도 `firebase-admin` 또는 Next.js 빌드 추적 과정에서 필요할 수 있으므로, 삭제 후보로만 분류하고 제거 전 `npm.cmd run build`로 검증한다.

---

## 실행 순서 및 리뷰 게이트

| 순서 | 작업 | 완료 승인 기준 |
| --- | --- | --- |
| 1 | Task 1 테스트 기반선 | 현재 결함을 재현하는 실패 테스트 확보, lint 비대화형화 |
| 2 | Task 2 권한/구독 | Emulator 권한 테스트 PASS, 역할별 listener 오류 제거 |
| 3 | Task 3 캐시/UI | 계정 전환 데이터 격리, 읽기 전용 쓰기 UI 제거 |
| 4 | Task 4 충돌 검사 | 야간 및 패턴 배치 충돌 회귀 테스트 PASS |
| 5 | Task 5 계산 로직 | 이월/가산/일일 한도 테스트 PASS |
| 6 | Task 6 Admin/Audit | setup race 방어, 감사 로그 위조 차단, env 계약 명확화 |
| 7 | Task 7 비용 검증 | 운영 규모 시나리오가 승인 목표 이내 |
| 8 | Task 8 staging | Firebase/Vercel staging 및 역할별 smoke test PASS |
| 9 | Task 9 운영 릴리스 | 전체 검증 PASS 후 `master` 병합 및 운영 확인 |

## 실행 방식 권고

본 계획은 서로 다른 책임 경계를 가진 작업이므로 한꺼번에 수정하지 않는다.

1. `Task 1`부터 `Task 6`까지는 기능/보안 수정이므로 각 task마다 구현, 테스트, 코드 리뷰, 커밋을 완료한다.
2. `Task 7`과 `Task 8`은 실제 Firebase/Vercel 설정과 사용량 확인이 필요하므로 사용자 승인 및 자격증명 설정 이후 수행한다.
3. `Task 9`는 모든 검증 증거가 확보된 뒤에만 진행한다.
4. 저장소 정리 항목은 사용자 배포를 막지 않는 별도 PR로 유지한다.

## 계획 자체 점검 결과

- 보안 규칙, 역할별 런타임 오류, 도메인 계산/충돌, Firebase 무료 한도, Admin SDK 환경변수, rules/indexes 배포, 병합 전 파일 정리까지 확인된 모든 검토 항목을 task에 매핑했다.
- 구현 단계마다 실패 테스트 작성, 검증 명령, 커밋 단위를 포함했다.
- 확인되지 않은 운영 Firebase project ID나 비밀키 값은 계획 문서에 기록하지 않으며, 배포 시 Vercel/Firebase 콘솔에서 안전하게 설정한다.
