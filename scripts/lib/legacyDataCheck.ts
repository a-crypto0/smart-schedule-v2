// scripts/lib/legacyDataCheck.ts
// check:legacy — 옛 문서를 위한 폴백을 지워도 되는지 **운영 데이터로** 센다(종합분석 B2 묶음 3 · 3-7).
//
// 코드에는 옛 문서를 위한 폴백이 남아 있다 — 옛 `role` 단일값, 만드는 곳이 없는 `isPublicHolidaySession`, ownerId 없는 시나리오,
// 휴게 분이 없는 주거코치 근무, 표 밖 서비스명, 기준 연도 없는 이월. 지워도 되는지는 운영 DB에 그런 문서가 0건인지로만 안다.
// 이 저장소(CI·에뮬레이터)에는 운영 데이터가 없으므로 운영자가 이 점검을 돌리고 결과(명령·날짜·건수)를 docs/changelog.md에 남긴 뒤
// 폴백을 지운다. 절차와 '0건이면 무엇을 지우나'는 docs/development/operations-scenarios.md 시나리오 7.
//
// 읽기: 기본은 count() 집계만(1,000건당 1읽기 — 0건이어도 1). 문서를 받아야 아는 것(이월 기준 연도·시나리오 지문·주거코치 근무의
// 휴게 분·표 밖 서비스 이름·상시 가용성이 `{}`인 인력)은
// `--detail`에서만 받고, 그때는 예상 읽기를 먼저 보이고 `--yes`가 있어야 진행한다(`measurement-guard.js`).
// db는 Firestore Admin 핸들이지만 테스트가 가짜를 넣을 수 있게 쓰는 메서드(collection·doc·where·limit·select·count·get)만 쓴다.
import type { Firestore, Query, WhereFilterOp } from "firebase-admin/firestore";
import { COLLECTIONS, WEEKLY_AVAILABILITY_DOC_ID } from "@/constants/collections";
import { ALL_ROLES } from "@/domain/access/roles";
import { reseedsCarryoverEveryYear } from "@/domain/client/carryover";
import { coachShiftDayType } from "@/domain/payroll/coachPayroll";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";
import type { Client, HouseCoachShift } from "@/types";
import guardModule from "../measurement-guard.js";

type GuardStep = { label: string; reads: number; documents?: boolean };
type GuardResult = {
  total: number; needsConfirmation: boolean; confirmed: boolean; proceed: boolean; reasons: string[];
};
const guard = guardModule as unknown as {
  countQueryReads: (matched: number) => number;
  evaluateMeasurementReads: (input: { steps: GuardStep[]; argv?: string[] }) => GuardResult;
  formatMeasurementPlan: (steps: GuardStep[], result: GuardResult) => string[];
  measurementConfirmationError: (result: GuardResult) => Error;
};

type FilterOp = Extract<WhereFilterOp, "==" | ">=" | ">" | "in" | "not-in" | "array-contains-any">;

export interface QueryFilter {
  field: string;
  op: FilterOp;
  value: unknown;
}

/** 점검이 보내는 조회 하나 — 출력에 그대로 적는다(운영자가 콘솔에서 같은 조회를 다시 볼 수 있게). */
export interface LegacyQuery {
  collection: string;
  filters: QueryFilter[];
}

/** JSON은 -Infinity를 null로 적는다 — 조회 값은 코드에 쓰는 그대로 적는다. */
function describeValue(value: unknown): string {
  return typeof value === "number" && !Number.isFinite(value) ? String(value) : JSON.stringify(value);
}

/** `users.where("roles", "array-contains-any", ["admin", …]).count()` 꼴 — 조회를 Admin SDK 호출 그대로 적는다. */
export function describeQuery(query: LegacyQuery, suffix = ".count()"): string {
  const filters = query.filters
    .map((filter) => `.where(${JSON.stringify(filter.field)}, ${JSON.stringify(filter.op)}, ${describeValue(filter.value)})`)
    .join("");
  return `${query.collection}${filters}${suffix}`;
}

const all = (collection: string): LegacyQuery => ({ collection, filters: [] });

