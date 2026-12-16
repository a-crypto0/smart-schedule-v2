// scripts/lib/readBudgetModel.ts
// measure:read-budget의 순수 계산 — Spark 무료 한도의 **일일 읽기·쓰기·삭제** 모델(평균일·월초 피크일)과 측정 계획.
//
// 왜 다시 짰나(종합분석 B4-002 · B4-003 · A7-014):
//  - 쓰기 한도(20,000/일)를 어디서도 모델링하지 않았다. 월 단위 일괄 입력 한 번이 그 대부분을 쓴다.
//  - 저장을 "근무 1건당 30읽기 × 월 근무/20"으로 잡아 실제(브라우저 검증 + 서버 ≈20 + 저장자 달력 재계산 ≈50)와 달랐고,
//    세션 항목이 2026-08 구성 그대로였다(관리자 홈 대상자 150건, 지원인력의 clients 직접 읽기 등).
//  - 평균일만 봐서 월초 피크일(한 조작이 수만 건)을 담지 못했다.
//  - 측정 자체가 가드 없이 문서 수천 건을 받았다(→ `measurement-guard.js`).
// 상수는 항목마다 출처(코드 위치)를 적고, 운영 데이터가 없어 고른 값은 `estimate: true`로 표시해 출력에 "(추정)"이 붙는다.
// 저장 1건의 서버 읽기는 `measure:schedule-api` 모델(`schedule-api-load-core.js`)로 계산하고(따로 적지 않는다),
// 일괄 작업은 화면 안내와 같은 `domain/schedule/bulkOperationCost.ts`를 쓴다 — 둘이 어긋나면 readBudgetModel.test.ts가 깨진다.
//
// 2026-12 고침(설계 D7-02 — `docs/설계-체계/08-성능-읽기지도.md` '평균일 다시 세기'): 빠진 몫(rules `get()`·요청마다 점검 표시·관리 화면·
// 급여·자부담 미스·현황 이월 부분 미스·사회복지사 신호 다시 걸기와 월말)을 넣고, 크게 세던 항(두 번째 세션·관리자 현황·주거코치 레이어·
// 월초 일괄의 대상 달 검증과 저장자 재요청)을 고쳤다. 실측은 계측기(`readMeter` — 설계 D7-03)가 오면 가정을 바꾼다.
import {
  CLIENT_MONTH_CACHE_HIT_READS,
  clientMonthCacheMissReads,
  estimateBulkSaveCost,
  estimateBulkValidationReads,
  queryReads,
  type BulkOperationKind,
} from "@/domain/schedule/bulkOperationCost";
import { RULES_CHECKED_IN_CHUNK_SIZE } from "@/domain/shared/inQueryChunk";
import { MAX_FULL_RECOMPUTES_PER_REQUEST } from "@/server/cache/monthlyUsageCache";
import loadCoreModule from "../schedule-api-load-core.js";
import guardModule from "../measurement-guard.js";

type SaveWindow = { worker: { schedules: number; coachShifts: number } | null; clientSchedules: number };
const loadCore = loadCoreModule as unknown as {
  SINGLE_SAVE_FIXED_READS: number;
  SINGLE_SAVE_FIXED_READ_ITEMS: { dateLocks: number; clientMonthCache: number; clientMonthGates: number };
  SINGLE_SAVE_READ_P95_LIMIT: number;
  singleSaveReads: (save: SaveWindow) => number;
};
const guard = guardModule as unknown as {
  countQueryReads: (matched: number) => number;
};

/** 이 모델을 마지막으로 코드와 맞춘 날 — 출력 첫 줄에 찍는다. 세션 구성·저장 경로를 바꾸면 함께 고친다. */
export const MODEL_UPDATED_AT = "2026-12-16";

/** Spark 무료 한도(하루, 태평양 자정 기준). 삭제는 쓰기와 따로 센다. */
export const FREE_TIER_DAILY = { reads: 50_000, writes: 20_000, deletes: 20_000 } as const;
/** 경보선 — 한도를 안 넘어도 여유가 없으면 실패로 다룬다(하루 편차·재연결 여지). 읽기 35,000은 종전 값. */
const DAILY_WARN_RATIO = 0.7;

type Role = "admin" | "staff" | "worker" | "coach";

/** 모델의 한 줄 — 무엇을, 몇 건, 어디서 읽는지. `estimate`면 운영 데이터 없이 고른 값이다. */
interface ModelItem {
  label: string;
  count: number;
  source: string;
  estimate?: boolean;
}

/** count()로 잰 운영 규모(측정 1단계). */
export interface BudgetBaselines {
  year: number;
  month: number;
  daysInMonth: number;
  activeClients: number;
  /** 활성 지원인력 수(역할 worker). */
  activeWorkers: number;
  /** 그 달 ±1일 조직 전체 근무 — 달력·저장 경로가 보는 범위. */
  monthSchedules: number;
  monthTodos: number;
  monthCoachShifts: number;
  activePatterns: number;
  /** 그 해 단가표 문서(`subscribeUnitPricesByYear` — 현황 패널·관리 개요·일괄 패널). */
  unitPriceDocs: number;
  /** 그 해 공휴일 원본 문서(`subscribeHolidaysByYear` — 관리 개요). */
  holidayDocs: number;
  /** 사회복지사 1명이 보는 대상자(담당 ∪ 팀). 기본은 추정 15, `--detail --yes`면 담당 p95를 잰다. */
  staffVisibleClients: number;
  staffVisibleMeasured: boolean;
  /** 지원인력 1명의 담당 대상자. */
  workerAssignedClients: number;
}

export interface Headcount {
  admins: number;
  staff: number;
  coaches: number;
  workers: number;
}

/** 운영 데이터가 없어 고른 값 — 전부 인자로 바꿀 수 있다(출력에 "(추정)"). */
export interface BudgetAssumptions {
  /** 1인당 하루 콜드 세션(30분 넘게 끊기면 리스너가 재과금된다). */
  sessionsPerDay: number;
  /** 관리자·사회복지사가 한 세션에 근무표에서 펼치는 대상자. */
  clientsPerView: number;
  /** 하루 근무 단건 저장(근무 창·끌어 옮기기). B4 중간 추정 60. */
  singleSavesPerDay: number;
  /** 단건 저장 중 사회복지사 몫 — 사회복지사 검증 조회는 스코프 전체를 읽어 관리자보다 비싸다. */
  staffSaveShare: number;
  /** 저장된 대상자를 같은 때 보고 있는 다른 사람 — 신호를 받아 캐시 히트로 다시 받는다. */
  otherViewersPerSave: number;
  /** 평균일의 일괄 작업(지난달 복사·패턴 적용) — 월 7회 ÷ 영업일 20. */
  bulkOpsPerDay: number;
  /** 평균일 일괄 작업 1회의 대상자 — 사회복지사 담당 규모. */
  bulkClientsPerOp: number;
  /** 할 일·대상자·패턴·근태 등 근무 밖 관리 저장(문서 1 + 감사 1). */
  otherMutationsPerDay: number;
  /** 정상 가입 — 피크일에는 일일 상한(100건)까지 찬다고 본다. */
  signupsPerDay: number;
  /**
   * 월초 일괄 입력의 묶음 크기 — 달력이 by-clients를 30명씩 받는다. 청크가 대상자 묶음별로 나가면 쓰기 상한과는 무관하지만(3-4 3-a), 대상자가
   * 서로 얽혀 묶음을 나눌 수 없는 센터는 날짜순으로 나가 ≈50명부터 청크가 쓰기 상한(480)에 걸린다 — 그래서 30명.
   */
  peakGroupSize: number;
  /** 월초 한 달치 중 지난달 복사 몫(나머지는 패턴 적용). */
  peakCopyShare: number;
  /** 관리자 세션마다 여는 큰 관리 화면(대상자·반복 패턴·주거코치 근무표·계정·변경 이력). */
  adminScreensPerSession: number;
  /** 급여·자부담 화면을 여는 하루 횟수 — 이번 달로 열려 근무를 저장한 날에는 거의 늘 미스다. */
  reportOpensPerDay: number;
  /** 지난 달 근무가 바뀌어 현황 이월 캐시가 그 대상자만 다시 읽는 하루 대상자 수(부분 미스 — `monthlyUsageCache`). */
  carryoverMissClientsPerDay: number;
  /** 주거코치가 근무표의 주거코치 레이어를 켜는 세션 비율 — 레이어는 기본 꺼짐(`useCalendarFilters`). */
  coachLayerShare: number;
  /** `measure:schedule-api` JSON_SUMMARY의 `estimates.general.p95` — 주면 서버 저장 읽기를 실측으로 바꾼다. */
  saveServerReads?: number;
}

