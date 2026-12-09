// scripts/lib/legacyDataCheckList.ts
// check:legacy의 점검 목록 — 무엇을 어떤 조회로 세고, 0건이면 무엇을 지우고 있으면 무엇을 먼저 하나. 실행·출력은 `scripts/lib/legacyDataCheck.ts`.
// 점검을 더할 때: count()로 셀 수 있으면 `LEGACY_COUNT_CHECKS`(`direct` = 옛 모양 자체, `current` = 전체 − 현행 모양), 문서를 받아야 알면
// `LEGACY_DOCUMENT_CHECKS`(`--detail`에서만). 조회가 실제 Firestore에서 같은 뜻인지는 `tests/integration/legacyDataCheck.emulator.test.ts`가 본다.
import type { WhereFilterOp } from "firebase-admin/firestore";
import { COLLECTIONS, WEEKLY_AVAILABILITY_DOC_ID } from "@/constants/collections";
import { ALL_ROLES, ROLE_SHAPES_NEEDING_REVIEW, rolesShape } from "@/domain/access/roles";
import { reseedsCarryoverEveryYear } from "@/domain/client/carryover";
import { coachShiftDayType } from "@/domain/payroll/coachPayroll";
import { isServiceName, SERVICE_NAMES } from "@/domain/service/serviceRegistry";
import { LTC_CLIENT_GRADES } from "@/domain/service/voucherPricing";
import { PATTERN_HOLIDAY_POLICIES } from "@/domain/voucher/patternHolidayPolicy";
import type { Client, HouseCoachShift } from "@/types";

export type FilterOp = Extract<WhereFilterOp, "==" | ">=" | ">" | "in" | "not-in" | "array-contains-any">;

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

