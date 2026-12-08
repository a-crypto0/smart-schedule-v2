# 근무표 자동 생성 계획 (2026-08-31)

> **기록(2026-11-30) — 고치지 않는다.** 지금 동작은 `docs/module-index.md`의 roster와 `CLAUDE.md`다.

> 브랜치: `claude/schedule-ai-automation-plan-6a8muo` · 기준: `a065f2b`
> 상태: **1~6단계 전부 구현 완료.** B안(규칙 기반)이 배정을 하고, 그 위에 A안의 자연어
> 파싱만 얹었다 — 계획의 권장("B로 만들고 A의 파싱을 곧바로 얹는다") 그대로다.
> 단 §3.2의 **잠금은 보류**했고 엔진은 **추가만** 한다 — §3.2 아래 "구현과 달라진 점"(2026-11-30, A1-008).
> 대상자 이용 가능 시간대는 §3.3에서 뺐다가 1단계에 다시 넣었다 — 이력 없는 신규 대상자가
> 정확히 손이 제일 많이 가는 경우인데, 그걸 못 도우면 자동 생성의 값이 크게 깎이기 때문이다.

## Context

사회복지사가 매달 근무표를 만드는 현재 동선은 **수동 3단계**다.

1. 패턴 적용 또는 지난달 복사로 뼈대를 채운다
2. 바우처 조정 제안 패널을 열어 잔여·초과를 확인하고 제안을 적용한다
3. 지원인력의 개인 사정(병원·경조사·개인 일정)을 **기억에 의존해** 손으로 뺀다

3번이 자동화의 실질적 공백이다. 앱 어디에도 "이 인력은 이 날 근무 불가"를 담는 자리가
없다 — `AppUser.memo`에 `"수요일은 17시까지만 근무 가능"` 같은 자유 문장이 있을 뿐이고,
그 값을 **배정 로직이 읽지 않는다**. `staffAttendance`(연차·병가)는 급여 화면에서만 쓰이고
스케줄링 경로와 연결돼 있지 않다.

목표: **버튼 하나로 이번 달 근무표 초안.** 기존 패턴을 최대한 보존하면서, 각 바우처의 잔여
시간을 효율적으로 소진하고, 개인 사정이 있는 날은 피한다. 산출은 시나리오(what-if)로 나와
사회복지사가 검토·수정한 뒤 반영한다.

---

## 1. 지금 있는 것 — 재사용 대상 (새로 만들지 않는다)

이 저장소에는 이미 자동 배치 엔진이 **네 개** 있다. 새 기능은 다섯 번째를 만드는 게 아니라
이 넷을 잇고 빠진 축(인력 가용성)을 채우는 일이다.

| 모듈 | 하는 일 | 한계 |
| --- | --- | --- |
| `src/domain/voucher/patternBudgetPlan.ts`<br>`buildPatternBudgetPlan()` | 활성 패턴을 그 달 **날짜 순**으로 펼치며 겹침·일한도·연간한도·**월 배정**을 검사해 "되는 날만" 남긴다 | 패턴 밖 근무는 못 만듦. 인력 가용성 모름 |
| `src/domain/voucher/voucherAutoFill.ts`<br>`buildVoucherFillPlan()` | 대상자별 바우처 잔여를 **과거 조정 이력**(`extractAdjustmentTemplates`)으로 채우고, 초과는 `selfPay`/`reallocate`/`trim`으로 처리 | 이력 없으면 못 채움(`noHistory`). 주 52h·가용성 모름. 실제 근무에 **바로 저장** |
| `src/domain/coach/coachAutoRoster.ts`<br>`buildCoachBackfillPlan()` | **가장 가까운 선례.** 연차 요청(coachId×date)을 받아 같은 조에서 대체자를 찾고 **주 52h**를 지킨다. `{assignments, removals, uncovered, weeklyWarnings}` | 주거코치 전용. 바우처 개념 없음 |
| `src/domain/schedule/workerSuggestion.ts`<br>`suggestWorkers()` | 후보 인력을 **겹침 없음 → 그날 부하 적은 순 → 이름순**으로 정렬 | 가용성·주 52h를 안 봄 |

그 밖에 그대로 쓸 순수 함수:

- `src/domain/schedule/overlap.ts` — `checkWorkerOverlap` / `checkClientOverlap`
- `src/domain/schedule/workCalculation.ts` — `calcWork`, `getDailyLimitHours`, `isDailyLimitHard`,
  `matchesDailyLimitScope`, `allocateTypeADayBonusMinutes`, `TYPE_A_DAILY_BONUS_CAP_MINUTES`
- `src/domain/voucher/voucherUsage.ts` — `computeVouchers`, `costInVoucher`
- `src/domain/coach/coachAutoRoster.ts` — `weekKey`, `buildWeeklyLoad` (주 52h 계산을 그대로)
- `src/domain/scenario/scenarioDiff.ts` — `buildScenarioDiff` (현재는 **표시용으로만** 쓰임)
- `src/server/cache/reportCache.ts` — `getOrComputeWorkerMonthSchedules` (근무자 월 캐시, 이미 존재)