export const DEFAULT_ASSUMPTIONS: BudgetAssumptions = {
  sessionsPerDay: 2,
  clientsPerView: 15,
  singleSavesPerDay: 60,
  staffSaveShare: 0.7,
  otherViewersPerSave: 1,
  bulkOpsPerDay: 0.35,
  bulkClientsPerOp: 15,
  otherMutationsPerDay: 20,
  signupsPerDay: 2,
  peakGroupSize: 30,
  peakCopyShare: 0.5,
  adminScreensPerSession: 1.5,
  reportOpensPerDay: 0.3,
  carryoverMissClientsPerDay: 20,
  coachLayerShare: 0.5,
};

/** 가정을 바꾸는 인자 이름 — `--sessions`·`--clients-per-view`는 예전 이름 그대로다. */
export const ASSUMPTION_FLAGS: Record<keyof BudgetAssumptions, string> = {
  sessionsPerDay: "sessions",
  clientsPerView: "clients-per-view",
  singleSavesPerDay: "saves-per-day",
  staffSaveShare: "staff-save-share",
  otherViewersPerSave: "other-viewers",
  bulkOpsPerDay: "bulk-per-day",
  bulkClientsPerOp: "bulk-clients",
  otherMutationsPerDay: "other-mutations",
  signupsPerDay: "signups-per-day",
  peakGroupSize: "peak-group",
  peakCopyShare: "peak-copy-share",
  adminScreensPerSession: "admin-screens",
  reportOpensPerDay: "report-opens",
  carryoverMissClientsPerDay: "carryover-miss-clients",
  coachLayerShare: "coach-layer",
  saveServerReads: "save-server-reads",
};

/** `DEFAULT_ASSUMPTIONS`의 근거 — 출력과 문서에 같이 낸다. */
const ASSUMPTION_NOTES: Record<keyof BudgetAssumptions, string> = {
  sessionsPerDay: "B4 §2 전제(측정 기본 인자)",
  clientsPerView: "사회복지사 담당 규모(B4 §2: 담당 15, 가시 15~40)",
  singleSavesPerDay: "B4 §1.1 중간 추정 — 운영 데이터 없음(±40%)",
  staffSaveShare: "근무표는 주로 사회복지사가 짠다 — 운영 데이터 없음",
  otherViewersPerSave: "같은 대상자를 함께 보는 관리자·사회복지사 — 운영 데이터 없음",
  bulkOpsPerDay: "B4 §1.1 '일괄 월 7회' ÷ 영업일 20 — 운영 데이터 없음",
  bulkClientsPerOp: "사회복지사 담당 15명",
  otherMutationsPerDay: "할 일·대상자·패턴 저장 — 운영 데이터 없음",
  signupsPerDay: "정상 가입 — 운영 데이터 없음",
  peakGroupSize: "달력이 by-clients로 받는 30명 단위 — 대상자가 서로 얽힌 센터는 날짜순 청크라 ≈50명부터 쓰기 상한(480)",
  peakCopyShare: "월초 한 달치 중 지난달 복사 몫 — 운영 데이터 없음",
  adminScreensPerSession: "관리자 세션마다 큰 관리 화면 — 운영 데이터 없음(D7-02)",
  reportOpensPerDay: "급여·자부담 화면 여는 하루 횟수 — 운영 데이터 없음(D7-02)",
  carryoverMissClientsPerDay: "지난 달 근무를 고친 대상자 — 월초에 몰린다, 운영 데이터 없음(D7-02)",
  coachLayerShare: "주거코치 레이어를 켜는 세션 비율(기본 꺼짐) — 운영 데이터 없음(D7-02)",
  saveServerReads: "measure:schedule-api 실측 p95(주지 않으면 모델값)",
};

/** 현황 이월 캐시 히트 — API users 1 + 공휴일 게이트 2 + (창의 달마다 조직 게이트 1 + 캐시 1). 창은 전년 12월~전월. */
export function monthlyUsageHitReads(month: number): number {
  return 1 + 2 + 2 * month;
}

function perClientMonth(b: BudgetBaselines): number {
  return b.activeClients > 0 ? b.monthSchedules / b.activeClients : 0;
}

function perWorkerMonth(b: BudgetBaselines): number {
  return b.activeWorkers > 0 ? b.monthSchedules / b.activeWorkers : perClientMonth(b);
}

function perClientTodos(b: BudgetBaselines): number {
  return b.activeClients > 0 ? b.monthTodos / b.activeClients : 0;
}

function daysWithPadding(b: BudgetBaselines): number {
  return b.daysInMonth + 2;
}

/**
 * 지원인력 월 캐시(`/api/schedules/mine`) 미스가 히트보다 더 읽는 몫 — 그 근무자의 월 ±1일 근무
 * (`reportCache.computeWorkerMonthSchedules`). 저장은 그 근무자의 `schedulesWorker-{uid}-{YYYY-MM}` 게이트를 올리므로
 * 근무자가 다음에 달력을 열면 미스다(히트 몫은 세션에 이미 있다). 대상자-월 미스의 근무 몫과 같은 식이다.
 */
export function workerMonthMissExtraReads(b: BudgetBaselines): number {
  return clientMonthCacheMissReads(perWorkerMonth(b), b.daysInMonth) - CLIENT_MONTH_CACHE_HIT_READS;
}

const sum = (items: ModelItem[]) => items.reduce((total, item) => total + item.count, 0);

/**
 * rules `get()` — Firebase는 규칙이 읽는 문서를 과금한다(`firestore.rules`). 브라우저 쿼리·리스너마다 사용자 문서 1(`isActiveUser`·역할 판정),
 * 사회복지사·지원인력의 `clientId in …`은 값마다 대상자 문서 1(`assignedToClient`·`clientTeamVisible`)을 더 읽는다 — 청크 하나(9명) = 1 + 9.
 * 리스너는 걸 때와 결과가 바뀔 때마다 다시 평가한다(바뀔 때 몫은 평균일의 '리스너 증폭'). 쿼리 수는 세션의 화면 구독을 센 추정이다.
 */
const RULES_SESSION_QUERIES: Record<Role, number> = { admin: 26, staff: 20, worker: 6, coach: 5 };
/** 사회복지사 세션의 `clientId in` 쿼리 묶음 — 홈 신호·홈 할 일·근무표 신호(다시 걸기)·근무표 할 일·담당 패턴. */
const STAFF_IN_QUERY_GROUPS = 5;
/** 지원인력 세션의 `clientId in` 쿼리 묶음 — 홈 할 일·근무표 할 일(공개 체크된 것, B5-013). */
const WORKER_IN_QUERY_GROUPS = 2;

/** 세션 1회의 rules `get()` — 쿼리마다 사용자 문서 1 + `in` 값마다 대상자 1. */
export function rulesGetReads(role: Role, b: BudgetBaselines): number {
  const staffClients = Math.min(b.staffVisibleClients, b.activeClients);
  const inValues = role === "staff" ? STAFF_IN_QUERY_GROUPS * staffClients
    : role === "worker" ? WORKER_IN_QUERY_GROUPS * Math.max(1, b.workerAssignedClients)
    : 0;
  return RULES_SESSION_QUERIES[role] + inValues;
}

/**
 * 요청마다 점검 표시 1 — `requireActiveUser`가 사용자 문서 다음에 `systemOperations/data-reset`을 읽는다(인스턴스 캐시 10초,
 * `src/server/firebase/admin.ts`). 데이터 초기화 중 쓰기를 막는 안전장치라 줄이지 않는다. 값은 세션의 서버 API 요청 수다.
 */