/**
 * count()로 세는 점검. `current`가 있으면 '옛 모양' = 전체 − 현행 모양을 센다 — Firestore는 "필드가 없는 문서"를
 * 직접 고를 수 없어서다(필터·정렬은 그 필드가 없는 문서를 늘 뺀다). `direct`는 옛 모양 자체를 센다.
 */
export interface LegacyCountCheck {
  id: string;
  /** 종합분석 대장 ID */
  refs: string;
  title: string;
  collection: string;
  current?: LegacyQuery;
  direct?: LegacyQuery;
  /** 0건이어도 지우지 않기를 권하는 폴백(금액 계산 분기) */
  keep?: boolean;
  /** 지울 폴백이 따로 없는 점검 — 0건이면 '문제 없음'으로 적는다 */
  noFallback?: boolean;
  ifZero: string[];
  ifFound: string[];
}

/** 폐지한 서비스의 옛 이름 — `scripts/migrate-day-activity-extended.ts`가 "주간활동"으로 바꾼다. */
export const DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE = "주간활동(확장형)";

export const LEGACY_COUNT_CHECKS: LegacyCountCheck[] = [
  {
    id: "users-without-roles",
    refs: "A1-019 · A3-021 · B2 §4",
    title: "roles에 아는 역할이 하나도 없는 사용자 — 코드가 옛 role 단일값으로 폴백한다(roles 없음·빈 배열·모르는 값뿐 포함)",
    collection: "users",
    current: { collection: "users", filters: [{ field: "roles", op: "array-contains-any", value: [...ALL_ROLES] }] },
    ifZero: [
      "코드 폴백을 지운다(별도 배포): src/domain/access/roles.ts getUserRoles의 role 폴백, src/server/access/activeAdmins.ts의 role == 조회,",
      "  src/types/user.ts의 roles를 필수로. role 필드(대표 역할)는 남긴다 — 서버가 표시·비교에 쓴다.",
      "그 배포 뒤 rules 폴백을 지운다: firestore.rules rolesOf — 먼저 rules 테스트의 legacy-worker 단언을 '역할 없음'으로 바꾼다.",
      "migrate:roles를 보관해도 되는지는 이것만으로 모른다 — 아래 [one-off-migrations]를 본다.",
    ],
    ifFound: [
      "npm run check:roles로 문서를 확인하고 npm run migrate:roles -- --dry-run --yes → -- --yes로 roles를 채운 뒤 다시 점검한다.",
      "0건이 되기 전에는 코드·rules 폴백을 지우지 않는다 — 그 사용자가 권한을 잃는다.",
    ],
  },
  {
    id: "users-empty-roles",
    refs: "B5-023",
    title: "roles가 빈 배열인 사용자 — rules는 역할 없음으로, 코드는 옛 role로 본다(둘이 다르게 보는 모양)",
    collection: "users",
    direct: { collection: "users", filters: [{ field: "roles", op: "==", value: [] }] },
    noFallback: true,
    ifZero: ["rules와 코드가 다르게 보는 문서가 없다."],
    ifFound: [
      "이 사용자는 브라우저(rules)에서 역할이 없는 것처럼 보인다. npm run migrate:roles -- --dry-run --yes → -- --yes로 roles를 채운다.",
    ],
  },
  {
    id: "schedules-public-holiday-session",
    refs: "A5-057",
    title: "isPublicHolidaySession == true인 근무 — 이 표시를 만드는 코드가 없다(시니어 공휴일 자동 카운트, 옛 데이터)",
    collection: "schedules",
    direct: { collection: "schedules", filters: [{ field: "isPublicHolidaySession", op: "==", value: true }] },
    ifZero: [
      "생산자 없는 필드를 정리한다: src/types/schedule.ts의 isPublicHolidaySession과 읽는 곳(grep -rn isPublicHolidaySession src —",
      "  달력·인쇄·현황·바우처·roster·server/routes/schedules/by-clients.ts 필드 목록·worker-summary.ts), 시니어 회차 설명(seniorSessions.ts).",
    ],
    ifFound: [
      "시니어 회차에 세는 옛 문서다 — 지우면 회차가 줄어든다. 지울지 사람이 먼저 정하고 마이그레이션으로 정리한 뒤 다시 점검한다.",
      "그 전에는 읽는 곳을 지우지 않는다(달력에 근무처럼 보이게 된다).",
    ],
  },
  {
    id: "scenarios-without-owner",
    refs: "B5-026 · A3-052",
    title: "ownerId가 없는 시나리오 — 만든 사람을 몰라 관리자만 고치고 지운다",
    collection: "scheduleScenarios",
    current: { collection: "scheduleScenarios", filters: [{ field: "ownerId", op: ">", value: "" }] },
    ifZero: [
      "src/server/routes/schedule-scenarios.ts의 ownerId 없는 옛 문서 분기(assertScenarioOwner의 undefined, 갱신의 ownerId !== undefined)를",
      "  지운다 — ownerId가 undefined로 쓰기에 들어가지 않게 가드를 남긴다.",
    ],
    ifFound: ["관리자가 필요 없는 옛 시나리오를 지우면 0건이 된다. 그 전에는 분기를 둔다(B5-026 — 백필하지 않기로 했다)."],
  },
  {
    id: "schedules-unlisted-service",
    refs: "A2-051 · B2 §4",
    title: "서비스 능력표 밖 서비스명의 근무(service 없음 포함) — 표 밖 기본값(일요일 0.5·회색)으로 계산·표시된다",
    collection: "schedules",
    current: { collection: "schedules", filters: [{ field: "service", op: "in", value: [...SERVICE_NAMES] }] },
    keep: true,
    ifZero: ["유지 권장 — 표 밖 기본값(UNLISTED_SERVICE_SUNDAY_FACTOR·DEFAULT_SERVICE_COLOR_STYLE)은 두어도 된다."],
    ifFound: [
      "npm run check:legacy -- --detail --yes로 이름을 본다. 이름을 고칠지(가산·색이 바뀐다) 사람이 정하기 전에는 기본값을 지우지 않는다.",
    ],
  },
  ...(["schedules", "patterns"] as const).map((collection): LegacyCountCheck => ({
    id: `${collection}-day-activity-extended`,
    refs: "A7-041",
    title: `서비스가 옛 이름 "${DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE}"인 ${collection === "schedules" ? "근무" : "반복 패턴"} — 일회성 마이그레이션이 남긴 것`,
    collection,
    direct: { collection, filters: [{ field: "service", op: "==", value: DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE }] },
    noFallback: true,
    ifZero: ["옛 이름이 남은 문서가 없다. 마이그레이션을 보관해도 되는지는 아래 [one-off-migrations]를 본다."],
    ifFound: [
      "npm run migrate:day-activity-extended -- --dry-run --yes → -- --yes로 바꾼 뒤 다시 점검한다. 그 전에는 마이그레이션 스크립트를 지우지 않는다.",
    ],
  })),
  {
    id: "clients-day-activity-extended-limit",
    refs: "A7-041 · A2-002",
    title: `serviceLimits에 옛 키 "${DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE}"(숫자)가 남은 대상자 — 같은 마이그레이션이 주간활동ExtendedHours로 옮긴다`,
    collection: "clients",
    // 마이그레이션은 값이 숫자일 때만 옮긴다 — 범위 비교는 같은 타입끼리라 -Infinity 이상 = 숫자 전부(NaN 빼고).
    direct: {
      collection: "clients",
      filters: [{ field: `serviceLimits.${DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE}`, op: ">=", value: -Infinity }],
    },
    noFallback: true,
    ifZero: ["옮길 옛 키가 없다. 마이그레이션을 보관해도 되는지는 아래 [one-off-migrations]를 본다."],
    ifFound: [
      "이 대상자는 확장형이 아닌 것으로 보여 활동지원 복지부 배정에서 그 해 차감 시간을 빼지 않는다(한도·이월이 그만큼 크다 — A2-002).",
      "npm run migrate:day-activity-extended -- --dry-run --yes → -- --yes로 옮긴 뒤 다시 점검한다. 그 전에는 마이그레이션 스크립트를 지우지 않는다.",
    ],
  },
];

