// scripts/lib/legacyDataCheck.ts
// check:legacy — 옛 문서를 위한 폴백을 지워도 되는지 **운영 데이터로** 센다(종합분석 B2 묶음 3 · 3-7).
//
// 코드에는 옛 문서를 위한 폴백이 남아 있다 — 옛 `role` 단일값, 만드는 곳이 없는 `isPublicHolidaySession`, ownerId 없는 시나리오,
// 휴게 분이 없는 주거코치 근무, 표 밖 서비스명, 기준 연도 없는 이월, 옛 사본(`시니어SessionLimit`·패턴 `skipHolidays`·숫자 하나 요일).
// 지워도 되는지는 운영 DB에 그런 문서가 0건인지로만 안다.
// 이 저장소(CI·에뮬레이터)에는 운영 데이터가 없으므로 운영자가 이 점검을 돌리고 결과(명령·날짜·건수)를 docs/운영-점검표.md에 남긴 뒤
// 폴백을 지운다. 절차와 '0건이면 무엇을 지우나'는 docs/development/operations-scenarios.md 시나리오 7.
//
// 쓸 때 검사(설계 D5-04)가 막기 전에 저장된 값(목록 밖 등급·서비스·한도 키, rules와 서버가 다르게 보는 역할 모양)도 센다.
// 점검 목록과 할 일 문구는 `scripts/lib/legacyDataCheckList.ts`.
//
// 읽기: 기본은 count() 집계만(1,000건당 1읽기 — 0건이어도 1). 문서를 받아야 아는 것(이월 기준 연도·시나리오 지문·주거코치 근무의
// 휴게 분·대상자 한도의 목록 밖 키·역할 모양·표 밖 서비스 이름·상시 가용성이 `{}`인 인력)은
// `--detail`에서만 받고, 그때는 예상 읽기를 먼저 보이고 `--yes`가 있어야 진행한다(`measurement-guard.js`).
// db는 Firestore Admin 핸들이지만 테스트가 가짜를 넣을 수 있게 쓰는 메서드(collection·doc·where·limit·select·count·get)만 쓴다.
import type { Firestore, Query } from "firebase-admin/firestore";
import { COLLECTIONS, WEEKLY_AVAILABILITY_DOC_ID } from "@/constants/collections";
import guardModule from "../measurement-guard.js";
import {
  CONSOLE_ONLY_ITEMS,
  describeQuery,
  formatOneOffMigrationVerdict,
  LEGACY_COUNT_CHECKS,
  LEGACY_DOCUMENT_CHECKS,
  UNLISTED_SERVICE_QUERY,
  UNLISTED_SERVICE_SAMPLE_LIMIT,
  WEEKLY_AVAILABILITY_PATH,
  wholeCollection,
  type EmptyWeeklyAvailability,
  type LegacyCountCheck,
  type LegacyDocumentCheck,
  type LegacyQuery,
} from "./legacyDataCheckList";

export * from "./legacyDataCheckList";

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
    lines.push(`  조회: ${describeQuery(wholeCollection(check.collection))} = ${result.total}`);
    lines.push(`        ${describeQuery(check.current)} = ${result.current}  → 차이 = 옛 모양`);
  }
  lines.push(...formatVerdict(result.found, check));
  return lines;
}

export function formatDocumentResult(result: LegacyDocumentResult): string[] {
  const { check } = result;
  const lines = [
    `[${check.id}] ${check.title} (${check.refs})`,
    `  조회: ${describeQuery(wholeCollection(check.collection), `.select(${check.fields.map((field) => JSON.stringify(field)).join(", ")}).get()`)} — 문서 ${result.scanned}건을 받아 셌다`,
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

/** docs/운영-점검표.md에 옮겨 적을 한 줄 — 날짜·대상·점검별 건수. */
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
  for (const collection of collections) totals.set(collection, await countOf(db, wholeCollection(collection)));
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
    log("(이월 기준 연도·시나리오 지문·주거코치 근무 휴게·대상자 한도의 목록 밖 키·역할 모양·표 밖 서비스 이름·상시 가용성 {}는 문서를 받아야 안다 — npm run check:legacy -- --detail --yes)");
  }
  log("");
  log("콘솔에서 확인할 것(count()로 셀 수 없다):");
  CONSOLE_ONLY_ITEMS.forEach((line) => log(`  - ${line}`));
  log("");
  log(`이 점검이 쓴 읽기: ${reads}`);
  log("docs/운영-점검표.md에 남길 증적:");
  log(`  ${formatEvidenceLine(now, targetLabel, [
    ...counts.map(({ check, found }) => ({ id: check.id, found })),
    ...documents.map(({ check, found }) => ({ id: check.id, found })),
    ...(emptyWeekly ? [{ id: "weekly-availability-empty", found: emptyWeekly.workerIds.length }] : []),
  ])}`);
  return { exitCode: 0, counts, documents, unlistedNames, emptyWeekly, reads };
}