**격리 구조도 이미 있다.** `scheduleScenarios`는 그 달 근무의 편집 가능한 스냅샷을 문서 하나에
담고, 달력이 시나리오 모드에서 실제 데이터 대신 그것을 그린다(`docs/구동흐름도.md` §4).

---

## 2. 확정된 결정 사항

| 항목 | 결정 |
| --- | --- |
| 산출 위치 | **시나리오에 먼저** — 달력에서 검토·수동 수정 후 '반영' |
| 개인 사정 입력 | 달력 클릭 + 자유 텍스트 붙여넣기(AI 해석) + 요일 고정 가용성 |
| 인력 본인 신청 | 안 함 (사회복지사가 대신 입력) |
| 패턴 vs 소진 충돌 | **단계적 제안** — 1안(패턴 보존) → 잔여 남으면 2안(패턴 조정 포함) |
| 실행 주체·범위 | 사회복지사(담당) + 관리자(전체) **둘 다** + 인력축 조회 API 신설 |
| 바우처 소진 순서 | **소멸분 먼저** (서울시·지역구·장기요양 → 이월되는 복지부) |
| 인력 배정 기준 | **담당 연속성 우선** (기존 담당자 최대 유지, 안 되는 날만 대체) |
| 매칭 제약·이동시간·대상자 시간대 | **이번 범위 제외** (§3.3 참고) |
| AI 방식 | 미정 — §5의 3안 중 선택 |

---

## 3. 추가로 필요한 정보

### 3.1 이미 앱에 있다 (그대로 쓴다)

대상자 월 배정(활동지원 복지부·서울시·지역구 / 장기요양 금액+등급 / 돌봄코치 연 240h /
시니어 회차 / 주간활동 확장형), 복지부 이월과 명절 추가시간, 활성 패턴, 과거 조정 이력,
담당 관계(`Client.assignedStaffIds`), 공휴일, 단가표·월 시급, 계산 규칙 일체.

### 3.2 반드시 필요하다 — 이번에 만든다

| # | 정보 | 지금 상태 |
| --- | --- | --- |
| 1 | **인력 월별 근무 불가 일정** (종일 / 시간대) | 없음 |
| 2 | **인력 상시 가용성** (요일별 근무 가능 시간대) | `AppUser.memo`에 자유 문장 — 로직이 안 읽음 |
| 3 | **잠금 표시** — 사람이 확정한 근무를 자동 생성이 덮지 않게 | 없음 |

**잠금 설계** — `Schedule.isLocked?: boolean` 한 필드. 달력 카드에서 토글하고,
`ScheduleWriteInput`에 추가해 서버 `validateInput`이 보존한다(`isOvernightEnd`와 같은 취급).
1단계는 기존 근무를 어차피 안 건드리므로 잠금이 실질적으로 필요한 곳은 **2단계와 초과분
축소·전환**이다. 잠긴 근무는 `skipped: "locked"`로 남긴다.

**구현과 달라진 점**(2026-11-30 확인 — 종합분석 A1-008)

- **잠금은 보류했다.** `Schedule.isLocked`·달력 카드 토글·쓰기 계약 필드를 만들지 않았다. 엔진에 남아 있던 골격
  (`lockedScheduleIds` 입력·`skipped: "locked"`·AI 조정의 '확정된 근무' 건너뛰기)은 넘겨 주는 곳이 없어 3-7에서 지웠다.
- **엔진은 추가만 한다.** 1안·2안 모두 빈 자리에 근무를 더할 뿐 있는 근무를 바꾸거나 지우지 않는다. §4.2 타입의
  `conversions`·`removals`는 만들지 않았고, 2안의 '인력 대체'도 있는 근무를 고치지 않고 다른 인력으로 새 근무를 넣는다.
  그래서 잠금 없이도 사람이 넣은 근무가 덮이지 않는다(같은 자리에 근무가 있으면 다시 만들지 않는다).
- **AI 근무표 조정은 있는 근무를 바꾸고 지운다**(`change`·`remove`). 잠금이 없어 사람이 확정한 근무도 바뀔 수 있으므로
  결과는 시나리오로만 내고 사람이 보고 반영한다. 실제 근무표를 바로 바꾸는 제안(자동 반영, 초과분 축소·전환)을 만들기 전에
  잠금이 **먼저**다.

### 3.3 이번엔 넣지 않기로 한 것 — 그래서 생기는 한계 (반드시 인지)

| 정보 | 없어서 생기는 한계 |
| --- | --- |
| 대상자 이용 가능 시간대 | **잔여 채우기는 계속 과거 조정 이력에만 의존한다.** 이력이 없는 대상자는 `noHistory`로 나오고 자동 생성이 한 건도 못 채운다. 신규 대상자·신규 바우처는 여전히 수기다 |
| 매칭 제약(성별·자격·기피) | 현장에서 불가능한 인력↔대상자 조합을 제안할 수 있다. 검토 단계에서 사람이 걸러야 한다 |
| 연속 근무 최소 간격 | A 12:00 종료 → B 12:00 시작이 겹침 검사를 **통과한다**. 물리적으로 불가능한 붙임 배정이 나올 수 있다 |