/**
 * 일회성 마이그레이션 둘을 보관해도 되는지(A7-041) — 두 스크립트가 고치는 모양을 센 점검이 **모두** 0건이어야 한다.
 * 그래도 roles에 아는 역할과 모르는 값이 섞인 사용자(migrate:roles가 모르는 값을 뺀다)는 count()로 셀 수 없어
 * `npm run check:roles`(users 문서를 받아 본다)가 '문제 0개'인 것까지 확인한다(B2 §4).
 */
export const ONE_OFF_MIGRATION_EVIDENCE_IDS = [
  "users-without-roles",
  "schedules-day-activity-extended",
  "patterns-day-activity-extended",
  "clients-day-activity-extended-limit",
] as const;

export function formatOneOffMigrationVerdict(counts: Array<{ id: string; found: number }>): string[] {
  const evidence = ONE_OFF_MIGRATION_EVIDENCE_IDS.map((id) => ({ id, found: counts.find((count) => count.id === id)?.found }));
  const lines = [
    "[one-off-migrations] 일회성 마이그레이션 migrate:roles·migrate:day-activity-extended를 보관해도 되나 (A7-041 · B2 §4)",
    `  근거: ${evidence.map(({ id, found }) => `${id}=${found ?? "?"}`).join(", ")}`,
  ];
  if (evidence.some(({ found }) => found !== 0)) {
    return [...lines, "  결과: 아직 아니다 → 위 점검의 할 일대로 마이그레이션을 돌리고 다시 점검한다. 그 전에는 스크립트를 지우지 않는다."];
  }
  return [
    ...lines,
    "  결과: 이 점검으로는 남은 것이 없다 → npm run check:roles도 '문제 0개'일 때만 보관한다",
    "    roles에 모르는 값이 섞인 사용자는 count()로 셀 수 없다. check:roles에 'roles missing or not array'·'roles empty'·",
    "    'roles contains invalid values' 줄이 있으면 migrate:roles를 먼저 돌리고 다시 본다.",
    "    보관: scripts/migrate-roles.ts·scripts/migrate-day-activity-extended.ts를 scripts/archive/로 옮기고 package.json의 두 스크립트와",
    "    tests/scripts/migrationRunner.test.ts 목록의 두 이름을 지운다.",
  ];
}