export const wholeCollection = (collection: string): LegacyQuery => ({ collection, filters: [] });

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
      "  roles가 빈 배열·모르는 값뿐·배열 아닌 계정이 있으면 migrate:roles가 목록을 보이고 멈춘다 — 각 계정의 role이 맞는지 사람이 본 뒤",
      "  --roles-reviewed를 붙여 돌린다(설계 D3-02).",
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
      "이 사용자는 브라우저(rules)에서 역할이 없는 것처럼 보이고 서버는 옛 role로 본다. npm run migrate:roles -- --dry-run --yes가 이 계정의",
      "  role을 목록으로 보이고 멈춘다 — role이 맞는지 관리 › 계정에서 확인한 뒤 --roles-reviewed를 붙여 roles를 채운다(설계 D3-02).",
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
    ifZero: ["유지 권장 — 표 밖 기본값(UNLISTED_SERVICE_SUNDAY_FACTOR·`serviceDisplay`의 표 밖 표시)은 두어도 된다."],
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
  {
    id: "clients-senior-session-limit",
    refs: "A2-004 · 설계 D1-03",
    title: "옛 시니어 회차 한도 시니어SessionLimit(숫자)가 남은 대상자 — serviceLimits.시니어가 없으면 읽기가 이 값으로 폴백한다",
    collection: "clients",
    direct: { collection: "clients", filters: [{ field: "시니어SessionLimit", op: ">=", value: -Infinity }] },
    ifZero: [
      "옛 칸 폴백을 지운다(별도 배포): src/domain/client/clientLimits.ts getSeniorSessionLimit의 시니어SessionLimit 분기와",
      "  src/types/client.ts의 시니어SessionLimit.",
    ],
    ifFound: [
      "서버는 이 칸을 더 쓰지도 지우지도 않는다(설계 D1-03) — 0건으로 만들려면 옛 값을 serviceLimits.시니어로 옮기고 칸을 지우는",
      "  일회성 마이그레이션이 필요하다(아직 없다 — 건수를 보고 사람이 정한다). 그 전에는 폴백을 지우지 않는다: 옛 칸만 있는 대상자의",
      "  한도가 기본 20회로 바뀐다.",
    ],
  },
  {
    id: "clients-ltc-grade-unlisted",
    refs: "설계 D5-04",
    title: "장기요양 등급이 목록(1~5등급·인지지원등급) 밖 글자인 대상자 — 등급별 단가와 맞지 않아 '공통' 단가만 적용된다(없으면 장기요양 금액 0원)",
    collection: "clients",
    direct: { collection: "clients", filters: [{ field: "장기요양Grade", op: "not-in", value: [...LTC_CLIENT_GRADES] }] },
    noFallback: true,
    ifZero: ["목록 밖 등급이 없다."],
    ifFound: [
      "관리 › 대상자에서 그 대상자의 장기요양 등급을 목록에서 다시 골라 저장한다(편집 칸이 '목록 밖 — 다시 골라 주세요'로 보인다).",
      "  서버는 목록 밖 등급을 새로 쓰지 않지만 바꾸지 않은 옛 값은 그대로 둔다.",
    ],
  },
  {
    id: "patterns-without-holiday-policy",
    refs: "설계 D1-03",
    title: "공휴일 처리(holidayPolicy)가 없는 반복 패턴 — 옛 사본 skipHolidays로 해석한다",
    collection: "patterns",
    current: { collection: "patterns", filters: [{ field: "holidayPolicy", op: "in", value: [...PATTERN_HOLIDAY_POLICIES] }] },
    ifZero: [
      "옛 사본 폴백을 지운다(별도 배포): src/domain/voucher/patternHolidayPolicy.ts resolvePatternHolidayPolicy의 skipHolidays 해석,",
      "  src/types/schedule.ts의 Pattern.skipHolidays, 옛 화면 탭이 보내는 skipHolidays를 받는 분기(src/server/routes/patterns.ts).",
    ],
    ifFound: [
      "관리 › 반복 패턴에서 그 패턴을 열어 다시 저장하면 holidayPolicy로 저장되고 사본은 사라진다. 그 전에는 폴백을 지우지 않는다 —",
      "  '공휴일 제외' 패턴이 공휴일에도 근무를 만든다.",
    ],
  },
  {
    id: "patterns-unlisted-service",
    refs: "설계 D5-04",
    title: "서비스 능력표 밖 서비스명의 반복 패턴(service 없음·옛 이름 포함) — 적용하면 서버가 근무 저장을 거부한다",
    collection: "patterns",
    current: { collection: "patterns", filters: [{ field: "service", op: "in", value: [...SERVICE_NAMES] }] },
    noFallback: true,
    ifZero: ["표 밖 서비스의 패턴이 없다."],
    ifFound: [
      `옛 이름 "${DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE}"이면 위 patterns-day-activity-extended의 마이그레이션이 고친다. 그 밖의 이름은`,
      "  관리 › 반복 패턴에서 서비스를 다시 골라 저장하거나 지운다(어느 서비스였는지는 사람이 정한다).",
    ],
  },
  {
    id: "patterns-day-of-week-number",
    refs: "설계 D1-03",
    title: "반복 요일(dayOfWeek)이 배열이 아니라 숫자 하나인 반복 패턴 — 펼치는 코드가 [숫자]로 받아 준다",
    collection: "patterns",
    // 범위 비교는 같은 타입끼리라 -Infinity 이상 = 숫자 하나로 저장된 값만(배열은 걸리지 않는다).
    direct: { collection: "patterns", filters: [{ field: "dayOfWeek", op: ">=", value: -Infinity }] },
    ifZero: [
      "숫자 하나 폴백을 지운다(별도 배포): src/domain/voucher/patternApply.ts·src/domain/voucher/patternDeviation.ts의",
      "  Array.isArray(pattern.dayOfWeek) 분기.",
    ],
    ifFound: [
      "관리 › 반복 패턴에서 그 패턴을 열어 요일을 확인하고 다시 저장하면 배열로 저장된다(서버는 배열만 받는다). 그 전에는 폴백을 지우지 않는다.",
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
  noFallback?: boolean;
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

/** 서비스 목록 밖 한도 키 — 옛 확장형 키는 `clients-day-activity-extended-limit`가 따로 센다. */
function hasUnlistedServiceLimitKey(data: Record<string, unknown>): boolean {
  const limits = data.serviceLimits;
  if (typeof limits !== "object" || limits === null || Array.isArray(limits)) return false;
  return Object.keys(limits).some((key) => key !== DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE && !isServiceName(key));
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
  {
    id: "clients-service-limit-unlisted-keys",
    refs: "설계 D5-04",
    title: `serviceLimits에 서비스 목록 밖 키가 있는 대상자(옛 키 "${DAY_ACTIVITY_EXTENDED_LEGACY_SERVICE}"는 위 점검이 센다) — 서버는 이런 키를 새로 쓰지 않는다`,
    collection: "clients",
    fields: ["serviceLimits"],
    matches: hasUnlistedServiceLimitKey,
    noFallback: true,
    ifZero: ["목록 밖 한도 키가 없다."],
    ifFound: [
      "관리 › 대상자에서 그 대상자의 한도를 확인해 저장하면 편집 화면이 아는 서비스의 한도만 보내 목록 밖 키가 빠진다.",
      "  어느 서비스의 한도였는지 모르면 저장하기 전에 사람이 문서를 본다.",
    ],
  },
  {
    id: "users-roles-needs-review",
    refs: "B5-023 · 설계 D3-02",
    title: "roles가 빈 배열·모르는 값뿐·배열 아닌 사용자 — rules는 역할 없음으로, 서버는 옛 role로 본다",
    collection: "users",
    fields: ["roles"],
    matches: (data) => ROLE_SHAPES_NEEDING_REVIEW.includes(rolesShape(data.roles)),
    noFallback: true,
    ifZero: ["rules와 서버가 다르게 보는 사용자가 없다."],
    ifFound: [
      "npm run migrate:roles -- --dry-run --yes가 이 계정들의 role을 목록으로 보이고 멈춘다. 각 role이 맞는지 관리 › 계정에서 확인한 뒤",
      "  --roles-reviewed를 붙여 돌린다(설계 D3-02). 그 전에는 rules·서버의 role 폴백을 지우지 않는다.",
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