> 이 셋은 나중에 각각 독립적으로 얹을 수 있게 엔진의 제약 검사를 **plugin 배열**로 설계한다
> (§4.2). 지금 넣지 않는 것이 나중을 막지 않게 한다.

### 3.4 정책 한 줄로 충분한 것 (설정 화면 라디오)

소진 순서(=소멸분 먼저, 확정), 형평성(=담당 연속성 우선, 확정), 그리고 **안전 여유**
(§6 R4 — 배정의 몇 %를 남길지, 기본 2%).

---

## 4. 공통 기반 — A·B·C 세 안 모두 필요

### 4.1 인력 가용성 모델

**새 타입** `src/types/availability.ts`

```ts
/** 근무 불가 한 건. endTime 없으면 종일 불가. */
export interface UnavailableBlock {
  date: DateString;
  startTime?: TimeString;   // 미설정 = 종일
  endTime?: TimeString;
  reason?: string;          // 표시용. 자유 텍스트 파싱 시 원문 문장을 보존
  source: "manual" | "parsed";
}

/** 요일별 상시 가용 시간대. 0=일 … 6=토. 요일 키가 없으면 "그 요일은 근무 안 함". */
export type WeeklyAvailability = Partial<Record<number, { startTime: TimeString; endTime: TimeString }>>;

/** workerAvailability/{YYYY-MM} 단일 문서 */
export interface MonthAvailability {
  id: string;               // "2026-09"
  year: number;
  month: number;
  byWorker: Record<string, UnavailableBlock[]>;
  updatedBy: string;
  updatedAt: ISOTimestamp;
}
```

**저장 위치 — 읽기 예산 규칙을 그대로 따른다**

- 월별 불가 일정: `workerAvailability/{YYYY-MM}` **문서 1건**. CLAUDE.md 읽기 예산 규칙 3
  ("전원이 똑같이 읽는 데이터는 문서 1건으로 접는다")과 같은 방식이다. 인력 150명 × 월 3건
  × ~80B ≈ 36KB로 1MiB 한도에 여유가 크다.
- 상시 요일 가용성: **`workerAvailability/weekly` 문서 1건** (`Record<uid, WeeklyAvailability>`).
  ⚠️ `directories/workers`에 denormalize하지 **않는다.** 그 문서는 전원이 매 세션 읽고
  주거코치도 읽으며, 증분 갱신·`complete` 표시·폴백 machinery가 얽혀 있다(CLAUDE.md 파생
  요약 문서 항목). 스키마를 늘리면 그 폴백 경로까지 다시 검증해야 한다. 별도 문서로 두면
  자동 생성 화면에서만 1건 더 읽으면 되고, 전 사용자 세션 비용은 0이다.
- 두 문서 모두 ⚠️ **단일 문서라 동시 편집 경합이 있다** — 쓰기는 서버 트랜잭션에서
  `byWorker.{uid}` **필드 경로만** merge 갱신한다(문서 전체 덮어쓰기 금지).
- `AppUser.memo`는 **지우지 않는다.** 구조화되지 않는 맥락("허리가 안 좋아 무거운 이동 어려움")이
  계속 필요하다. 가용성 편집 화면에서 memo를 나란히 보여준다.

**덤**: `coachAutoRoster.ts`가 이미 `leaveRequests`를 인자로 받는데 그것을 담을 곳이 없었다.
이 컬렉션이 그 자리를 대신할 수 있다(주거코치 연차 자동배치의 입력원). 이번 범위는 아니지만
타입을 그렇게 쓸 수 있게 열어 둔다.

**서버 경계** — 기존 라우트 모양을 그대로 따른다

- `src/app/api/worker-availability/route.ts` (6줄 어댑터)
- `src/server/routes/worker-availability.ts` — GET(월) / PUT(인력×월) / DELETE
  - 쓰기 권한: admin + staff. worker·coach는 읽기만
  - `consumeMutationRateLimit` 재사용, `auditLogs` 기록(서버 트랜잭션 안에서)
- `firestore.rules`: `workerAvailability/{id}` 읽기는 로그인 사용자, **쓰기는 전면 차단**
  (서버 Admin SDK만). `clients`·`schedules`와 같은 패턴
- ⚠️ `firestore.indexes.json` 변경 없음(문서 id 직접 조회) — 인덱스 선배포 이슈 없음

**판정 순수 함수** `src/domain/schedule/workerAvailability.ts`

```ts
export function isWorkerAvailable(
  workerId: string, date: string, startTime: string, endTime: string,
  isOvernightEnd: boolean, month: MonthAvailability, weekly: WeeklyAvailability | undefined,
): { ok: true } | { ok: false; reason: "unavailable-day" | "unavailable-window" | "outside-weekly" };
```

⚠️ 자정 넘김 근무는 **두 날짜 모두** 판정해야 한다. `docs/errors.md`의 자정 분할 사고와 같은
계열의 실수다.

