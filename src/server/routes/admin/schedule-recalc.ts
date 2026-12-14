// src/server/routes/admin/schedule-recalc.ts
// 관리 › 데이터의 '근무 다시 계산'(설계 E32 서버 몫 — D10-07). 고른 날짜에 걸친 근무의 저장된 실근무·가산을 지금 규칙으로 다시 계산한다.
// 계획은 운영 스크립트와 같은 `planScheduleRecalc`(`src/domain/schedule/scheduleRecalcPlan.ts`)이고, 쓰기는 근무 갱신과 캐시 게이트·달력 신호를
// 같은 배치로(`commitScheduleUpdateBatches`). 스크립트를 돌릴 수 없는 운영자가 휴게 새 규칙(D6-12)·공휴일 변경 뒤에 화면에서 고친다.
//
// 두 단계: `apply`가 없으면 **미리 보기**(읽기만 — 바뀔 근무·돌봄코치 한도 알림), `apply: true`면 다시 읽고 다시 계획해 고친다
// (미리 본 뒤 누가 근무를 고쳤을 수 있다). 고칠 때는 읽은 문서의 `updateTime`을 조건으로 걸어, 그 사이 바뀐 근무가 든 배치는 쓰지 않고
// 건너뛴 건수로 알린다 — 다시 실행하면 그때 값으로 고친다(멱등).
//
// 읽기: 근무는 고른 서비스·읽는 범위(앞 3일·뒤 2일 여유)만 — 먼저 count()로 세어 `MAX_RECALC_SCHEDULE_READS`를 넘으면 400.
// 공휴일은 저장 경로와 같은 연 색인(`fetchHolidaySet`), 자정 분할은 대상자에서(`clients.splitBonusAtMidnight == true`).
import { NextRequest, NextResponse } from "next/server";
import { buildScheduleRecalcAuditLog } from "@/domain/audit/auditLog";
import {
  CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS,
  findClientAnnualOverLimit,
  findWorkerMonthlyOverCap,
  withPlannedHours,
} from "@/domain/schedule/careCoachLimitReport";
import { resolveCareCoachAnnualLimit, scheduleAttributedYears } from "@/domain/schedule/careCoachLimit";
import { isValidDateString } from "@/domain/schedule/scheduleMutation";
import {
  SCHEDULE_RECALC_PREVIEW_ITEM_LIMIT,
  type ScheduleRecalcPreview,
  type ScheduleRecalcPreviewItem,
  type ScheduleRecalcResult,
} from "@/domain/schedule/scheduleRecalcApi";
import {
  holidayReadRange,
  MAX_RECALC_RANGE_DAYS,
  MAX_RECALC_SCHEDULE_READS,
  normalizeRecalcServices,
  planScheduleRecalc,
  recalcRangeDays,
  scheduleReadRange,
  type RecalcScheduleRow,
  type RecalcUpdate,
} from "@/domain/schedule/scheduleRecalcPlan";
import { fetchHolidaySet } from "@/server/cache/reportCacheStore";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { FieldValue, type DocumentData, type DocumentReference, type Firestore, type Timestamp } from "@/server/firebase/firestore";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { readJsonBody } from "@/server/http/jsonBody";
import {
  commitScheduleUpdateBatches,
  emptyScheduleUpdateProgress,
} from "@/server/schedules/scheduleUpdateBatches";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { ANNUAL_LIMIT_SERVICE, hasAnnualLimit } from "@/domain/service/serviceRegistry";
import { meterRoute } from "@/server/firebase/readMeter";

/** 미리 보기·실행을 합쳐 관리자 1명이 1시간에 부를 수 있는 횟수 — 1회가 근무 최대 3,000건을 읽는다. */
const RECALC_RATE_LIMIT = { maxAttempts: 20, windowMs: 60 * 60 * 1000 };

interface RecalcRequest {
  range: { from: string; to: string };
  services: string[];
  apply: boolean;
}

function parseRecalcRequest(body: Record<string, unknown>): RecalcRequest {
  const { from, to, services, apply } = body;
  if (typeof from !== "string" || typeof to !== "string" || !isValidDateString(from) || !isValidDateString(to) || from > to) {
    throw new Error("invalid-recalc-range");
  }
  if (recalcRangeDays({ from, to }) > MAX_RECALC_RANGE_DAYS) throw new Error("invalid-recalc-range");
  if (!Array.isArray(services) || !services.every((service) => typeof service === "string")) throw new Error("invalid-recalc-services");
  const normalized = normalizeRecalcServices(services);
  if (!("services" in normalized)) throw new Error("invalid-recalc-services");
  if (apply !== undefined && typeof apply !== "boolean") throw new Error("invalid-recalc-apply");
  return { range: { from, to }, services: normalized.services, apply: apply === true };
}