const MAINTENANCE_FLAG_SOURCE = "server/firebase/admin.ts requireActiveUser — systemOperations/data-reset";

/**
 * 사회복지사 홈의 오늘~7일이 다음 달로 넘어가는 날(월말 7일)의 몫 — 다음 달 대상자-월을 더 받는다(신호는 같은 문서).
 * 한 달 평균으로 펴서 센다(7 / 그 달 날수).
 */
function staffMonthEndReads(staffClients: number, b: BudgetBaselines): number {
  return Math.round(staffClients * (CLIENT_MONTH_CACHE_HIT_READS + 1) * 7 / b.daysInMonth);
}

/**
 * 역할별 콜드 세션 1회(로그인 → 홈 → 근무표 → 관리 화면 1곳)의 읽기.
 * 대상자를 고르기 전에는 근무를 읽지 않으므로 근무 몫은 `clientsPerView`(펼친 대상자)에 비례한다.
 * 관리자가 여는 큰 관리 화면은 평균일의 따로 한 줄이다(`adminScreenReads`). 두 번째 세션부터 줄어드는 몫은 `repeatSessionSavings`.
 */
export function sessionReadItems(role: Role, b: BudgetBaselines, a: BudgetAssumptions): ModelItem[] {
  const viewed = Math.min(a.clientsPerView, b.activeClients);
  const staffClients = Math.min(b.staffVisibleClients, b.activeClients);
  const dayShare = 1 / daysWithPadding(b);
  const login: ModelItem = { label: "로그인 사용자 문서", count: 1, source: "lib/auth-context.tsx login()" };
  const reference: ModelItem = {
    label: "참조 문서(공휴일 색인 2 · 인력 디렉터리 1 · 근무 코드 1)",
    count: 4,
    source: "features/calendar/components/useCalendarData.ts",
  };
  const rules: ModelItem = {
    label: `rules get() — 쿼리 ${RULES_SESSION_QUERIES[role]}건의 사용자 문서${role === "staff" || role === "worker" ? " + clientId in 값마다 대상자" : ""}`,
    count: rulesGetReads(role, b),
    source: "firestore.rules isActiveUser·assignedToClient (D7-02)",
    estimate: true,
  };
  const maintenance = (requests: number): ModelItem => ({
    label: `API 요청 ${requests}건의 점검 표시`,
    count: requests,
    source: MAINTENANCE_FLAG_SOURCE,
  });
  const usageHit = monthlyUsageHitReads(b.month);
  const scenarios: ModelItem = {
    label: "근무표 시나리오 목록(그 달)",
    count: 2,
    source: "features/calendar/components/useScenarioEditor.ts subscribeScenariosByMonth",
    estimate: true,
  };
  // 근무 창을 열고 인력을 고르면 그 달의 근무 불가를 한 번 받는다(탭 메모리 10분 — 세션에 한 달로 본다). 키가 있으면 인력 디렉터리 +1은 세지 않는다.
  const availabilityPeek: ModelItem = {
    label: "근무 창 근무 불가 알림 /api/worker-availability(사용자 문서·상시·그 달)",
    count: 3,
    source: "features/calendar/modals/useWorkerUnavailability.ts peekWorkerAvailability(탭 메모리 10분)",
    estimate: true,
  };
  switch (role) {
    case "admin": {
      const byClientsRequests = Math.ceil(viewed / 30);
      // 현황 패널은 관리자에게 기본으로 닫혀 있다(useCalendarPreferences — staff만 기본 열림) — 이월 히트·현황 단가표를 세지 않는다.
      return [
        login,
        { label: "홈 대상자 요약 directories/clients", count: 1, source: "client.service subscribeDashboardClientsForUser (A6-084)" },
        { label: "홈 오늘 근무(센터 전체)", count: Math.round(b.monthSchedules * dayShare), source: "useDashboardOverview — 관리자는 오늘만" },
        { label: "홈 오늘 할 일", count: Math.round(b.monthTodos * dayShare), source: "useDashboardOverview" },
        { label: "홈 가입 승인 대기(앞 4명)", count: 4, source: "subscribePendingApprovalSummary limit(4) (A6-022)", estimate: true },
        { label: "근무표 활성 대상자 전체", count: b.activeClients, source: "subscribeClientsForUser → subscribeClients" },
        reference,
        { label: "근무표 활성 패턴 전체", count: b.activePatterns, source: "subscribeActivePatterns" },
        {
          label: `근무표 대상자 ${viewed}명(신호 1 + 대상자-월 캐시 히트 ${CLIENT_MONTH_CACHE_HIT_READS})`,
          count: viewed * (1 + CLIENT_MONTH_CACHE_HIT_READS) + byClientsRequests,
          source: "client-month-schedules.service · /api/schedules/by-clients",
        },
        { label: `근무표 할 일(${viewed}명)`, count: Math.round(perClientTodos(b) * viewed), source: "subscribeTodosByMonthForUser" },
        scenarios,
        availabilityPeek,
        { label: "관리 개요 집계(계정 2 · 대상자 2 · 패턴 2) + 대기 4", count: 10, source: "countUsers·countClients·패턴 집계 (A6-052)" },
        {
          label: "관리 개요 올해 공휴일 · 단가표 · 이달 시급 1",
          count: b.holidayDocs + b.unitPriceDocs + 1,
          source: "SettingsOverview subscribeHolidaysByYear·subscribeUnitPricesByYear·subscribeMonthlyRate",
        },
        rules,
        maintenance(byClientsRequests + 1),
      ];
    }
    case "staff": {
      const byClientsRequests = Math.ceil(staffClients / 30);
      // 현황 패널(ManagerSummaryPanel)은 열릴 때 그 해 단가표를 구독한다 — 사회복지사는 데스크톱에서 기본으로 열린다(useCalendarPreferences).
      return [
        login,
        { label: `홈 대상자(담당 ∪ 팀 ${staffClients}명)`, count: staffClients, source: "subscribeScopedClients", estimate: !b.staffVisibleMeasured },
        { label: "홈 인력 디렉터리", count: 1, source: "useDashboardOverview subscribeWorkers" },
        // 오늘 기준 잔액(설계 D6-11) — 지난 달 사용량·단가표는 아래 현황 몫을 같은 탭에서 나눠 쓴다(먼저 받는 쪽이 낸다).
        { label: "홈 오늘 기준 잔액 공휴일 색인", count: 1, source: "useVoucherBalances subscribeCalendarHolidays(1월만 2)" },
        {
          label: "홈 1일~7일 뒤 근무(신호 · 캐시 히트 · 서버 인가)",
          count: staffClients * (1 + CLIENT_MONTH_CACHE_HIT_READS + 1) + byClientsRequests,
          source: "subscribeClientRangeSchedules · by-clients authorizeClients",
        },
        {
          label: "홈 월말 다음 달(오늘~7일이 넘어가는 7일을 한 달로 편 몫)",
          count: staffMonthEndReads(staffClients, b),
          source: "subscribeClientRangeSchedules — 두 달 대상자-월",
          estimate: true,
        },
        { label: "홈 오늘 할 일", count: queryReads(perClientTodos(b) * staffClients * dayShare), source: "subscribeTodosByDateRangeForUser" },
        {
          label: "할 일 빈 청크 최소 읽기(결과 0건도 1)",
          count: Math.ceil(staffClients / RULES_CHECKED_IN_CHUNK_SIZE),
          source: "services/firestore-chunks.ts subscribeInChunks",
          estimate: true,
        },
        reference,
        {
          label: "근무표 신호 다시 걸기(홈과 다른 청크 — 결과 전부 과금)",
          count: staffClients,
          source: "useCalendarData → client-month-schedules.service subscribeInChunks",
          estimate: true,
        },
        { label: "근무표 담당 패턴", count: Math.round(b.activePatterns * staffClients / Math.max(1, b.activeClients)), source: "subscribeActivePatterns(staff)" },
        { label: `근무표 할 일(${viewed}명)`, count: Math.round(perClientTodos(b) * viewed), source: "subscribeTodosByMonthForUser" },
        scenarios,
        availabilityPeek,
        { label: "현황 이월 캐시 히트 + 가시 대상자(홈 잔액과 나눠 씀)", count: usageHit + staffClients, source: "routes/reports/monthly-usage.ts readStaffVisibleClientIds — useHistoricalUsage 같은 탭 저장 키" },
        { label: "현황 패널 단가표(홈 잔액과 나눠 씀)", count: b.unitPriceDocs, source: "useUnitPricesByYear subscribeSharedUnitPricesByYear(탭 안 한 리스너)" },
        rules,
        maintenance(byClientsRequests + 2),
      ];
    }
    case "worker": {
      const assigned = Math.max(1, b.workerAssignedClients);
      return [
        login,
        { label: "담당 대상자 요약 /api/clients/mine", count: 1 + assigned, source: "routes/clients/mine.ts (B5-011, 탭 메모리 10분)" },
        { label: "홈 본인 근무 오늘~7일", count: queryReads(perWorkerMonth(b) * 8 / b.daysInMonth), source: "subscribeSchedulesByDateRangeForUser(workerId)" },
        { label: "홈·근무표 할 일(공개 체크된 것)", count: 2, source: "todo.service visibleToWorkers (B5-013)", estimate: true },
        { label: "근무표 공휴일 색인(전년·올해)", count: 2, source: "features/calendar/components/useCalendarData.ts subscribeCalendarHolidays" },
        {
          label: `근무표 /api/schedules/mine 히트(users 1 · 버전 3 · 캐시 1 · 담당 대상자 ${assigned})`,
          count: 5 + queryReads(assigned),
          source: "routes/schedules/mine.ts(담당 대상자 조회) · reportCache workerMonth",
        },
        rules,
        maintenance(2),
      ];
    }
    case "coach":
      return [
        login,
        { label: "홈 오늘 내 주거코치 근무", count: 2, source: "useDashboardOverview fetchHouseCoachShiftsForCoaches", estimate: true },
        reference,
        {
          label: `근무표 주거코치 근무(그 달 전체 — 레이어를 켜는 세션 ${Math.round(a.coachLayerShare * 100)}%)`,
          count: Math.round(b.monthCoachShifts * a.coachLayerShare),
          source: "subscribeHouseCoachShiftsByMonth — 레이어 기본 꺼짐(useCalendarFilters)",
          estimate: true,
        },
        { label: "대상자 검색 3회(users · 레이트리밋 · 요약 1건)", count: 9, source: "routes/clients/search.ts", estimate: true },
        { label: "검색한 대상자 3명 by-clients(히트 + 인가)", count: 3 * (CLIENT_MONTH_CACHE_HIT_READS + 1) + 1, source: "by-clients authorizeClients", estimate: true },
        rules,
        maintenance(4),
      ];
  }
}

