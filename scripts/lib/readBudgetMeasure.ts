// scripts/lib/readBudgetMeasure.ts
// measure:read-budget의 실행 — 운영 규모를 **count() 집계와 디렉터리 요약 2건**으로 재고, 모델(readBudgetModel.ts)에 넣는다.
//
// 읽기 가드(A7-014): 예전 측정은 돌봄코치 13개월·월 ±1일 근무·활성 대상자 문서를 `--yes` 없이 받아 1회 ≈7,000~9,000건이었다.
// 이제 1단계(count() ≈15건 + 디렉터리 2건)로 규모를 안 뒤 2단계의 예상 읽기를 **먼저 보여주고**, 문서를 받는 단계
// (`--detail` — 사회복지사 담당 분포)가 있거나 합이 상한(2,500)을 넘으면 `--yes` 없이는 멈춘다(`measurement-guard.js`).
// db는 Firestore Admin 핸들이지만 테스트가 가짜를 넣을 수 있게 쓰는 메서드만 쓴다.
import { FieldPath, type Firestore, type Query } from "firebase-admin/firestore";
import { CLIENT_DIRECTORY_DOC_ID } from "@/domain/access/clientDirectory";
import { DIRECTORIES_COLLECTION, WORKER_DIRECTORY_DOC_ID } from "@/domain/access/workerDirectory";
import { monthlyUsageWindow } from "@/server/cache/monthlyUsageCache";
import guardModule from "../measurement-guard.js";
import {
  ASSUMPTION_FLAGS,
  DEFAULT_ASSUMPTIONS,
  FREE_TIER_DAILY,
  SPIKE_WARN_RATIO,
  buildBudgetSummary,
  formatBudgetReport,
  gateBudget,
  gateSpikes,
  planDetailMeasurement,
  spikeEstimates,
  type BudgetAssumptions,
  type BudgetBaselines,
  type Headcount,
  type MeasurementStep,
} from "./readBudgetModel";
import { ANNUAL_LIMIT_SERVICE } from "@/domain/service/serviceRegistry";

type GuardResult = {
  total: number; needsConfirmation: boolean; confirmed: boolean; proceed: boolean; reasons: string[];
};
const guard = guardModule as unknown as {
  countQueryReads: (matched: number) => number;
  evaluateMeasurementReads: (input: { steps: MeasurementStep[]; argv?: string[] }) => GuardResult;
  formatMeasurementPlan: (steps: MeasurementStep[], result: GuardResult) => string[];
  measurementConfirmationError: (result: GuardResult) => Error;
};

/** 기본 추정 — 사회복지사 가시 대상자·지원인력 담당 대상자(`--detail --yes`로 잴 수 있다). */
const DEFAULT_STAFF_VISIBLE_CLIENTS = 15;
const DEFAULT_WORKER_ASSIGNED_CLIENTS = 2;

function getArg(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((value) => value.startsWith(prefix))?.slice(prefix.length);
}