/** 문서를 받아야 아는 점검(`--detail`). `matches`가 참인 문서를 센다. */
export interface LegacyDocumentCheck {
  id: string;
  refs: string;
  title: string;
  collection: string;
  fields: string[];
  matches: (data: Record<string, unknown>) => boolean;
  keep?: boolean;
  ifZero: string[];
  ifFound: string[];
}

function hasBaselineWithoutFingerprint(data: Record<string, unknown>): boolean {
  const baseline = data.baseline;
  return Array.isArray(baseline)
    && baseline.some((item) => typeof (item as { fingerprint?: unknown } | null)?.fingerprint !== "string");
}

/**
 * 휴게 분이 숫자가 아닌 **근무**(dayType 없음 = 근무, 급여와 같은 판정) — 급여가 휴게 60분을 뺀다.
 * 주휴·연차·교육 표시는 지금도 휴게 없이 저장되지만 급여가 휴게를 읽기 전에 0시간으로 끝나므로 세지 않는다.
 */
function isWorkShiftWithoutBreak(data: Record<string, unknown>): boolean {
  return coachShiftDayType(data as Pick<HouseCoachShift, "dayType">) === "work" && typeof data.breakMinutes !== "number";
}

export const LEGACY_DOCUMENT_CHECKS: LegacyDocumentCheck[] = [
  {
    id: "clients-carryover-reseed",
    refs: "A2-029 · B2 §4",
    title: "이월 기준 연도 없이 시작값(0 아님)이나 1월 아닌 시작월이 있는 대상자 — 해마다 시작월에 이월이 다시 시드된다",
    collection: "clients",
    fields: ["활동지원CarryoverStartMonth", "활동지원CarryoverStartYear", "활동지원InitialCarryover"],
    matches: (data) => reseedsCarryoverEveryYear(data as Partial<Client>),
    keep: true,
    ifZero: [
      "유지 권장 — src/domain/client/carryover.ts의 '기준 연도 없음 = 해마다 시드' 분기는 지워도 이월이 바뀌는 대상자가 없다.",
      "  지운다면 상세 화면 경고(ClientInlineDetail의 needsCarryoverYear)와 편집 검사(clientEditorForm)도 함께 본다.",
    ],
    ifFound: [
      "관리 › 대상자에서 이월 기준 연도를 채우면(사람이 판단) 0건이 된다. 그 전에는 분기를 지우지 않는다 — 이월 시간이 바뀐다.",
    ],
  },
  {
    id: "scenarios-baseline-without-fingerprint",
    refs: "A3-052 · B2 §4",
    title: "baseline에 지문(fingerprint)이 없는 항목이 있는 시나리오 — 반영할 때 갱신 시각으로 판정한다",
    collection: "scheduleScenarios",
    fields: ["baseline"],
    matches: hasBaselineWithoutFingerprint,
    ifZero: [
      "src/domain/scenario/scenarioPromote.ts의 지문 없는 baseline 판정(updatedAt 비교)과 ScenarioBaselineItem.fingerprint의 '선택'을 지우고",
      "  scenarioPromote.test.ts의 옛 시나리오 사례를 정리한다.",
    ],
    ifFound: ["옛 시나리오는 반영 때 확인 창이 더 뜰 뿐 안전한 쪽이다. 필요 없는 옛 시나리오를 지우면 0건이 된다."],
  },
  {
    id: "coach-work-shifts-without-break",
    refs: "A6-001 · B2 §4",
    title: "휴게 분(breakMinutes)이 없는 주거코치 근무 — 급여가 휴게 60분(COACH_DEFAULT_BREAK_MINUTES)을 뺀다(주휴·연차·교육 표시는 세지 않는다)",
    collection: "houseCoachShifts",
    fields: ["dayType", "breakMinutes"],
    matches: isWorkShiftWithoutBreak,
    keep: true,
    ifZero: [
      "유지 권장 — src/domain/payroll/coachPayroll.ts의 COACH_DEFAULT_BREAK_MINUTES 폴백은 지울 수 있지만 이득이 작다.",
      "  지운다면 근무 창 기본값(src/features/coach/HouseCoachModal.tsx)도 함께 본다.",
    ],
    ifFound: [
      "이 근무의 급여는 휴게 60분을 뺀다. 폴백을 지우려면 먼저 breakMinutes를 채우는 백필(채울 값은 사람이 정한다 — 급여가 바뀔 수 있다)과",
      "  영향 월 reportSources 올림이 필요하다.",
    ],
  },
];