/**
 * 두 번째 세션부터 줄어드는 읽기 — 달력 대상자-월 캐시(`services/client-month-cache.ts`, 브라우저 IndexedDB·24시간)가 맞으면 by-clients를
 * 다시 부르지 않는다(신호는 그대로 받는다). 로그아웃하면 지우므로(공유 PC 설정 포함) 로그아웃하지 않는 사람의 몫이다(추정).
 * 지원인력의 `/mine`은 탭 메모리(10분)라 다음 세션에 남지 않는다.
 */
export function repeatSessionSavings(role: Role, b: BudgetBaselines, a: BudgetAssumptions): number {
  if (role === "admin") {
    const viewed = Math.min(a.clientsPerView, b.activeClients);
    return viewed * CLIENT_MONTH_CACHE_HIT_READS + 2 * Math.ceil(viewed / 30);
  }
  if (role === "staff") {
    const staffClients = Math.min(b.staffVisibleClients, b.activeClients);
    return staffClients * (CLIENT_MONTH_CACHE_HIT_READS + 1) + 2 * Math.ceil(staffClients / 30);
  }
  return 0;
}

/** 세션 1인의 하루 읽기 — 첫 세션은 콜드, 나머지는 브라우저 캐시 몫을 뺀다. */
function sessionDayReads(role: Role, b: BudgetBaselines, a: BudgetAssumptions): number {
  const sessions = a.sessionsPerDay;
  return sessions * sum(sessionReadItems(role, b, a)) - Math.max(0, sessions - 1) * repeatSessionSavings(role, b, a);
}

/**
 * 관리 화면 큰 것 1곳의 평균 읽기(관리자, `docs/설계-체계/08-성능-읽기지도.md` '관리 화면 한 번 열기') — 대상자(대상자 + 사용자 + 팀 설정),
 * 반복 패턴(대상자 + 패턴 + 인력 디렉터리), 주거코치 근무표(그 달 주거코치 근무), 계정(사용자 전부), 변경 이력(100).
 */
export function adminScreenReads(b: BudgetBaselines, h: Headcount): number {
  const users = h.admins + h.staff + h.workers + h.coaches;
  const screens = [
    b.activeClients + users + 1,
    b.activeClients + b.activePatterns + 1,
    b.monthCoachShifts,
    users,
    100,
  ];
  return Math.round(screens.reduce((total, reads) => total + reads, 0) / screens.length);
}

/**
 * 급여·자부담 이번 달 미스 1회 — 급여는 그 달 급여 대상 근무, 자부담은 자부담 근무 + 그 근무자들의 같은 범위(`server/cache/reportCache.ts`).
 * 서비스 구성을 count()로 재지 않아 그 달 근무의 비율로 둔다(목표 규모 ≈850 · ≈1,500 — 추정).
 */
export function reportMissReads(b: BudgetBaselines): number {
  return Math.round(b.monthSchedules * 0.14) + Math.round(b.monthSchedules * 0.24);
}

/** 세션이 쓰는 것 — 주거코치 검색의 레이트리밋 버킷(검색 1회 = 쓰기 1). 나머지 역할은 히트면 쓰기 0. */
function sessionWriteItems(role: Role): ModelItem[] {
  if (role !== "coach") return [];
  return [{ label: "대상자 검색 레이트리밋 버킷 3회", count: 3, source: "routes/clients/search.ts consumeScopedRateLimit", estimate: true }];
}

/** 저장 1건의 서버 읽기 창(전형) — 근무자·대상자가 그 [D−2, D+2]에 가진 근무. */
export function typicalSaveWindow(b: BudgetBaselines): SaveWindow {
  const windowDays = 5;
  return {
    worker: { schedules: Math.round(perWorkerMonth(b) * windowDays / b.daysInMonth), coachShifts: 0 },
    clientSchedules: Math.round(perClientMonth(b) * windowDays / b.daysInMonth),
  };
}

/** 저장 1건의 서버 읽기 — `measure:schedule-api`와 같은 식(`singleSaveReads`), 실측 p95를 주면 그것. */
export function saveServerReads(b: BudgetBaselines, a: BudgetAssumptions): number {
  return a.saveServerReads ?? loadCore.singleSaveReads(typicalSaveWindow(b));
}

interface OperationCost {
  reads: number;
  writes: number;
  deletes: number;
  readItems: ModelItem[];
  writeItems: ModelItem[];
}

/**
 * 사회복지사 근무 창·끌기의 저장 전 판정(3-4 3-b · 계획 5.3) — 서버 사전 판정(`/api/schedules/check` — 저장 트랜잭션과 같은 읽기에서
 * 날짜 락과 판정 뒤의 대상자-월 캐시 write-through 읽기만 뺀다)뿐이고 화면은 읽지 않는다. 예전에는 볼 수 있는 대상자 전원 × D±1이었다
 * (`axisQueryReads(스코프, 스코프 × 대상자 하루 × 3)` — 15명 ≈62, 40명 ≈165). 근무 창에서 2인 동시 지원 표시를 붙이거나 뗄 때만 저장할
 * 대상자의 D±1(대상자 축 1건 ≈3)을 더 읽는다 — 드물어 뺀다.
 * 계측(가짜 DB, 운영 모양 센터, 담당 15~40명): 예전 평균 43~185 → 17~21(2인 표시 20~26 — `server/schedules/scheduleCheckReads.test.ts`).
 */