interface RecalcRow extends RecalcScheduleRow {
  ref: DocumentReference;
  /** 읽은 때의 문서 시각 — 고칠 때 조건으로 건다 */
  updateTime: Timestamp;
  clientName: string;
  workerName: string;
}

interface ScheduleSnapshot {
  id: string;
  ref: DocumentReference;
  updateTime: Timestamp;
  data(): DocumentData;
}

const asString = (value: unknown): string => (typeof value === "string" ? value : "");
const asNumber = (value: unknown): number => (typeof value === "number" ? value : 0);

function toRow(snap: ScheduleSnapshot): RecalcRow {
  const data = snap.data();
  return {
    id: snap.id,
    ref: snap.ref,
    updateTime: snap.updateTime,
    clientId: asString(data.clientId),
    workerId: asString(data.workerId),
    clientName: asString(data.clientName),
    workerName: asString(data.workerName),
    date: asString(data.date),
    startTime: asString(data.startTime),
    endTime: asString(data.endTime),
    isOvernightEnd: data.isOvernightEnd === true,
    service: asString(data.service),
    hours: asNumber(data.hours),
    bonusHours: asNumber(data.bonusHours),
    storedSplit: data.splitBonusAtMidnight === true,
  };
}

function yearsBetween(from: string, to: string): number[] {
  const years: number[] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) years.push(year);
  return years;
}

/** 읽고 계획한다 — 미리 보기와 실행이 같은 함수. 근무 수가 상한을 넘으면 읽기 전에 멈춘다(count()는 1,000건당 1읽기). */
async function loadRecalcPlan(db: Firestore, { range, services }: RecalcRequest) {
  const read = scheduleReadRange(range);
  const query = db.collection("schedules")
    .where("service", "in", services)
    .where("date", ">=", read.from ?? range.from)
    .where("date", "<=", read.to ?? range.to);
  const count = (await query.count().get()).data().count;
  if (count > MAX_RECALC_SCHEDULE_READS) throw new Error("invalid-recalc-too-many");
  const holidays = holidayReadRange(range);
  const [scheduleSnap, splitSnap, holidaySets] = await Promise.all([
    query.get(),
    db.collection("clients").where("splitBonusAtMidnight", "==", true).get(),
    Promise.all(yearsBetween(holidays.from ?? range.from, holidays.to ?? range.to).map((year) => fetchHolidaySet(db, year))),
  ]);
  const rows = scheduleSnap.docs.map(toRow);
  const plan = planScheduleRecalc(rows, {
    splitClientIds: new Set(splitSnap.docs.map((doc) => doc.id)),
    holidaySet: new Set(holidaySets.flatMap((set) => [...set])),
    range,
  });
  return { rows, plan };
}

function previewItem({ row, after }: RecalcUpdate<RecalcRow>): ScheduleRecalcPreviewItem {
  return {
    id: row.id,
    date: row.date,
    service: row.service,
    clientName: row.clientName,
    workerName: row.workerName,
    startTime: row.startTime,
    endTime: row.endTime,
    hoursBefore: row.hours,
    hoursAfter: typeof after.hours === "number" ? after.hours : row.hours,
    bonusBefore: row.bonusHours,
    bonusAfter: typeof after.bonusHours === "number" ? after.bonusHours : "bonusHours" in after ? 0 : row.bonusHours,
    splitOnly: !("hours" in after) && !("bonusHours" in after),
  };
}

/**
 * 돌봄코치 한도 알림(설계 E41 — 고치지 않는다). 실근무가 바뀌는 돌봄코치 근무가 있을 때만: 인력의 그 달 60시간 이상은 읽은 근무로,
 * 대상자 연간 한도는 (대상자, 해)마다 그 해 돌봄코치 근무를 저장 판정과 같은 조회로 더 읽는다.
 */
async function careCoachWarnings(
  db: Firestore,
  rows: readonly RecalcRow[],
  plan: ReadonlyArray<RecalcUpdate<RecalcRow>>,
  range: RecalcRequest["range"],
): Promise<Pick<ScheduleRecalcPreview["warnings"], "workerMonthly" | "clientAnnual">> {
  const changes = plan.filter(({ row, after }) => hasAnnualLimit(row.service) && "hours" in after && row.clientId);
  if (changes.length === 0) return { workerMonthly: [], clientAnnual: [] };
  const workerNames = new Map(rows.map((row) => [row.workerId, row.workerName]));
  const workerMonthly = findWorkerMonthlyOverCap(withPlannedHours(rows, plan), range)
    .map((item) => ({ ...item, workerName: workerNames.get(item.workerId) ?? "" }));

  const keys = [...new Set(changes.flatMap(({ row }) => scheduleAttributedYears(row).map((year) => `${row.clientId}|${year}`)))];
  const pools = keys.map((key) => {
    const [clientId, year] = key.split("|");
    const query = db.collection("schedules")
      .where("clientId", "==", clientId)
      .where("service", "==", ANNUAL_LIMIT_SERVICE)
      .where("date", ">=", `${Number(year) - 1}-12-31`)
      .where("date", "<=", `${year}-12-31`);
    return { clientId, year, query };
  });
  const clientIds = [...new Set(pools.map(({ clientId }) => clientId))];
  const [clientSnaps, poolSnaps] = await Promise.all([
    db.getAll(...clientIds.map((id) => db.collection("clients").doc(id))),
    Promise.all(pools.map(({ query }) => query.get())),
  ]);
  const clients = new Map(clientSnaps.map((snap) => [snap.id, snap.data() ?? {}]));
  const clientAnnual = findClientAnnualOverLimit(pools.map(({ clientId, year }, index) => ({
    clientId,
    year,
    limitHours: resolveCareCoachAnnualLimit(clients.get(clientId) ?? {}),
    pool: withPlannedHours(poolSnaps[index].docs.map(toRow), plan),
  }))).map((item) => ({ ...item, clientName: asString(clients.get(item.clientId)?.name) }));
  return { workerMonthly, clientAnnual };
}