/** 표 밖 서비스 이름을 모을 때 받는 근무 문서 상한 — 이름만 알면 되므로 전부 받지 않는다. */
export const UNLISTED_SERVICE_SAMPLE_LIMIT = 500;

export const UNLISTED_SERVICE_QUERY: LegacyQuery = {
  collection: "schedules",
  filters: [{ field: "service", op: "not-in", value: [...SERVICE_NAMES] }],
};

/**
 * 상시 가용성이 `{}`(모든 요일 불가)로 저장된 인력 — A6-003 이전(2026-11-03)에는 화면이 '미설정(언제든 가능)'을 `{}`로 저장했다.
 * 지금 화면은 `{}`를 저장하기 전에 확인을 묻으므로 일부러 그렇게 둔 사람도 있다 — 고칠지는 사람이 본다(인력 id만 낸다).
 */
export const WEEKLY_AVAILABILITY_PATH = `${COLLECTIONS.WORKER_AVAILABILITY}/${WEEKLY_AVAILABILITY_DOC_ID}`;

export interface EmptyWeeklyAvailability {
  workerIds: string[];
}

/** count()로는 셀 수 없어 콘솔에서 확인할 것 — 보고서 끝에 붙인다. */
export const CONSOLE_ONLY_ITEMS: string[] = [
  "users (role, isActive) 색인(firestore.indexes.json) — 이 저장소에 쓰는 조회가 없다. Firebase 콘솔 › Firestore › 색인에서 사용량이 0이면 지운다(B2-013 — role 폴백과 묶지 않는다).",
  "schedules (workerId, date, startTime) 색인 — 쓰는 조회가 없다(브라우저는 (workerId, clientId, date, startTime)). 콘솔 사용량이 0이면 지운다(A3-039).",
  "Cloud Monitoring 지표 이름 — Metrics Explorer에서 document/read_count·write_count에 시계열이 없으면 src/server/monitoring/firestoreUsage.ts의 예전 이름 후보를 지운다.",
];