export function staffSavePrecheckItems(b: BudgetBaselines, a: BudgetAssumptions): ModelItem[] {
  const items = loadCore.SINGLE_SAVE_FIXED_READ_ITEMS;
  return [
    {
      label: "서버 사전 판정(저장과 같은 읽기 − 날짜 락·캐시 write-through)",
      count: saveServerReads(b, a) - items.dateLocks - items.clientMonthCache - items.clientMonthGates,
      source: "routes/schedules/check.ts readScheduleSaveContext(…, \"check\")",
    },
  ];
}

/**
 * by-clients 요청 1건의 인가 읽기 — 편집자 users 1 + 관리자 활성 대상자 요약 1(`knownClientIds`) · 사회복지사 대상자 문서 1(대상자 1명).
 * 대상자-월 캐시 읽기(`CLIENT_MONTH_CACHE_HIT_READS`)는 따로 더한다.
 */
const BY_CLIENTS_REQUEST_READS = 2;

/**
 * 근무 단건 저장 1회 — 저장 전 판정(관리자: 브라우저 검증 `fetchSchedulesForMutationScope` 두 축, 사회복지사: `staffSavePrecheckItems`) +
 * 서버 트랜잭션 + 저장자 달력의 재요청 + 같은 대상자를 보던 사람의 재요청(히트) + 그 근무자가 다음에 연 `/api/schedules/mine`의
 * 미스(히트보다 더 읽는 몫). 근무자 미스는 저장마다 근무자가 그날 달력을 연다고 본 상한이다(같은 근무자의 저장 여러 건은 미스 1번으로 합쳐진다).
 * 저장자 재요청은 히트다(3-4 3-b ② · 계획 5.5) — 저장자가 그 대상자의 달을 열어 두고 저장하므로 대상자-월 캐시가 맞고, 저장 트랜잭션이
 * 그 캐시를 고쳐 쓴다(write-through — 트랜잭션은 캐시 1 + 게이트 3을 더 읽는다, `SINGLE_SAVE_FIXED_READ_ITEMS`). 예전에는 미스(그 대상자 한 달
 * ≈49)였다. 계측(가짜 DB, sparse 센터): 새로 넣기 끝에서 끝 58.5 → 27.5(`server/schedules/saveRefetchReads.test.ts`).
 */
export function singleSaveCost(role: "admin" | "staff", b: BudgetBaselines, a: BudgetAssumptions): OperationCost {
  const clientDay = perClientMonth(b) / b.daysInMonth;
  const workerDay = perWorkerMonth(b) / b.daysInMonth;
  const precheck: ModelItem[] = role === "admin"
    ? [{
        label: "브라우저 검증(대상자·근무자 축 D±1)",
        count: queryReads(clientDay * 3) + queryReads(workerDay * 3),
        source: "services/schedule-queries.service.ts fetchSchedulesForMutationScope",
      }]
    : staffSavePrecheckItems(b, a);
  const readItems: ModelItem[] = [
    ...precheck,
    {
      label: "서버 트랜잭션",
      count: saveServerReads(b, a),
      source: a.saveServerReads === undefined ? "schedule-api-load-core.js singleSaveReads(전형 창)" : "measure:schedule-api 실측 p95",
    },
    {
      label: "저장자 달력 재요청(대상자-월 캐시 히트 — 저장이 고쳐 썼다)",
      count: BY_CLIENTS_REQUEST_READS + CLIENT_MONTH_CACHE_HIT_READS,
      source: "server/schedules/clientMonthWriteThrough.ts → reportCache.getOrComputeClientMonthSchedules",
    },
    {
      label: "같은 대상자를 보던 사람의 재요청(히트)",
      count: a.otherViewersPerSave * (BY_CLIENTS_REQUEST_READS + CLIENT_MONTH_CACHE_HIT_READS),
      source: "scheduleVersions 신호 → by-clients",
      estimate: true,
    },
    {
      label: "근무자 /api/schedules/mine 미스(다음 진입 — 히트보다 더 읽는 몫)",
      count: workerMonthMissExtraReads(b),
      source: "reportCache.getOrComputeWorkerMonthSchedules — schedulesWorker 게이트",
      estimate: true,
    },
  ];
  const writeItems: ModelItem[] = [
    { label: "근무 문서", count: 1, source: "routes/schedules.ts POST" },
    { label: "감사 로그", count: 1, source: "routes/schedules.ts POST auditLogs" },
    { label: "캐시 게이트(조직 월 · 근무자 월 · 대상자 월)", count: 3, source: "queueScheduleCacheBumps — 조직 월 게이트 · schedulesWorker · schedulesClient" },
    { label: "달력 신호", count: 1, source: "queueScheduleCacheBumps — scheduleVersions" },
    { label: "레이트리밋 버킷", count: 1, source: "consumeMutationRateLimit" },
    { label: "대상자-월 캐시 고쳐 쓰기(write-through — 예전에는 저장자 재요청의 다시 쓰기)", count: 1, source: "clientMonthWriteThrough queueClientMonthCachePatches" },
    { label: "근무자 월 캐시 다시 쓰기(/mine 미스)", count: 1, source: "reportCache writeCache workerMonth", estimate: true },
    ...(role === "staff"
      ? [{ label: "사전 판정 레이트리밋 버킷", count: 1, source: "routes/schedules/check.ts consumeScopedRateLimit(\"schedule-check\")" }]
      : []),
  ];
  return { reads: sum(readItems), writes: sum(writeItems), deletes: 1, readItems, writeItems };
}

/**
 * 일괄 저장의 청크 구성 — `planChunkedSave`와 같은 고르기: 한쪽만 쓰기 상한에 걸리면 걸리지 않는 쪽, 아니면 서버 읽기가 적은 쪽(같으면 묶음순).
 * 모델은 인력 1명이 대상자 ≈1명(활성 인력 ÷ 활성 대상자)을 맡는다고 보므로 대개 묶음순이다. `overWriteCapChunksIfEntangled`는 대상자가 서로
 * 얽혀 묶음을 나눌 수 없는 센터(같은 인력이 두 대상자를 날마다 엇갈린 순서로 맡는 식이 이어지는 곳)라 날짜순으로 나갈 때의 값이다.
 */
function chunkedSaveCost(items: number, clients: number, workers: number, daysInMonth: number) {
  const grouped = estimateBulkSaveCost({ items, clients, workers, daysInMonth });
  const dateOrder = estimateBulkSaveCost({ items, clients, workers, daysInMonth, order: "date" });
  const groupedOver = grouped.overWriteCapChunks > 0;
  const useGrouped = groupedOver !== (dateOrder.overWriteCapChunks > 0) ? !groupedOver : grouped.reads <= dateOrder.reads;
  return { ...(useGrouped ? grouped : dateOrder), grouped: useGrouped, overWriteCapChunksIfEntangled: dateOrder.overWriteCapChunks };
}

/**
 * 일괄 작업 1회 — 패널 검증 조회 + 150건 청크 저장 + 적용 뒤 달력 재요청 + 근무가 들어간 지원인력의 `/api/schedules/mine` 미스(근무자마다
 * 1 + 캐시 쓰기 1). 패널 검증과 청크 저장은 화면 안내와 같은 식(`bulkOperationCost.ts`)이다.
 * 모델의 일괄은 **월초에 새 달로** 넣는다(지난달 복사·패턴 적용) — 대상 달 ±1일 검사는 앞 달 마지막 날 하루치만 찾고 청크마다 최소 1을
 * 읽는다(빈 결과도 1읽기). 적용 뒤 재요청은 묶음순 청크면 히트다 — 달력이 그 달을 열어 둔 채 대상자 묶음 청크(대상자-월 8 이하)로 나가면
 * 저장이 캐시를 고쳐 쓴다(write-through, 계측: 30명 복사 재요청 1,312 → 151 — `server/schedules/bulkSaveReads.test.ts`). 날짜순이면 미스로 센다.
 */