function numberArg(argv: string[], name: string, fallback: number): number {
  const raw = getArg(argv, name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`--${name}는 0 이상의 숫자여야 합니다: ${raw}`);
  return value;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function shiftDate(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function monthBounds(year: number, month: number) {
  const from = `${year}-${pad2(month)}-01`;
  const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`;
  const to = shiftDate(nextMonth, -1);
  return { from, to, days: Number(to.slice(8, 10)) };
}

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
}

/** 동시에 수백 건의 count()를 띄우지 않도록 묶어서 돈다. */
async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function countOf(query: Query): Promise<number> {
  return (await query.count().get()).data().count;
}

/** 파생 요약의 항목 — 없으면 앱이 자가 치유하기 전이므로 멈춘다(원본 전체를 읽지 않는다). */
async function readDirectoryEntries(db: Firestore, id: string): Promise<Record<string, { roles?: string[] }>> {
  const data = (await db.collection(DIRECTORIES_COLLECTION).doc(id).get()).data();
  if (!data || !data.entries || typeof data.entries !== "object") {
    throw new Error(`directories/${id} 문서가 없습니다. 앱에 한 번 접속해 요약이 만들어진 뒤 다시 실행하세요.`);
  }
  return data.entries as Record<string, { roles?: string[] }>;
}

interface ReadBudgetRun {
  exitCode: number;
  /** 측정이 실제로 낸 읽기 추정(1단계 + 2단계) — 가드가 보여준 값과 같은 식. */
  plannedReads: number;
}

/**
 * 측정 실행. 가드에 걸리면 2단계 전에 오류를 던진다(1단계 count() ≈15건 + 디렉터리 2건만 쓴 상태).
 * @param log 출력(테스트가 가로챈다)
 */
export async function runReadBudgetMeasurement(
  db: Firestore,
  argv: string[],
  log: (line: string) => void = console.log,
): Promise<ReadBudgetRun> {
  const now = new Date();
  const year = Number(getArg(argv, "year") ?? now.getUTCFullYear());
  const month = Number(getArg(argv, "month") ?? now.getUTCMonth() + 1);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Usage: npm run measure:read-budget -- --year=2026 --month=11 [--detail] [--yes]");
  }
  const detail = argv.includes("--detail");
  const bounds = monthBounds(year, month);
  const from = shiftDate(bounds.from, -1);
  const to = shiftDate(bounds.to, 1);
  const schedules = db.collection("schedules");
  const users = db.collection("users");

  // ── 1단계: count() 집계와 디렉터리 2건 — 고정 ≈15읽기(+ 큰 범위는 1,000건당 1).
  const activeUser = (role: string) => users.where("roles", "array-contains", role).where("isActive", "==", true);
  const [admins, staff, coaches, workers, monthSchedules, monthTodos, monthCoachShifts, activeClients, activePatterns, unitPriceDocs, holidayDocs] =
    await Promise.all([
      countOf(activeUser("admin")),
      countOf(activeUser("staff")),
      countOf(activeUser("coach")),
      countOf(activeUser("worker")),
      countOf(schedules.where("date", ">=", from).where("date", "<=", to)),
      countOf(db.collection("todos").where("date", ">=", from).where("date", "<=", to)),
      countOf(db.collection("houseCoachShifts").where("date", ">=", from).where("date", "<=", to)),
      countOf(db.collection("clients").where("isActive", "==", true)),
      countOf(db.collection("patterns").where("isActive", "==", true)),
      countOf(db.collection("unitPrices").where("year", "==", year)),
      // 관리 개요의 subscribeHolidaysByYear와 같은 범위(문서 id = 날짜).
      countOf(db.collection("holidays")
        .where(FieldPath.documentId(), ">=", `${year}-01-01`)
        .where(FieldPath.documentId(), "<=", `${year}-12-31`)),
    ]);
  const workerEntries = await readDirectoryEntries(db, WORKER_DIRECTORY_DOC_ID);
  const clientEntries = await readDirectoryEntries(db, CLIENT_DIRECTORY_DOC_ID);
  const workerIds = Object.keys(workerEntries).filter((id) => (workerEntries[id].roles ?? []).includes("worker"));
  const clientIds = Object.keys(clientEntries);
  // 이미 쓴 읽기 — count()는 1,000건당 1(0건이어도 1), 디렉터리 2건.
  const stageOneReads = [admins, staff, coaches, workers, monthSchedules, monthTodos, monthCoachShifts, activeClients, activePatterns, unitPriceDocs, holidayDocs]
    .reduce((total, count) => total + guard.countQueryReads(count), 0) + 2;

  // ── 가드: 2단계를 시작하기 전에 예상 읽기를 보여준다.
  const window = monthlyUsageWindow(year);
  const steps: MeasurementStep[] = [
    { label: "1단계 count() 집계 · 디렉터리 2건(이미 읽음)", reads: stageOneReads },
    ...planDetailMeasurement({
      monthSchedules,
      windowMonths: window.length,
      workerIds: workerIds.length,
      clientIds: clientIds.length,
      activeClients,
      detail,
    }),
  ];
  const checked = guard.evaluateMeasurementReads({ steps, argv });
  guard.formatMeasurementPlan(steps, checked).forEach((line) => log(line));
  if (!checked.proceed) throw guard.measurementConfirmationError(checked);

  // ── 2단계: 스파이크(count()만).
  const perMonthCounts = await mapLimit(window, 4, (entry) => {
    const range = monthBounds(entry.year, entry.month);
    return countOf(schedules.where("date", ">=", shiftDate(range.from, -1)).where("date", "<=", range.to));
  });
  const careCoachCounts = await mapLimit(clientIds, 20, (id) => countOf(schedules
    .where("clientId", "==", id)
    .where("service", "==", ANNUAL_LIMIT_SERVICE)
    .where("date", ">=", `${year - 1}-12-31`)
    .where("date", "<=", `${year}-12-31`)));
  const workerMonthCounts = await mapLimit(workerIds, 20, (id) => countOf(schedules
    .where("workerId", "==", id)
    .where("date", ">=", from)
    .where("date", "<=", to)));

  // ── (선택) 담당 분포 — 문서를 받는다. 가드가 `--yes`를 확인했다.
  let staffVisibleClients = numberArg(argv, "staff-clients", DEFAULT_STAFF_VISIBLE_CLIENTS);
  let workerAssignedClients = numberArg(argv, "worker-clients", DEFAULT_WORKER_ASSIGNED_CLIENTS);
  let staffVisibleMeasured = false;
  if (detail) {
    const snap = await db.collection("clients").where("isActive", "==", true).select("assignedStaffIds").get();
    const perUser = new Map<string, number>();
    snap.forEach((docSnap) => {
      const assigned = (docSnap.get("assignedStaffIds") ?? []) as string[];
      assigned.forEach((uid) => perUser.set(uid, (perUser.get(uid) ?? 0) + 1));
    });
    // assignedStaffIds에는 사회복지사와 지원인력이 함께 들어 있다 — 인력 디렉터리에 있는 id가 지원인력이다.
    const workerSet = new Set(workerIds);
    const staffCounts = [...perUser].filter(([uid]) => !workerSet.has(uid)).map(([, count]) => count);
    const workerCounts = [...perUser].filter(([uid]) => workerSet.has(uid)).map(([, count]) => count);
    if (staffCounts.length > 0) {
      staffVisibleClients = percentile(staffCounts, 0.95);
      staffVisibleMeasured = true;
    }
    if (workerCounts.length > 0) workerAssignedClients = percentile(workerCounts, 0.95);
  }

  const baselines: BudgetBaselines = {
    year,
    month,
    daysInMonth: bounds.days,
    activeClients,
    activeWorkers: workers,
    monthSchedules,
    monthTodos,
    monthCoachShifts,
    activePatterns,
    unitPriceDocs,
    holidayDocs,
    staffVisibleClients,
    staffVisibleMeasured,
    workerAssignedClients,
  };
  const headcount: Headcount = {
    admins: numberArg(argv, "admins", admins),
    staff: numberArg(argv, "staff", staff),
    coaches: numberArg(argv, "coaches", coaches),
    workers: numberArg(argv, "workers", workers),
  };
  const assumptions = { ...DEFAULT_ASSUMPTIONS } as BudgetAssumptions;
  for (const key of Object.keys(ASSUMPTION_FLAGS) as Array<keyof BudgetAssumptions>) {
    const raw = getArg(argv, ASSUMPTION_FLAGS[key]);
    if (raw !== undefined) assumptions[key] = numberArg(argv, ASSUMPTION_FLAGS[key], 0);
  }
  // 펼치는 대상자 기본값은 사회복지사 가시 대상자(예전과 같이 담당 규모).
  if (getArg(argv, ASSUMPTION_FLAGS.clientsPerView) === undefined) assumptions.clientsPerView = staffVisibleClients;

  const summary = buildBudgetSummary(baselines, headcount, assumptions);
  log("");
  formatBudgetReport(summary).forEach((line) => log(line));

  const spikes = spikeEstimates({
    perMonthCounts,
    careCoachAnnualMax: Math.max(0, ...careCoachCounts),
    workerMonthMax: Math.max(0, ...workerMonthCounts),
  });
  log("");
  log("── 동작 1회 스파이크 (count() 실측) ──");
  log(`  S1 현황 이월 재계산 1요청(요청당 2달): ${spikes.usageRequest} — 예전 창 전체 동시 ${spikes.usageWindowBefore}`);
  log(`  S2 돌봄코치 저장이 더 읽는 연간 근무(대상자 최대): ${spikes.careCoachSave}`);
  log(`  S3 지원인력 1명 월 ±1일 근무(최대): ${spikes.workerMonth}`);

  const gate = gateBudget(summary);
  const spikeGate = gateSpikes(spikes);
  log("");
  log(`JSON_SUMMARY ${JSON.stringify({ ...summary, spikes, gate, spikeGate, measurementReads: checked.total })}`);

  // 종료 코드 = 평균일(경보 70% · 실패 100%) + 동작 1회 S2·S3(하루 10%). 월초 피크일과 S1은 안내만 한다.
  let exitCode = 0;
  if (gate.fail.length > 0) {
    log(`FAIL 평균일이 무료 한도를 넘습니다: ${gate.fail.join(", ")}`);
    exitCode = 1;
  } else if (gate.warn.length > 0) {
    log(`WARN 평균일이 경보선(한도의 70%)을 넘습니다 — 여유가 없습니다: ${gate.warn.join(", ")}`);
    exitCode = 1;
  }
  if (spikeGate.warn.length > 0) {
    log(`WARN 동작 1회가 하루 읽기의 ${SPIKE_WARN_RATIO * 100}%(${FREE_TIER_DAILY.reads * SPIKE_WARN_RATIO})를 넘습니다(${spikeGate.warn.join(", ")}) — 조회 창이 넓어진 회귀인지 보세요.`);
    exitCode = 1;
  }
  if (gate.peakOver.length > 0) {
    log(`NOTE 월초 피크일이 한도를 넘습니다(${gate.peakOver.join(", ")}) — 일괄 입력을 여러 날에 나누거나 묶음을 줄이세요. 종료 코드에는 들지 않습니다.`);
  }
  spikeGate.notes.forEach((note) => log(`NOTE ${note} — 공휴일 수정 뒤 등 드문 요청이라 종료 코드에는 들지 않습니다.`));
  return { exitCode, plannedReads: checked.total };
}