export interface LegacyCountResult {
  check: LegacyCountCheck;
  total?: number;
  current?: number;
  direct?: number;
  found: number;
}

export interface LegacyDocumentResult {
  check: LegacyDocumentCheck;
  scanned: number;
  found: number;
  sampleIds: string[];
}

export interface UnlistedServiceNames {
  scanned: number;
  limited: boolean;
  names: Array<{ service: string; count: number }>;
}

/** 결과 하나를 읽을 줄로 — 조회, 건수, 그리고 건수에 맞는 할 일. */
export function formatCountResult(result: LegacyCountResult): string[] {
  const { check } = result;
  const lines = [`[${check.id}] ${check.title} (${check.refs})`];
  if (check.direct) {
    lines.push(`  조회: ${describeQuery(check.direct)} = ${result.direct}`);
  } else if (check.current) {
    lines.push(`  조회: ${describeQuery(all(check.collection))} = ${result.total}`);
    lines.push(`        ${describeQuery(check.current)} = ${result.current}  → 차이 = 옛 모양`);
  }
  lines.push(...formatVerdict(result.found, check));
  return lines;
}

export function formatDocumentResult(result: LegacyDocumentResult): string[] {
  const { check } = result;
  const lines = [
    `[${check.id}] ${check.title} (${check.refs})`,
    `  조회: ${describeQuery(all(check.collection), `.select(${check.fields.map((field) => JSON.stringify(field)).join(", ")}).get()`)} — 문서 ${result.scanned}건을 받아 셌다`,
  ];
  if (result.sampleIds.length > 0) lines.push(`  문서 id(최대 20): ${result.sampleIds.join(", ")}`);
  lines.push(...formatVerdict(result.found, check));
  return lines;
}

function formatVerdict(found: number, check: Pick<LegacyCountCheck, "keep" | "noFallback" | "ifZero" | "ifFound">): string[] {
  const zero = check.noFallback ? "할 일 없음" : check.keep ? "지워도 되지만 유지를 권한다" : "폴백을 지울 수 있다";
  const head = found === 0
    ? `  결과: 0건 → ${zero}`
    : `  결과: ${found}건 → 먼저 정리한다(폴백을 지우지 않는다)`;
  return [head, ...(found === 0 ? check.ifZero : check.ifFound).map((line) => `    ${line}`)];
}

export function formatEmptyWeeklyAvailability(result: EmptyWeeklyAvailability): string[] {
  const lines = [
    `[weekly-availability-empty] 상시 가용성이 {}(모든 요일 불가)인 인력 (A6-003) — ${WEEKLY_AVAILABILITY_PATH} 문서 1건을 받아 셌다`,
    `  결과: ${result.workerIds.length}건`,
  ];
  if (result.workerIds.length === 0) return [...lines, "    할 일 없음."];
  return [
    ...lines,
    `  인력 id: ${result.workerIds.join(", ")}`,
    "    2026-11-03 전에는 '시간대 지정'을 끈 저장이 이렇게 남았다(원래 뜻은 '언제든 가능'). 관리 › 근무 불가에서 그 인력의 상시 가능 시간을 보고",
    "    '시간대 지정'을 끄고 저장하면 미설정으로 돌아간다. 일부러 모든 요일 불가로 둔 사람은 그대로 둔다(사람이 판단).",
  ];
}

export function formatUnlistedServiceNames(result: UnlistedServiceNames): string[] {
  const lines = [
    `[schedules-unlisted-service-names] 표 밖 서비스 이름 — ${describeQuery(UNLISTED_SERVICE_QUERY, `.limit(${UNLISTED_SERVICE_SAMPLE_LIMIT}).select("service").get()`)}`,
    `  문서 ${result.scanned}건${result.limited ? `(상한 ${UNLISTED_SERVICE_SAMPLE_LIMIT}건에서 멈춤 — 이름이 더 있을 수 있다)` : ""}`,
  ];
  if (result.names.length === 0) lines.push("  이름 없음 — service 필드 자체가 없는 근무만 표 밖으로 셌다(위 차이).");
  for (const { service, count } of result.names) lines.push(`  ${JSON.stringify(service)}: ${count}건`);
  return lines;
}