### 4.2 자동 배치 엔진

**새 순수 도메인 모듈** — 600줄 상한을 지키려 4파일로 나눈다.

> 2026-11(종합 분석 2-8): 아래 4파일과 AI 조정 2파일은 `src/domain/roster/`로 옮겼다(바우처·코치 위 층). `weekKey`는 `domain/shared/dateHelpers`에 있다.
> 2026-11-30(A1-008): 아래 타입의 `lockedScheduleIds`·`"locked"`·`conversions`·`removals`는 구현에 없다 — §3.2 "구현과 달라진 점".

| 파일 | 책임 |
| --- | --- |
| `src/domain/schedule/autoRosterTypes.ts` | 입출력 타입, 이유 코드 enum |
| `src/domain/schedule/autoRosterCandidates.ts` | 후보 생성 — 패턴 전개(`getPatternDates`) + 이력 템플릿(`extractAdjustmentTemplates`) |
| `src/domain/schedule/autoRosterConstraints.ts` | 제약 검사 **배열** — 겹침·일한도·주52h·가용성·배정 |
| `src/domain/schedule/autoRosterPlan.ts` | `buildAutoRosterPlan()` — 날짜 순 탐욕 배치 + 단계적 제안 |

```ts
export interface AutoRosterInput {
  year: number; month: number;
  patterns: Pattern[];
  existingSchedules: Schedule[];      // 이번 달 ±2일 (자정 분할 그룹 포함)
  workerAxisSchedules: Schedule[];    // 인력축 — 담당 밖 대상자의 근무 포함 (§4.3)
  historySchedules: Schedule[];
  clients: Client[]; workers: Worker[];
  monthAvailability: MonthAvailability;
  weeklyByWorker: Record<string, WeeklyAvailability>;
  holidaySet: Set<string>; monthHolidayNames: string[]; unitPrices: UnitPrice[];
  lockedScheduleIds: string[];
  options: {
    fillOrder: "expiring-first";      // 확정
    workerPolicy: "continuity";       // 확정
    budgetSafetyRatio: number;        // 기본 0.02 (§6 R4)
    weeklyLimitMinutes?: number;      // 기본 52*60
  };
}

export type SkipReason =
  | "overlap-worker" | "overlap-client" | "daily-limit" | "annual-limit"
  | "budget-exhausted" | "worker-unavailable" | "weekly-52h" | "locked" | "no-template";

export interface PlannedItem {
  write: ScheduleWriteInput;
  reason: string;                     // "패턴 유지" | "잔여 채움(서울시 소멸분)" | "○○ 대체"
  replacedWorkerId?: string;
}
export interface AutoRosterStage {
  additions: PlannedItem[];
  conversions: Array<{ scheduleId: string; toService: string; reason: string }>;
  removals: Array<{ scheduleId: string; reason: string }>;
  skipped: Array<{ date: string; clientId: string; reason: SkipReason }>;
  budgets: Array<{ clientId: string; kind: VoucherKind; before: number; after: number }>;
  weeklyWarnings: Array<{ workerId: string; weekKey: string; minutes: number }>;
}
export interface AutoRosterPlan { stage1: AutoRosterStage; stage2: AutoRosterStage | null; }
```

**알고리즘 — 날짜 순 탐욕 + 2단계**

`buildPatternBudgetPlan`의 "날짜 순 순회" 구조를 그대로 쓴다(패턴 우선 순회는 월말부터
부족해지는 사용자 기대와 어긋난다 — 그 파일 주석이 이미 설명한다).

1. **1단계(패턴 보존)**
   1. 활성 패턴을 날짜 순으로 전개
   2. 각 후보에 제약 배열을 순서대로 적용. 하나라도 실패하면 `skipped`에 이유와 함께 기록
   3. 인력 가용성 실패 시에만 **대체자 탐색** — `suggestWorkers()`로 후보를 뽑고
      `coachAutoRoster`의 우선순위를 본떠 정렬(그 주 부하 적은 순 → 이름순).
      "담당 연속성 우선"이라 **원래 담당자가 가능하면 절대 바꾸지 않는다**
   4. 남은 잔여를 **소멸분 먼저** 순서로 이력 템플릿에서 채운다
      (서울시·지역구·장기요양 → 복지부). `noHistory`면 `skipped: "no-template"`
   5. 초과분은 기존 3전략(`selfPay`/`reallocate`/`trim`) 그대로
2. **2단계(패턴 조정 포함)** — 1단계 후에도 **소멸 바우처 잔여가 4시간(또는 한도의 5%)
   이상**일 때만 만든다. 잠기지 않은 패턴 근무의 시간대·담당 인력 변경까지 후보에 넣는다.
   **1단계와 별도 결과**로 반환해 화면에서 나란히 비교하고 사용자가 고른다.
   임계치를 두는 이유: 30분짜리 잔여 때문에 패턴 5건을 흔드는 제안은 사람이 안 쓴다