export function bulkOperationCost(
  kind: BulkOperationKind,
  scoped: boolean,
  clients: number,
  b: BudgetBaselines,
): OperationCost & { overWriteCapChunks: number; overWriteCapChunksIfEntangled: number; items: number } {
  const workersPerClient = Math.max(1, b.activeWorkers / Math.max(1, b.activeClients));
  const workers = Math.round(clients * workersPerClient);
  const items = Math.round(clients * perClientMonth(b) * b.daysInMonth / daysWithPadding(b));
  // 새 달: ±1일 범위(그 달 + 2일)에서 근무가 있는 것은 앞 달 마지막 날 하루 — 식의 `perClientMonth × (날수 + 2) / 날수`가 하루치가 되게 넣는다.
  const newMonthShare = 1 / daysWithPadding(b);
  const validation = estimateBulkValidationReads({
    kind,
    scoped,
    clients,
    workers,
    visibleClients: scoped ? Math.min(b.staffVisibleClients, b.activeClients) : b.activeClients,
    perClientMonth: perClientMonth(b) * newMonthShare,
    perWorkerMonth: perWorkerMonth(b) * newMonthShare,
    daysInMonth: b.daysInMonth,
    unitPriceDocs: b.unitPriceDocs,
  });
  const save = chunkedSaveCost(items, clients, workers, b.daysInMonth);
  const requests = Math.ceil(clients / 30) + (scoped ? clients : 0);
  const refetch = save.grouped
    ? clients * CLIENT_MONTH_CACHE_HIT_READS + requests
    : clients * clientMonthCacheMissReads(perClientMonth(b), b.daysInMonth) + requests;
  const readItems: ModelItem[] = [
    { label: "패널 검증 조회(원본·새 달 ±1일·단가표)", count: validation.total, source: "bulkOperationCost.estimateBulkValidationReads" },
    { label: `청크 ${save.chunks}개 서버 읽기`, count: save.reads, source: "bulkOperationCost.estimateBulkSaveCost", estimate: true },
    {
      label: save.grouped ? "적용 뒤 달력 재요청(write-through 히트 — 묶음순)" : "적용 뒤 달력 재요청(대상자-월 미스 — 날짜순)",
      count: refetch,
      source: "clientMonthWriteThrough · reportCache.getOrComputeClientMonthSchedules",
    },
    {
      label: `근무자 ${workers}명 /api/schedules/mine 미스`,
      count: workers * workerMonthMissExtraReads(b),
      source: "reportCache.getOrComputeWorkerMonthSchedules — schedulesWorker 게이트",
      estimate: true,
    },
  ];
  const writeItems: ModelItem[] = [
    { label: `근무 ${items} × 2(문서 + 감사) + 게이트·신호·레이트리밋`, count: save.writes, source: "routes/schedules.ts POST" },
    ...(save.grouped ? [] : [{ label: "재요청 캐시 쓰기", count: clients, source: "reportCache writeCache" }]),
    { label: "근무자 월 캐시 다시 쓰기(/mine 미스)", count: workers, source: "reportCache writeCache workerMonth", estimate: true },
  ];
  return {
    reads: sum(readItems),
    writes: sum(writeItems),
    deletes: save.deletes,
    readItems,
    writeItems,
    overWriteCapChunks: save.overWriteCapChunks,
    overWriteCapChunksIfEntangled: save.overWriteCapChunksIfEntangled,
    items,
  };
}

/** 가입 1건(통과) — 버킷 3(일일·IP·전역) 읽기·쓰기 + 대기 집계 1 + users·감사 쓰기 2 (routes/signup.ts). */
export const SIGNUP_PASS = { reads: 4, writes: 5 } as const;
/** 가입 일일 상한(24시간 창) — 피크일에는 가득 찬다고 본다. 상한 뒤 거부는 읽기 1·쓰기 0이라 쓰기는 여기서 멈춘다. */
export const SIGNUP_DAILY_MAX = 100;

interface DayLine {
  label: string;
  reads: number;
  writes: number;
  deletes: number;
  estimate?: boolean;
}

interface DayModel {
  lines: DayLine[];
  reads: number;
  writes: number;
  deletes: number;
}

function totalOf(lines: DayLine[]): DayModel {
  return {
    lines,
    reads: Math.round(lines.reduce((total, line) => total + line.reads, 0)),
    writes: Math.round(lines.reduce((total, line) => total + line.writes, 0)),
    deletes: Math.round(lines.reduce((total, line) => total + line.deletes, 0)),
  };
}

const ROLE_HEADCOUNT: Record<Role, keyof Headcount> = { admin: "admins", staff: "staff", worker: "workers", coach: "coaches" };

/**
 * 리스너 증폭 — 오늘 근무가 저장될 때 관리자 홈 '오늘 근무'·변경 이력 패널을 열어 둔 사람마다 1(리스너는 결과가 바뀔 때 바뀐 문서를 과금하고
 * rules도 다시 평가한다). 관리자 절반이 열어 둔다고 본다(추정).
 */
const OPEN_ADMIN_LISTENER_SHARE = 0.5;

/** 평균일 — 세션 + 관리 화면 + 단건 저장 + 일괄(하루 평균) + 리포트·이월 미스 + 리스너 증폭 + 근무 밖 관리 저장 + 가입. */
export function averageDay(b: BudgetBaselines, h: Headcount, a: BudgetAssumptions): DayModel {
  const lines: DayLine[] = (Object.keys(ROLE_HEADCOUNT) as Role[]).map((role) => {
    const people = h[ROLE_HEADCOUNT[role]];
    const savings = repeatSessionSavings(role, b, a);
    return {
      label: `세션 ${role} ${people}명 × ${a.sessionsPerDay}${savings > 0 && a.sessionsPerDay > 1 ? `(두 번째부터 −${savings})` : ""}`,
      reads: people * sessionDayReads(role, b, a),
      writes: people * a.sessionsPerDay * sum(sessionWriteItems(role)),
      deletes: 0,
    };
  });
  const screens = h.admins * a.sessionsPerDay * a.adminScreensPerSession;
  lines.push({
    label: `관리 화면 ${Math.round(screens * 10) / 10}곳(평균 ${adminScreenReads(b, h)})`,
    reads: screens * adminScreenReads(b, h),
    writes: 0,
    deletes: 0,
    estimate: true,
  });
  const staffSave = singleSaveCost("staff", b, a);
  const adminSave = singleSaveCost("admin", b, a);
  const saves = a.singleSavesPerDay;
  lines.push({
    label: `단건 저장 ${saves}건(사회복지사 ${Math.round(a.staffSaveShare * 100)}%)`,
    reads: saves * (a.staffSaveShare * staffSave.reads + (1 - a.staffSaveShare) * adminSave.reads),
    writes: saves * (a.staffSaveShare * staffSave.writes + (1 - a.staffSaveShare) * adminSave.writes),
    deletes: saves * staffSave.deletes,
    estimate: true,
  });
  const bulk = bulkOperationCost("monthCopy", true, a.bulkClientsPerOp, b);
  lines.push({
    label: `일괄 ${a.bulkOpsPerDay}회 × 대상자 ${a.bulkClientsPerOp}명`,
    reads: a.bulkOpsPerDay * bulk.reads,
    writes: a.bulkOpsPerDay * bulk.writes,
    deletes: a.bulkOpsPerDay * bulk.deletes,
    estimate: true,
  });
  lines.push({
    label: `급여·자부담 이번 달 미스 ${a.reportOpensPerDay}회`,
    reads: a.reportOpensPerDay * reportMissReads(b),
    writes: a.reportOpensPerDay * 2,
    deletes: 0,
    estimate: true,
  });
  lines.push({
    label: `현황 이월 부분 미스 — 대상자 ${a.carryoverMissClientsPerDay}명`,
    reads: a.carryoverMissClientsPerDay * queryReads(perClientMonth(b) * daysWithPadding(b) / b.daysInMonth),
    writes: 0,
    deletes: 0,
    estimate: true,
  });
  lines.push({
    label: `리스너 증폭 — 저장 ${a.singleSavesPerDay}건 × 열린 관리자 화면`,
    reads: a.singleSavesPerDay * h.admins * OPEN_ADMIN_LISTENER_SHARE,
    writes: 0,
    deletes: 0,
    estimate: true,
  });
  lines.push({
    label: `근무 밖 관리 저장 ${a.otherMutationsPerDay}건(문서 + 감사)`,
    reads: a.otherMutationsPerDay * 2,
    writes: a.otherMutationsPerDay * 2,
    deletes: 0,
    estimate: true,
  });
  lines.push({
    label: `가입 ${a.signupsPerDay}건`,
    reads: a.signupsPerDay * SIGNUP_PASS.reads,
    writes: a.signupsPerDay * SIGNUP_PASS.writes,
    deletes: 0,
    estimate: true,
  });
  return totalOf(lines);
}