/** docs/changelog.md에 옮겨 적을 한 줄 — 날짜·대상·점검별 건수. */
export function formatEvidenceLine(
  now: string,
  targetLabel: string,
  counts: Array<{ id: string; found: number }>,
): string {
  return `check:legacy ${now.slice(0, 10)} (${targetLabel}): ${counts.map(({ id, found }) => `${id}=${found}`).join(", ")}`;
}

function toQuery(db: Firestore, spec: LegacyQuery): Query {
  let query: Query = db.collection(spec.collection);
  for (const filter of spec.filters) query = query.where(filter.field, filter.op, filter.value);
  return query;
}

async function countOf(db: Firestore, spec: LegacyQuery): Promise<number> {
  return (await toQuery(db, spec).count().get()).data().count;
}

const MAX_SAMPLE_IDS = 20;

async function runDocumentCheck(db: Firestore, check: LegacyDocumentCheck): Promise<LegacyDocumentResult> {
  const snap = await db.collection(check.collection).select(...check.fields).get();
  const matched = snap.docs.filter((doc) => check.matches(doc.data() ?? {}));
  return {
    check,
    scanned: snap.docs.length,
    found: matched.length,
    sampleIds: matched.slice(0, MAX_SAMPLE_IDS).map((doc) => doc.id),
  };
}

async function collectEmptyWeeklyAvailability(db: Firestore): Promise<EmptyWeeklyAvailability> {
  const snap = await db.collection(COLLECTIONS.WORKER_AVAILABILITY).doc(WEEKLY_AVAILABILITY_DOC_ID).get();
  const byWorker = (snap.data()?.byWorker ?? {}) as Record<string, unknown>;
  const workerIds = Object.entries(byWorker)
    .filter(([, weekly]) => typeof weekly === "object" && weekly !== null && !Array.isArray(weekly) && Object.keys(weekly).length === 0)
    .map(([workerId]) => workerId)
    .sort();
  return { workerIds };
}

async function collectUnlistedServiceNames(db: Firestore): Promise<UnlistedServiceNames> {
  const snap = await toQuery(db, UNLISTED_SERVICE_QUERY).limit(UNLISTED_SERVICE_SAMPLE_LIMIT).select("service").get();
  const counts = new Map<string, number>();
  for (const doc of snap.docs) {
    const service = String(doc.data()?.service);
    counts.set(service, (counts.get(service) ?? 0) + 1);
  }
  return {
    scanned: snap.docs.length,
    limited: snap.docs.length >= UNLISTED_SERVICE_SAMPLE_LIMIT,
    names: [...counts].map(([service, count]) => ({ service, count })).sort((a, b) => b.count - a.count),
  };
}

export interface LegacyCheckRun {
  exitCode: number;
  counts: LegacyCountResult[];
  documents: LegacyDocumentResult[];
  unlistedNames: UnlistedServiceNames | null;
  emptyWeekly: EmptyWeeklyAvailability | null;
  /** 이 실행이 쓴 읽기(과금 규칙대로 센 값) */
  reads: number;
}

/**
 * 점검 실행. 1단계는 컬렉션 전체 수(count())이고, 그 수로 나머지 count()의 상한과 `--detail`의 문서 수를 계산해
 * **먼저 보인다**. 문서를 받는 `--detail`이나 상한(2,500) 초과는 `--yes`가 없으면 2단계 전에 멈춘다.
 */