function countBy<T>(items: readonly T[], keyOf: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[keyOf(item)] = (counts[keyOf(item)] ?? 0) + 1;
  return counts;
}

async function preview(db: Firestore, request: RecalcRequest): Promise<ScheduleRecalcPreview> {
  const { rows, plan } = await loadRecalcPlan(db, request);
  const sorted = [...plan].sort((a, b) => a.row.date.localeCompare(b.row.date) || a.row.startTime.localeCompare(b.row.startTime));
  // 알림은 덤이다 — 계산하지 못해도 미리 보기는 그대로 보인다(실패했다는 표시와 함께).
  const warnings = await careCoachWarnings(db, rows, plan, request.range)
    .then((result) => ({ ...result, failed: false }))
    .catch((error: unknown): Omit<ScheduleRecalcPreview["warnings"], "workerMonthlyLimitHours"> => {
      console.error("[schedule-recalc] 돌봄코치 한도 알림 실패", error);
      return { workerMonthly: [], clientAnnual: [], failed: true };
    });
  return {
    applied: false,
    readCount: rows.length,
    changeCount: plan.length,
    byService: countBy(plan, ({ row }) => row.service),
    months: [...new Set(plan.map(({ row }) => row.date.slice(0, 7)))].sort(),
    items: sorted.slice(0, SCHEDULE_RECALC_PREVIEW_ITEM_LIMIT).map(previewItem),
    warnings: { ...warnings, workerMonthlyLimitHours: CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS },
  };
}

async function apply(db: Firestore, request: RecalcRequest, actor: { uid: string; name: string }): Promise<ScheduleRecalcResult> {
  const { plan } = await loadRecalcPlan(db, request);
  const now = new Date().toISOString();
  const updates = plan.map(({ row, after }) => ({
    ref: row.ref,
    source: row,
    lastUpdateTime: row.updateTime,
    data: {
      ...Object.fromEntries(Object.entries(after).map(([field, value]) => [field, value === null ? FieldValue.delete() : value])),
      updatedAt: now,
      updatedBy: actor.uid,
    },
  }));
  const progress = emptyScheduleUpdateProgress();
  let failure: unknown = null;
  try {
    await commitScheduleUpdateBatches(db, updates, now, progress);
  } catch (error) {
    failure = error;
  }
  // 커밋한 배치가 있으면 도중에 실패했어도 남긴다 — 무엇이 바뀌었는지 변경 이력에서 보여야 한다.
  if (progress.committed > 0) {
    const log = buildScheduleRecalcAuditLog({ ...actor, role: "admin" }, {
      ...request.range,
      services: request.services,
      changedCount: progress.committed,
      skippedCount: progress.skipped,
      incomplete: failure !== null,
    }, new Date().toISOString());
    await db.collection("auditLogs").doc().set(log).catch((error: unknown) => {
      console.error("[schedule-recalc] 변경 이력을 남기지 못했습니다", error);
    });
  }
  if (failure !== null) throw failure;
  return {
    applied: true,
    changeCount: plan.length,
    updatedCount: progress.committed,
    skippedCount: progress.skipped,
    months: [...new Set(plan.map(({ row }) => row.date.slice(0, 7)))].sort(),
  };
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/admin/schedule-recalc");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"), { checkRevoked: true });
    const body = await readJsonBody(request);
    const parsed = parseRecalcRequest(body as Record<string, unknown>);
    const db = getAdminDb();
    await consumeScopedRateLimit(db, "schedule-recalc", actor.uid, new Date().toISOString(), RECALC_RATE_LIMIT);
    return NextResponse.json(parsed.apply ? await apply(db, parsed, actor) : await preview(db, parsed));
  } catch (error) {
    return apiErrorResponse(error);
  }
}