**실행 위치**: 엔진은 **브라우저에서 도는 순수 함수**다(`buildVoucherFillPlan`과 같다).
달력이 패턴·이번 달 근무·대상자·공휴일·이력을 이미 로드하고 있어, 자동 생성이 추가로
가져오는 것은 **가용성 2건 + 인력축 조회(서버 캐시) 1회**뿐이다. 서버로 옮기면 같은
데이터를 서버가 다시 읽어야 해 읽기 예산만 늘어난다.

탐욕으로 충분한가 — **충분하다.** 실제 제약은 대상자별로 거의 독립적이고(공유되는 축은
인력 겹침·주 52h·가산 4h 캡뿐), 목표는 최적해가 아니라 "사람이 손볼 거리를 줄이는 초안"이다.
지역 탐색(local search)은 **넣지 않는다** — 결과가 비결정적으로 흔들려 검토 신뢰를 깎고,
`skipped` 이유를 사람이 읽고 판단하는 편이 실제로 더 빠르다.

### 4.3 인력축 조회 API (신설)

staff는 rules상 담당 ∪ 팀 대상자만 읽는다. 그래서 **담당 인력이 다른 사회복지사의 대상자에도
배정돼 있으면 그 근무를 못 본다** — 겹침·주 52h 판정이 틀린다(CLAUDE.md 남은 과제 #2).

- `src/app/api/schedules/by-workers/route.ts` + `src/server/routes/schedules/by-workers.ts`
- `by-clients.ts`를 그대로 본뜬다. **캐시는 이미 있는 것을 재사용한다** —
  `getOrComputeWorkerMonthSchedules(db, workerId, year, month, false)`
  (`/api/schedules/mine`이 쓰는 `reportCaches/workerMonth-{uid}-{YYYY-MM}`)
- ⚠️ **반환 필드를 줄인다.** `{date, workerId, startTime, endTime, isOvernightEnd, service, hours}`만.
  `clientId`·`clientName`을 빼야 담당 밖 대상자 명단이 새지 않는다. 겹침·주52h 판정에는
  이 필드만 있으면 된다
- 최대 인력 수 제한(예: 30) — `by-clients`의 30명 제한과 같은 이유

### 4.4 산출과 반영 — 시나리오 + **diff 반영**

⚠️ **현행 promote는 diff가 아니라 전체 교체다.** `useScenarioActions.ts:99-101`이
대상 대상자의 그 달 근무를 **전부 삭제한 뒤 스냅샷 전체를 저장**한다. 자동 생성 규모
(대상자 15명 × 월 ≈ 300건)에서 이것은:

- 바뀌지 않은 근무까지 문서 id가 새로 생기고 감사 로그가 2배로 쌓인다
- 삭제·저장이 각각 150건 청크로 쪼개져(`MAX_SCHEDULE_BATCH_SIZE`) **부분 실패**가 생긴다
- 영향 월의 `reportSources` 버전이 전부 올라가 캐시가 통째로 식는다

**대응**: `buildScenarioDiff`(이미 있다, 지금은 표시용)를 **쓰기 경로에 연결**한다.

```
promoteByDiff(diff):
  removed  → deleteSchedulesBatch(ids)
  changed  → saveSchedulesBatch(writes with id)   // 같은 문서 갱신
  added    → saveSchedulesBatch(writes without id)
```

바뀐 것만 쓴다. 청크 사이 실패는 "여기까지 반영됨"을 화면에 남기고 **재실행이 안전하도록**
멱등하게 만든다(`changed`·`added`는 id 기준이라 재실행해도 중복이 안 생긴다).
기존 시나리오 promote 동작은 그대로 두고 새 경로를 **추가**한다.

**범위 경계**: 자동 생성은 `schedules`(지원인력 근무)만 다룬다. `houseCoachShifts`(주거코치)와
`todos`(할 일)는 건드리지 않는다 — 시나리오가 원래 이 둘을 편집하지 못하게 막고 있고
(`docs/구동흐름도.md` §4), 주거코치는 이미 `coachAutoRoster`라는 별도 경로가 있다.

### 4.5 화면

| 화면 | 위치 |
| --- | --- |
| 인력 가용성 편집(달력 클릭 + 요일 상시) | `src/features/settings/components/WorkerAvailabilityPanel.tsx` |
| 자동 생성 실행·결과 검토(1안/2안 비교, 이유별 그룹) | `src/features/calendar/components/AutoRosterPanel.tsx` |
| 반영 | 기존 시나리오 패널에 "diff 반영" 추가 |

`VoucherAutoFillPanel.tsx`가 그대로 참고 모델이다(사이드 패널 + 대상자별 행 + 하단 요약).

---

## 5. 세 가지 안

세 안은 **§4 공통 기반을 전부 공유한다.** 차이는 LLM이 어디에 얼마나 들어가느냐뿐이다.

### A안 — 하이브리드 (배정은 코드, 자연어만 LLM)

§4 그대로 + LLM 2개 지점.

**LLM 지점 1: 자연어 개인 사정 파싱** (가치가 큰 쪽)

카톡·전화 메모를 붙여넣으면 구조화한다.
입력 예: `"김○○ 선생님 15일, 20일 병원이라 안 되고 셋째 주 화·목은 오후만 가능해요"`

| 파일 | 책임 | 네트워크 |
| --- | --- | --- |
| `src/domain/availability/parseSchema.ts` | 출력 스키마 + 검증 (순수) | 없음 |
| `src/domain/availability/relativeDate.ts` | "셋째 주 화요일" → 절대 날짜 (**코드가 계산**) | 없음 |
| `src/server/ai/geminiClient.ts` | Gemini REST 클라이언트, 서버 키 로드 | — |
| `src/server/routes/ai/parse-availability.ts` | 인가·레이트리밋·호출·검증·감사 | — |
| `src/app/api/ai/parse-availability/route.ts` | 6줄 어댑터 | — |

설계 원칙 넷:

1. **LLM은 날짜를 계산하지 않는다.** "셋째 주 화요일" 같은 **표현만** 추출하고, 절대 날짜
   변환은 `relativeDate.ts`가 한다. 산술을 코드로 미는 것이 정확도의 핵심이다
2. **이름은 LLM이 확정하지 않는다.** 후보 명단을 프롬프트에 주되, 동명이인·불확실은
   `unresolved`로 돌려받아 사람이 고른다
3. **원문 문장을 함께 돌려받는다**(`reason`에 보존) — 검토 화면이 "이 문장 → 이 날짜"를
   나란히 보여줘야 사람이 검증할 수 있다
4. **확인 없이는 한 건도 저장하지 않는다.** 파싱 결과는 전부 검토 화면을 거친다

기술 사항 (확인된 값):
- 2026-10-01 변경: SDK 추가 없이 Gemini REST, 모델 `gemini-3.5-flash-lite`
- **구조화 출력** — `generateContent`의 `responseMimeType: application/json`과
  `responseJsonSchema`로 출력 모양을 지정한다. 단일 STOP 응답의 JSON만 읽고 기존
  도메인 검증을 거친다. 원문 오류·키는 노출하지 않고 30초 타임아웃을 둔다.
- env `GEMINI_API_KEY` — **서버 전용**. `NEXT_PUBLIC_` 접두사 절대 금지.
  미설정이면 기능을 숨긴다(크래시 아님). `.env.example`에 추가
- 레이트리밋: 기존 `consumeScopedRateLimit` 재사용. 입력 길이 상한(예: 4,000자)
- **비용**: 무료 등급 지원 모델을 고정한다. 무료 프로젝트의 실제 할당량은 Google 설정을
  확인한다. 한도 초과 시 안내만 하고 재시도·다른 모델 전환은 하지 않는다. 유료 프로젝트
  키의 과금 여부는 서버에서 판별할 수 없다.
- **프라이버시 — 계획서에 명시하고 운영자가 판단해야 한다.** 붙여넣은 텍스트가 Google Gemini
  API로 나가고 무료 등급 입력은 제품 개선에 사용될 수 있다. 화면에 전송 안내를 표시하고
  불필요한 실명·건강 정보를 피하도록 안내한다. 대응 셋:
  ① 설정에서 기능 전체 off ② 전송 전 이름을 후보 id로 치환하는 옵션
  ③ 감사 로그에 "누가·언제·몇 자를 보냈는지"만 기록(본문 저장 안 함)

**LLM 지점 2: 제안 설명 생성** (선택)

`SkipReason` 코드를 한국어 요약으로. ⚠️ **LLM이 꺼져도 화면이 완전해야 한다** — 이유 코드는
정형 한국어 문구로 이미 읽히게 만들고, LLM은 그 위에 얹는 요약일 뿐이다.

**실패 시**: API 다운·타임아웃·거부·형식 오류 모두 "자동 해석 실패 — 직접 입력하세요"로
떨어지고 달력 클릭 입력으로 계속 진행된다. **자동 배치는 LLM과 무관하게 항상 동작한다.**

---

### B안 — 규칙 기반만 (LLM 없음)

§4 그대로, `src/server/ai/`·`/api/ai/` 없음. 개인 사정은 달력 클릭과 요일 상시 설정으로만
입력한다.

- 외부 API 비용 0원, 완전 재현 가능, 오프라인 동작, 프라이버시 이슈 없음
- 전량 `vitest`로 고정 가능 — 이 저장소의 검증 방식과 가장 잘 맞는다
- 대신 카톡 문장을 사람이 **손으로 옮겨야** 한다. 인력 20명 × 월 2~3건이면
  매달 40~60번의 클릭 입력이다
- **A안과 B안의 차이는 파일 5개와 라우트 1개뿐이다.** B안으로 출시한 뒤 A안을 얹는 것이
  가능하고, 그 반대도 손실이 없다

---

### C안 — LLM이 근무표 초안을 직접 작성

LLM에 대상자·한도·사용량·패턴·인력·가용성·공휴일을 주고 근무 목록을 받은 뒤,
`checkWorkerOverlap`·`calcWork`·`computeVouchers`로 **전량 재검증**한다.

솔직한 평가:

- **컨텍스트**: 대상자 15명 월 ≈300건 + 한도·패턴·가용성 ≈ 3~5만 토큰. 1M 컨텍스트에는
  들어간다. 센터 전체(130명·900건)면 15~25만 토큰 — 들어가지만 호출당 $1 이상이 된다
- **샤딩이 안 된다**: 인력 겹침·주 52h·가산 4h/일 캡은 **대상자를 가로지르는** 제약이다.
  대상자별로 쪼개면 이 제약들이 깨지고, 합쳐서 재검증할 때 대량 거절이 난다
- **품질**: 하드 수치 상한이 걸린 배정 문제는 LLM의 약한 영역이다. 재검증 단계에서
  상당 비율이 거절될 것으로 봐야 하고, 그만큼 사람의 검토 부담이 늘어난다
- **비결정성**: 같은 입력에 다른 결과가 나온다. 사회복지사가 "다시 눌렀더니 딴 게 나왔다"를
  겪는다. 근무표는 **매달 조금씩만 달라져야** 신뢰를 얻는 산출물이라 이게 특히 아프다
- **비용·지연**: 월 1회 생성 기준 호출당 $0.5~1.5, 응답 수십 초
- **그래도 나은 지점 — 공정하게**: ① 패턴도 이력도 없는 **신규 대상자**(§3.3 한계가 정확히
  여기다) ② 데이터로 인코딩되지 않은 암묵적 선호 ③ 트레이드오프 설명

**결론**: C안은 단독 안으로 권하지 않는다. 다만 **"이력 없는 대상자만 LLM이 초안"**은
A안의 확장으로 나중에 유효하다.

---

### 권장

**B안으로 만들고, A안의 파싱을 곧바로 얹는다.**

이유는 셋이다.
1. 사용자가 요청한 "최소 수정·최대 소진"은 **산술 문제**고, 그 계산 로직이 이미 이 저장소에
   전부 있다. LLM을 넣을 자리가 아니다
2. 사용자가 원한 "자유 텍스트 붙여넣기"는 정확히 LLM이 강한 자리다. 그 부분만 얹으면 된다
3. A와 B의 차이가 파일 5개뿐이라 **순서를 이렇게 잡아도 잃는 게 없다.** 자동 배치가 먼저
   돌아가는 것을 확인한 뒤 파싱을 붙이는 편이 디버깅이 훨씬 쉽다

---

## 6. 확인된 위험과 대응

| # | 위험 | 근거 | 대응 |
| --- | --- | --- | --- |
| R1 | **promote가 전체 교체** | `useScenarioActions.ts:99-101` | §4.4 diff 반영 경로 신설 |
| R2 | **시나리오 문서 상한** — `MAX_SNAPSHOT_ITEMS=1000`, 직렬화 800KB | `server/routes/schedule-scenarios.ts:23-25` | 센터 전체 월(≈900건)이 상한에 닿는다. 자동 생성은 **선택한 대상자 범위**로 제한하고, 초과 시 명확히 거절·안내 |
| R3 | **배치 부분 실패** — 150건 청크로 나뉜 각 POST가 독립 트랜잭션 | `MAX_SCHEDULE_BATCH_SIZE=150`, `docs/errors.md` 2026-08-09 | 진행률 표시 + 멱등 재실행. 항목당 2 writes + 형제 재배분 2 writes를 감안해 상한을 넘지 않게 사전 계산 |
| R4 | **미리보기 배정이 서버 실제값과 어긋남** — 가산 4h/일 캡을 서버가 재배분 | `patternBudgetPlan.ts:13-15` 주석 | **100% 소진을 목표로 하지 않는다.** `budgetSafetyRatio`(기본 2%) 여유를 남긴다. 이걸 안 하면 자동 생성이 체계적으로 배정 초과를 만든다 |
| R5 | **서버에 월 배정 하드 가드가 없다** | CLAUDE.md 남은 과제 #1 | 자동 생성은 초과를 만들 수 있는 경로다. 최소한 **반영 후 초과 대상자를 경고로 표시**한다. 서버 가드 자체는 이번 범위 밖 |
| R6 | **staff가 인력축을 못 읽음** | `docs/errors.md` 2026-08-12(rules `get()` 20회 예산), 남은 과제 #2 | §4.3 API 신설. 반환 필드를 줄여 대상자 명단 노출 차단 |
| R7 | **읽기 예산** — 저장 경로 검증 조회가 이미 일일 총합의 ≈40% | CLAUDE.md 읽기 예산 | 가용성은 월 1문서, 상시 프로필은 기존 디렉터리에 얹어 **추가 읽기 ≈1건**. 반영 시 쓰기는 diff만. 구현 후 `npm run measure:read-budget`로 게이트 |
| R8 | **아무도 안 쓰게 되는 실패** | — | ① 이유 없는 `skipped`는 신뢰를 잃는다 → 항목마다 이유 문자열 필수 ② 확정 근무를 덮으면 두 번 안 쓴다 → 잠금(§3.2-3) ③ 검토가 오래 걸리면 손으로 하는 게 빠르다 → 1안/2안을 **건수와 이유별로 접어서** 보여준다 |

---

## 7. 단계별 이행

각 단계가 **독립적으로 가치를 준다** — 중간에 멈춰도 손해가 없게 나눴다.

| 단계 | 내용 | 사용자가 얻는 것 |
| --- | --- | --- |
| 1 ✅ | 인력 가용성 + **대상자 이용 가능 시간대** + `/api/worker-availability` + rules + 편집 화면 | 개인 사정과 이용 가능 시간대를 앱에 기록 |
| 2 ✅ | `/api/schedules/by-workers` (인력축 조회) | 겹침·주52h 미리보기가 staff에게도 정확해진다 (남은 과제 #2 해소) |
| 3 ✅ | `autoRoster*` 엔진 + 1안·2안 + `AutoRosterPanel` (시나리오 산출) | **버튼 하나로 초안** — 이 계획의 핵심 |
| 4 ✅ | diff 반영 경로 | 반영이 안전·저렴해진다 |
| 5 ✅ | 2안(패턴 밖 근거 + 인력 대체) | 3단계에 함께 넣었다 |
| 6 ✅ | (A안) 자연어 파싱 `/api/ai/parse-availability` | 카톡 붙여넣기 |

단계 3까지가 최소 유용 범위다.

---

## 8. 검증

### 단위 (`npm test` — 에뮬레이터 불필요)

도메인 파일 옆에 `*.test.ts`를 둔다(저장소 관례).

- `workerAvailability.test.ts` — 종일/시간대/요일 상시, **자정 넘김이 두 날짜 모두 걸리는지**
- `relativeDate.test.ts` — "셋째 주 화요일", 월 경계, 5주차 없는 달
- `autoRosterPlan.test.ts` — 고정 입력 → 고정 출력(결정성), 있는 근무 자리 다시 만들지 않음(잠금은 보류 — §3.2),
  소멸분 우선 순서, 담당 연속성(가능하면 대체 안 함), 주 52h 초과 거절,
  안전 여유가 배정 초과를 막는지, `noHistory` 대상자가 `skipped`로 나오는지
- `parseSchema.test.ts` — 고정 fixture로 검증기만(네트워크 없음). 라우트는 클라이언트 mock

### 경계·회귀

- `npm run lint` (경고 0) · `npx tsc --noEmit`
- `src/architecture/architecture-boundaries.test.ts` — 신규 파일 600줄 상한,
  `domain/`에 React·Firebase·`@/utils`·`@/app` import 금지,
  `server/`에 `@/features`·`@/components` 금지, 1행 경로 주석 일치, 순환 참조 0
- `npm run build` · `npm run smoke:http` · `git diff --check`
- **`npm run measure:read-budget`** — R7. 경보 35,000 / 실패 50,000

### 에뮬레이터 (CI `emulator` job)

- `tests/firestore/firestore.rules.test.ts`에 `workerAvailability` 추가 —
  ⚠️ **청크가 가득 찬 상태로** 테스트할 것(`docs/errors.md` 2026-08-12: 대상자 2명으로 쓴
  테스트는 통과하고 운영만 깨진다)
- `npm run test:integration` — diff 반영 경로의 부분 실패·재실행 멱등성
- `npm run test:e2e:emulator` — staff 계정으로 가용성 입력 → 자동 생성 → 시나리오 검토 → 반영

### 손으로 확인

`npm run dev`로 실제 화면에서: 인력 가용성 입력 → 자동 생성 → 1안 결과의 `skipped` 이유가
읽을 만한지 → 시나리오 달력에서 수정 → diff 반영 → 바우처 현황 표의 잔여가 기대와 맞는지.

### 품질 측정 — 이 기능이 쓸 만한지 판단하는 유일한 방법

단위 테스트는 "규칙을 어기지 않는다"만 보증한다. **좋은 근무표인지는 증명하지 못한다.**

그래서 **과거 달로 되돌려 맞춰본다**: 이미 사회복지사가 손으로 만든 지난 달을 골라, 그 달의
패턴·한도·이력과 (사후에 입력한) 그 달 가용성을 넣고 엔진을 돌린 뒤 실제 근무표와 비교한다.

- 지표: 일치 건수 / 자동이 놓친 건수 / 자동만 만든 건수 / 바우처 소진율 차이
- 합격선은 "일치율 X%"가 아니라 **"사회복지사가 손볼 거리가 손으로 짜는 것보다 적은가"**다
- 어긋난 건들이 §3.3에서 뺀 정보(대상자 시간대·매칭 제약·이동 시간) 때문인지 확인하면,
  다음에 무엇을 넣을지가 데이터로 정해진다

단계 3 완료 직후, 사용자에게 배포하기 **전에** 이 대조를 한 번 돌린다.

### 문서 갱신 (이 저장소의 관례)

`CLAUDE.md`(컬렉션·API 표·읽기 예산), `docs/module-index.md`, `docs/구동흐름도.md`(새 흐름
§7), `docs/changelog.md`. 남은 과제 #2를 해소했으면 그 항목을 지운다.