export async function runLegacyDataCheck(
  db: Firestore,
  argv: string[],
  { targetLabel, now = new Date().toISOString(), log = console.log }: { targetLabel: string; now?: string; log?: (line: string) => void },
): Promise<LegacyCheckRun> {
  const detail = argv.includes("--detail");
  const collections = [...new Set([
    ...LEGACY_COUNT_CHECKS.map((check) => check.collection),
    ...(detail ? LEGACY_DOCUMENT_CHECKS.map((check) => check.collection) : []),
  ])];

  // 1단계 — 컬렉션 전체 수. count()라 1,000건당 1읽기.
  const totals = new Map<string, number>();
  for (const collection of collections) totals.set(collection, await countOf(db, all(collection)));
  let reads = [...totals.values()].reduce((sum, total) => sum + guard.countQueryReads(total), 0);

  const countSteps = LEGACY_COUNT_CHECKS.filter((check) => check.current || check.direct);
  const steps: GuardStep[] = [
    { label: `컬렉션 전체 수 count() ${collections.length}건(이미 읽음)`, reads },
    {
      label: `점검 count() ${countSteps.length}건(상한)`,
      reads: countSteps.reduce((sum, check) => sum + guard.countQueryReads(totals.get(check.collection) ?? 0), 0),
    },
  ];
  if (detail) {
    for (const check of LEGACY_DOCUMENT_CHECKS) {
      steps.push({ label: `${check.collection} 문서(${check.id})`, reads: Math.max(1, totals.get(check.collection) ?? 0), documents: true });
    }
    steps.push({ label: `표 밖 서비스 근무 문서(최대 ${UNLISTED_SERVICE_SAMPLE_LIMIT})`, reads: UNLISTED_SERVICE_SAMPLE_LIMIT, documents: true });
    steps.push({ label: `${WEEKLY_AVAILABILITY_PATH} 문서`, reads: 1, documents: true });
  }
  const checked = guard.evaluateMeasurementReads({ steps, argv });
  guard.formatMeasurementPlan(steps, checked).forEach((line) => log(line));
  if (!checked.proceed) throw guard.measurementConfirmationError(checked);

  // 2단계 — 점검 count().
  const counts: LegacyCountResult[] = [];
  for (const check of LEGACY_COUNT_CHECKS) {
    const total = totals.get(check.collection) ?? 0;
    if (check.direct) {
      const direct = await countOf(db, check.direct);
      reads += guard.countQueryReads(direct);
      counts.push({ check, direct, found: direct });
    } else if (check.current) {
      const current = await countOf(db, check.current);
      reads += guard.countQueryReads(current);
      counts.push({ check, total, current, found: Math.max(0, total - current) });
    }
  }

  // 3단계(`--detail`) — 문서를 받아야 아는 것.
  const documents: LegacyDocumentResult[] = [];
  let unlistedNames: UnlistedServiceNames | null = null;
  let emptyWeekly: EmptyWeeklyAvailability | null = null;
  if (detail) {
    for (const check of LEGACY_DOCUMENT_CHECKS) {
      const result = await runDocumentCheck(db, check);
      reads += Math.max(1, result.scanned);
      documents.push(result);
    }
    unlistedNames = await collectUnlistedServiceNames(db);
    reads += Math.max(1, unlistedNames.scanned);
    emptyWeekly = await collectEmptyWeeklyAvailability(db);
    reads += 1;
  }

  log("");
  for (const result of counts) formatCountResult(result).forEach((line) => log(line));
  formatOneOffMigrationVerdict(counts.map(({ check, found }) => ({ id: check.id, found }))).forEach((line) => log(line));
  for (const result of documents) formatDocumentResult(result).forEach((line) => log(line));
  if (unlistedNames) formatUnlistedServiceNames(unlistedNames).forEach((line) => log(line));
  if (emptyWeekly) formatEmptyWeeklyAvailability(emptyWeekly).forEach((line) => log(line));
  if (!detail) {
    log("(이월 기준 연도·시나리오 지문·주거코치 근무 휴게·표 밖 서비스 이름·상시 가용성 {}는 문서를 받아야 안다 — npm run check:legacy -- --detail --yes)");
  }
  log("");
  log("콘솔에서 확인할 것(count()로 셀 수 없다):");
  CONSOLE_ONLY_ITEMS.forEach((line) => log(`  - ${line}`));
  log("");
  log(`이 점검이 쓴 읽기: ${reads}`);
  log("docs/changelog.md에 남길 증적:");
  log(`  ${formatEvidenceLine(now, targetLabel, [
    ...counts.map(({ check, found }) => ({ id: check.id, found })),
    ...documents.map(({ check, found }) => ({ id: check.id, found })),
    ...(emptyWeekly ? [{ id: "weekly-availability-empty", found: emptyWeekly.workerIds.length }] : []),
  ])}`);
  return { exitCode: 0, counts, documents, unlistedNames, emptyWeekly, reads };
}