interface PeakDayModel extends DayModel {
  average: DayModel;
  groups: number;
  overWriteCapChunks: number;
  /** 대상자가 서로 얽힌 센터라 날짜순 청크로 나갈 때 쓰기 상한을 넘을 청크 수(`chunkedSaveCost`). */
  overWriteCapChunksIfEntangled: number;
}

/**
 * 월초 피크일 — 평균일 + 관리자가 전 대상자 한 달치를 `peakGroupSize`명씩 일괄 입력(지난달 복사 `peakCopyShare`, 나머지
 * 패턴 적용) + 가입이 일일 상한까지. 150건 넘는 일괄은 대개 대상자 묶음별로 나가(`planChunkedSave`) 묶음을 키워도 청크가 쓰기 상한(480)에
 * 걸리지 않는다 — 걸릴 것으로 보이는 청크(`overWriteCapChunks`)는 150건 이하 한 요청에 대상자가 많을 때 생긴다. 다만 대상자가 서로 얽혀
 * 묶음을 나눌 수 없는 센터는 날짜순으로 나가 ≈50명부터 걸린다(`overWriteCapChunksIfEntangled` — 그래서 30명 묶음). 하루 합은 묶음 크기와
 * 거의 무관하다(대상자마다 한 번씩 읽는다).
 */
export function peakDay(b: BudgetBaselines, h: Headcount, a: BudgetAssumptions): PeakDayModel {
  const average = averageDay(b, h, a);
  const groups = Math.ceil(b.activeClients / Math.max(1, a.peakGroupSize));
  const copyGroups = Math.round(groups * a.peakCopyShare);
  const lines: DayLine[] = [...average.lines];
  let overWriteCapChunks = 0;
  let overWriteCapChunksIfEntangled = 0;
  for (const [kind, count] of [["monthCopy", copyGroups], ["patternApply", groups - copyGroups]] as const) {
    if (count <= 0) continue;
    const clients = Math.min(a.peakGroupSize, b.activeClients);
    const op = bulkOperationCost(kind, false, clients, b);
    overWriteCapChunks += op.overWriteCapChunks * count;
    overWriteCapChunksIfEntangled += op.overWriteCapChunksIfEntangled * count;
    lines.push({
      label: `월초 ${kind === "monthCopy" ? "지난달 복사" : "패턴 적용"} ${count}묶음 × ${clients}명`,
      reads: op.reads * count,
      writes: op.writes * count,
      deletes: op.deletes * count,
      estimate: true,
    });
  }
  lines.push({
    label: `가입 일일 상한 ${SIGNUP_DAILY_MAX}건(남용)`,
    reads: (SIGNUP_DAILY_MAX - a.signupsPerDay) * SIGNUP_PASS.reads,
    writes: (SIGNUP_DAILY_MAX - a.signupsPerDay) * SIGNUP_PASS.writes,
    deletes: 0,
  });
  return { ...totalOf(lines), average, groups, overWriteCapChunks, overWriteCapChunksIfEntangled };
}

/**
 * 동작 1회 스파이크 — 모델 밖에서 하루를 흔드는 단일 요청.
 * S1: 현황 이월 재계산 1요청(요청당 전체 재계산 `MAX_FULL_RECOMPUTES_PER_REQUEST`달, A3-004) — 공휴일 수정 뒤 등.
 * S2: 돌봄코치 저장 1건이 더 읽는 연간 근무(대상자 최대).
 * S3: 지원인력 1명의 월 ±1일 근무(by-workers 미스·삭제 형제 재배분 축).
 */
export function spikeEstimates(input: { perMonthCounts: number[]; careCoachAnnualMax: number; workerMonthMax: number }) {
  const sorted = [...input.perMonthCounts].sort((x, y) => y - x);
  const usageRequest = sorted.slice(0, MAX_FULL_RECOMPUTES_PER_REQUEST).reduce((total, count) => total + count, 0);
  const usageWindowBefore = input.perMonthCounts.reduce((total, count) => total + count, 0);
  return {
    usageRequest,
    usageWindowBefore,
    careCoachSave: input.careCoachAnnualMax,
    workerMonth: input.workerMonthMax,
  };
}

type SpikeEstimates = ReturnType<typeof spikeEstimates>;

/** 동작 1회가 하루 몫의 이 비율을 넘으면 경고한다(종전 기준) — S2·S3에만 건다(`gateSpikes`). */
export const SPIKE_WARN_RATIO = 0.1;

/**
 * 스파이크 판정 — 종료 코드에 드는 것은 **S2·S3**뿐이다. 클릭 한 번(저장 1건·인력 1명 조회)이 하루 읽기의 10%를 넘으면
 * 조회 창이 넓어진 회귀라 경고한다(`warn`, 종료 코드 1).
 * S1(현황 이월 재계산 1요청)은 A3-004가 받아들인 요청당 상한 그 자체다 — 가장 큰 두 달의 합으로 계산하므로 늘 그 상한과
 * 같아 비교할 천장이 따로 없고, 목표 규모(월 ≈6,200)에서는 늘 10%를 넘는다. 그래서 하루 대비 비율만 안내한다(`notes`).
 * 공휴일 수정처럼 드문 변경 뒤에만 나가고, 남은 달은 다음 요청이 이어 받는다(`pendingMonths`).
 */
export function gateSpikes(spikes: SpikeEstimates): { warn: string[]; notes: string[] } {
  const ceiling = FREE_TIER_DAILY.reads * SPIKE_WARN_RATIO;
  const warn: string[] = [];
  if (spikes.careCoachSave > ceiling) warn.push(`S2 ${spikes.careCoachSave} > ${ceiling}`);
  if (spikes.workerMonth > ceiling) warn.push(`S3 ${spikes.workerMonth} > ${ceiling}`);
  const notes = [
    `S1 ${spikes.usageRequest} = 하루 읽기의 ${percent(spikes.usageRequest, FREE_TIER_DAILY.reads)} — 요청당 ${MAX_FULL_RECOMPUTES_PER_REQUEST}달 상한(A3-004)`,
  ];
  return { warn, notes };
}

export interface MeasurementStep {
  label: string;
  reads: number;
  documents?: boolean;
}

/**
 * 측정 2단계 계획(1단계 count() 집계 ≈15건과 디렉터리 2건을 읽은 뒤 세운다) — 가드가 이 합으로 `--yes`를 판정한다.
 * count()는 1,000건당 1읽기라 큰 범위도 몇 건이다. 문서를 받는 단계는 `--detail`(사회복지사 담당 분포)뿐이다.
 */
export function planDetailMeasurement(input: {
  monthSchedules: number;
  windowMonths: number;
  workerIds: number;
  clientIds: number;
  activeClients: number;
  detail: boolean;
}): MeasurementStep[] {
  const perMonth = guard.countQueryReads(input.monthSchedules);
  const steps: MeasurementStep[] = [
    { label: `S1 현황 이월 창 ${input.windowMonths}개월 월별 count()`, reads: input.windowMonths * perMonth },
    { label: `S2 대상자 ${input.clientIds}명 연간 돌봄코치 count()`, reads: input.clientIds },
    { label: `S3 지원인력 ${input.workerIds}명 월 근무 count()`, reads: input.workerIds },
  ];
  if (input.detail) {
    steps.push({ label: `사회복지사 담당 분포(활성 대상자 ${input.activeClients}건의 담당 필드)`, reads: input.activeClients, documents: true });
  }
  return steps;
}

interface BudgetSummary {
  modelUpdatedAt: string;
  baselines: BudgetBaselines;
  headcount: Headcount;
  assumptions: BudgetAssumptions;
  sessions: Record<Role, { reads: number; writes: number }>;
  saves: { staff: OperationCost; admin: OperationCost };
  average: DayModel;
  peak: PeakDayModel;
}

export function buildBudgetSummary(b: BudgetBaselines, h: Headcount, a: BudgetAssumptions): BudgetSummary {
  const roles: Role[] = ["admin", "staff", "worker", "coach"];
  return {
    modelUpdatedAt: MODEL_UPDATED_AT,
    baselines: b,
    headcount: h,
    assumptions: a,
    sessions: Object.fromEntries(roles.map((role) => [role, {
      reads: sum(sessionReadItems(role, b, a)),
      writes: sum(sessionWriteItems(role)),
    }])) as Record<Role, { reads: number; writes: number }>,
    saves: { staff: singleSaveCost("staff", b, a), admin: singleSaveCost("admin", b, a) },
    average: averageDay(b, h, a),
    peak: peakDay(b, h, a),
  };
}

/**
 * 일일 게이트 — **평균일**만 실패로 다룬다(피크일은 출력만: 월초 일괄을 여러 날에 나누라고 안내한다).
 * 종료 코드는 이것과 동작 1회 판정(`gateSpikes`의 S2·S3)으로 정한다.
 */
export function gateBudget(summary: BudgetSummary): { fail: string[]; warn: string[]; peakOver: string[] } {
  const fail: string[] = [];
  const warn: string[] = [];
  const peakOver: string[] = [];
  for (const axis of ["reads", "writes", "deletes"] as const) {
    const limit = FREE_TIER_DAILY[axis];
    const value = summary.average[axis];
    if (value > limit) fail.push(`${axis} ${value} > ${limit}`);
    else if (value > limit * DAILY_WARN_RATIO) warn.push(`${axis} ${value} > ${Math.round(limit * DAILY_WARN_RATIO)}`);
    if (summary.peak[axis] > limit) peakOver.push(`${axis} ${summary.peak[axis]} > ${limit}`);
  }
  return { fail, warn, peakOver };
}

function percent(value: number, limit: number): string {
  return `${Math.round((value / limit) * 100)}%`;
}

function formatDay(title: string, day: DayModel): string[] {
  const lines = [`── ${title} ──`];
  for (const line of day.lines) {
    lines.push(`  ${line.label.padEnd(36)} 읽기 ${Math.round(line.reads).toLocaleString().padStart(8)}  쓰기 ${Math.round(line.writes).toLocaleString().padStart(7)}  삭제 ${Math.round(line.deletes).toLocaleString().padStart(6)}${line.estimate ? "  (추정)" : ""}`);
  }
  lines.push(`  ${"합계".padEnd(36)} 읽기 ${day.reads.toLocaleString().padStart(8)}  쓰기 ${day.writes.toLocaleString().padStart(7)}  삭제 ${day.deletes.toLocaleString().padStart(6)}`);
  lines.push(`  한도 대비 — 읽기 ${percent(day.reads, FREE_TIER_DAILY.reads)} · 쓰기 ${percent(day.writes, FREE_TIER_DAILY.writes)} · 삭제 ${percent(day.deletes, FREE_TIER_DAILY.deletes)}`);
  return lines;
}

function formatItems(items: ModelItem[]): string[] {
  return items.map((item) => `    ${String(item.count).padStart(6)}  ${item.label}${item.estimate ? " (추정)" : ""} — ${item.source}`);
}

/** 사람이 읽는 보고 — 모델 갱신일·가정·세션·저장 단가·평균일·피크일·모델 밖 항목. */
export function formatBudgetReport(summary: BudgetSummary): string[] {
  const { baselines: b, assumptions: a } = summary;
  const lines: string[] = [
    `읽기·쓰기 예산 모델 (모델 갱신 ${summary.modelUpdatedAt}) — ${b.year}년 ${b.month}월 데이터`,
    `무료 한도: 읽기 ${FREE_TIER_DAILY.reads.toLocaleString()} · 쓰기 ${FREE_TIER_DAILY.writes.toLocaleString()} · 삭제 ${FREE_TIER_DAILY.deletes.toLocaleString()} /일`,
    `규모(count()): 활성 대상자 ${b.activeClients} · 지원인력 ${b.activeWorkers} · 그 달 ±1일 근무 ${b.monthSchedules} · 할 일 ${b.monthTodos} · 주거코치 근무 ${b.monthCoachShifts} · 활성 패턴 ${b.activePatterns} · 단가표 ${b.unitPriceDocs} · 올해 공휴일 ${b.holidayDocs}`,
    `사회복지사 가시 대상자 ${b.staffVisibleClients}${b.staffVisibleMeasured ? " (담당 p95 실측)" : " (추정 — --detail --yes로 담당 분포를 잰다)"} · 지원인력 담당 ${b.workerAssignedClients} (추정)`,
    "",
    "── 가정 (운영 데이터가 없어 고른 값 — 인자로 바꾼다) ──",
    ...(Object.keys(DEFAULT_ASSUMPTIONS) as Array<keyof BudgetAssumptions>).map((key) =>
      `  --${ASSUMPTION_FLAGS[key]}=${a[key]}  ${ASSUMPTION_NOTES[key]}`),
    a.saveServerReads === undefined
      ? `  --${ASSUMPTION_FLAGS.saveServerReads} (없음 — 모델 ${saveServerReads(b, a)}; measure:schedule-api의 general.p95를 넣으면 실측으로 바뀐다)`
      : `  --${ASSUMPTION_FLAGS.saveServerReads}=${a.saveServerReads}  ${ASSUMPTION_NOTES.saveServerReads}`,
    "",
    "── 콜드 세션 1회 (역할별 읽기) ──",
  ];
  for (const role of ["admin", "staff", "worker", "coach"] as const) {
    lines.push(`  ${role}: ${summary.sessions[role].reads} 읽기`);
    lines.push(...formatItems(sessionReadItems(role, b, a)));
  }
  lines.push("", "── 근무 단건 저장 1회 ──");
  for (const role of ["staff", "admin"] as const) {
    const save = summary.saves[role];
    lines.push(`  ${role}: 읽기 ${save.reads} · 쓰기 ${save.writes} · 삭제(날짜 락) ${save.deletes}`);
    lines.push(...formatItems(save.readItems));
  }
  lines.push(...formatItems(summary.saves.staff.writeItems).map((text) => `  쓰기${text}`));
  lines.push("", ...formatDay("평균일 (게이트)", summary.average));
  lines.push("", ...formatDay(`월초 피크일 (게이트 밖 — 대상자 ${a.peakGroupSize}명 묶음 ${summary.peak.groups}개)`, summary.peak));
  if (summary.peak.overWriteCapChunks > 0) {
    lines.push(`  ⚠️ 청크 ${summary.peak.overWriteCapChunks}개가 트랜잭션 쓰기 상한(480)을 넘어 거부될 것으로 보입니다 — 묶음을 줄이세요.`);
  } else if (summary.peak.overWriteCapChunksIfEntangled > 0) {
    lines.push(
      `  ⚠️ 대상자가 서로 얽혀 묶음을 나눌 수 없는 센터(같은 인력이 두 대상자를 날마다 엇갈린 순서로 맡는 식)라면 날짜순으로 나가 청크 ${summary.peak.overWriteCapChunksIfEntangled}개가`
      + " 트랜잭션 쓰기 상한(480)을 넘습니다 — 묶음을 30명 이하로 유지하세요(일괄 패널이 그 청크를 미리 알린다).",
    );
  }
  lines.push(
    "",
    "── 모델 밖 (계측기 readMeter의 실측으로 맞춘다 — 설계 D7-03) ──",
    "  30분 넘은 재접속의 리스너 재과금, 트랜잭션 경합 재시도, 공휴일 수정 뒤 현황 이월 재계산(요청당 2달씩 ≈ 아래 S1),",
    "  가입 상한 뒤 거부 요청의 읽기 1건씩, 지원인력이 10분 뒤 돌아와 다시 받는 /mine.",
  );
  return lines;
}
