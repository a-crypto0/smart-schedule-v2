// scripts/migrate-recalc-surcharge-break.ts
/*
 * 실근무·가산 시간 재계산 (휴게 공제 · 30분 격자 · 가산 일 4h 캡 · 근로기준법 가산)
 *
 * 저장된 `hours`·`bonusHours`를 지금 규칙으로 다시 계산한다. 계획은 `src/domain/schedule/scheduleRecalcPlan.ts`(관리 › 데이터의 '근무 다시 계산'과 같은 함수 —
 * `calcWork`·가산 캡 배분)이고, 자정 분할 여부는 대상자 문서에서 읽는다.
 *  1) 활동지원·자부담 — 일 4h 캡을 근무자·날짜 그룹으로 다시 배분해 `bonusHours`(와 자정 분할 사본)를 쓴다. `hours`는 그대로.
 *  2) 방문요양·방문목욕·돌봄코치·일용근로 — `calcWork`로 `hours`(휴게 공제 후 실근무)와 `bonusHours`를 쓴다.
 * 돌봄코치를 고쳤으면 끝에 한도 넘침을 **알리기만** 한다 — 인력의 그 달 60시간 이상, 대상자의 연간 한도 넘침(`src/domain/schedule/careCoachLimitReport.ts`).
 *
 * 다시 계산하는 방식이라 여러 번 실행해도 같은 결과가 나온다(멱등). 근무 갱신과 캐시 게이트·달력 신호는 같은 배치로 커밋한다
 * (`commitScheduleUpdates`). 실제로 고칠 때는 문서마다 변경 전 값을 backups/migrations/에 남기고(만든 사람만 읽음), 실행 요약 1건을
 * auditLogs(관리 › 변경 이력)에 남긴다 — 바뀐 문서가 없으면 둘 다 남기지 않는다(scripts/lib/migrationRunner.ts).
 *
 * ⚠ 범위를 주지 않으면 전 기간을 읽고 고친다 — 정산이 끝난 지난 급여에 닿고, 1년치면 하루 읽기 한도를 넘을 수 있다.
 *   정산이 끝난 달은 `--from`으로 빼고, 먼저 --dry-run으로 본다(예상 읽기를 먼저 보인다 — dry-run도 같은 양을 읽는다).
 *
 * 자격증명은 서버 API와 동일한 환경변수를 쓴다(scripts/lib/firebaseAdmin.ts).
 * `FIRESTORE_EMULATOR_HOST`가 있으면 에뮬레이터에 붙는다.
 *
 * 사용(--from·--to = 그 날짜에 걸친 근무 — 시작일이 범위 안이거나 --from 전날 밤 시작해 넘어온 근무, 양 끝 포함 ·
 *      --services 기본은 다시 계산할 수 있는 6개 전부 · '='로 붙여 적는다 — 띄어 쓰면 멈춘다):
 *   npm run migrate:recalc-surcharge-break -- --from=2026-12-01 --services=돌봄코치,일용근로 --dry-run --yes   # 미리보기
 *   npm run migrate:recalc-surcharge-break -- --from=2026-12-01 --services=돌봄코치,일용근로 --yes             # 실제 변환
 */
import { FieldPath, type DocumentData, type DocumentReference, type Firestore, type Query } from "firebase-admin/firestore";
import { resolveCareCoachAnnualLimit, scheduleAttributedYears } from "@/domain/schedule/careCoachLimit";
import { getMigrationDb } from "./lib/firebaseAdmin";
import {
  commitScheduleUpdates,
  confirmEstimatedReads,
  monthOf,
  openMigrationChangeLog,
  parseDryRun,
  pickBefore,
  recordMigrationAudit,
  runMigration,
  toUpdateData,
  type ScheduleUpdate,
} from "./lib/migrationRunner";
import {
  holidayReadRange,
  planScheduleRecalc,
  scheduleReadRange,
  type RecalcRange,
  type RecalcScheduleRow,
  type RecalcUpdate,
} from "@/domain/schedule/scheduleRecalcPlan";
import {
  CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS,
  findClientAnnualOverLimit,
  findWorkerMonthlyOverCap,
  withPlannedHours,
} from "@/domain/schedule/careCoachLimitReport";
import { parseRecalcArgs } from "./lib/recalcArgs";
import { ANNUAL_LIMIT_SERVICE } from "@/domain/service/serviceRegistry";

const MIGRATION = "migrate:recalc-surcharge-break";

interface ScheduleRow extends RecalcScheduleRow {
  ref: DocumentReference;
  /** 문서에 지금 저장된 값 그대로 — 변경 기록의 before */
  stored: DocumentData;
}

const asString = (value: unknown): string => (typeof value === "string" ? value : "");
const asNumber = (value: unknown): number => (typeof value === "number" ? value : 0);

function toRow(docSnap: FirebaseFirestore.QueryDocumentSnapshot): ScheduleRow {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    ref: docSnap.ref,
    clientId: asString(data.clientId),
    workerId: asString(data.workerId),
    date: asString(data.date),
    startTime: asString(data.startTime),
    endTime: asString(data.endTime),
    isOvernightEnd: data.isOvernightEnd === true,
    service: asString(data.service),
    hours: asNumber(data.hours),
    bonusHours: asNumber(data.bonusHours),
    storedSplit: data.splitBonusAtMidnight === true,
    stored: data,
  };
}

/** 근무 조회 — 서비스 `in` + 시작일 범위는 색인 `schedules (service, date)`를 쓴다. */
function schedulesQuery(db: Firestore, services: string[], range: RecalcRange): Query {
  let query: Query = db.collection("schedules").where("service", "in", services);
  if (range.from) query = query.where("date", ">=", range.from);
  if (range.to) query = query.where("date", "<=", range.to);
  return query;
}

/** 공휴일 원본(문서 id = 날짜) — 범위가 있으면 그 날짜들만. */
function holidaysQuery(db: Firestore, range: RecalcRange): Query {
  let query: Query = db.collection("holidays");
  if (range.from) query = query.where(FieldPath.documentId(), ">=", range.from);
  if (range.to) query = query.where(FieldPath.documentId(), "<=", range.to);
  return query;
}

/** 대상자의 그 해 돌봄코치 근무 — 저장 판정(`src/server/schedules/scheduleSaveReads.ts`)과 같은 조회. */
function annualPoolQuery(db: Firestore, clientId: string, year: string): Query {
  return db.collection("schedules")
    .where("clientId", "==", clientId)
    .where("service", "==", ANNUAL_LIMIT_SERVICE)
    .where("date", ">=", `${Number(year) - 1}-12-31`)
    .where("date", "<=", `${year}-12-31`);
}

function describeRange(range: RecalcRange): string {
  if (!range.from && !range.to) return "전 기간";
  return `${range.from ?? "처음"} ~ ${range.to ?? "끝"}`;
}

/**
 * 돌봄코치 한도 넘침 알림(설계 E41 — 고치지 않는다). 인력의 달 합은 이미 읽은 근무로, 대상자 연간은 실근무가 바뀐 돌봄코치 근무의
 * (대상자, 해)마다 그 해 근무를 다시 읽어 센다 — 읽을 수를 먼저 보인다.
 */
async function reportCareCoachLimits(
  db: Firestore,
  rows: readonly ScheduleRow[],
  plan: ReadonlyArray<RecalcUpdate<ScheduleRow>>,
  range: RecalcRange,
): Promise<void> {
  const careCoachChanges = plan.filter(({ row, after }) => row.service === "돌봄코치" && "hours" in after);
  if (careCoachChanges.length === 0) return;

  console.log("");
  console.log(`돌봄코치 한도 확인(알림만 — 고치지 않는다):`);
  const monthly = findWorkerMonthlyOverCap(withPlannedHours(rows, plan), range);
  if (monthly.length === 0) console.log(`  인력의 그 달 ${CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS}시간 이상: 없음`);
  for (const item of monthly) {
    console.log(`  인력 ${item.workerId} ${item.month}: ${item.hours}시간${item.partial ? " (고친 범위가 그 달 일부라 실제로는 더 많을 수 있다)" : ""}`);
  }

  const keys = [...new Set(careCoachChanges.flatMap(({ row }) => scheduleAttributedYears(row).map((year) => `${row.clientId}|${year}`)))];
  const queries = keys.map((key) => {
    const [clientId, year] = key.split("|");
    return { clientId, year, query: annualPoolQuery(db, clientId, year) };
  });
  const counts = await Promise.all(queries.map(async ({ query }) => (await query.count().get()).data().count));
  const clientIds = [...new Set(queries.map(({ clientId }) => clientId))];
  console.log(`  대상자 연간 한도 — 추가 읽기 ${counts.reduce((sum, count) => sum + count, 0) + clientIds.length}건(대상자 ${clientIds.length}명)`);
  const [clientSnaps, poolSnaps] = await Promise.all([
    db.getAll(...clientIds.map((id) => db.collection("clients").doc(id))),
    Promise.all(queries.map(({ query }) => query.get())),
  ]);
  const limits = new Map(clientSnaps.map((snap) => [snap.id, resolveCareCoachAnnualLimit(snap.data() ?? {})]));
  const annual = findClientAnnualOverLimit(queries.map(({ clientId, year }, index) => ({
    clientId,
    year,
    limitHours: limits.get(clientId) ?? null,
    pool: withPlannedHours(poolSnaps[index].docs.map(toRow), plan),
  })));
  if (annual.length === 0) console.log("  대상자 연간 한도 넘침: 없음");
  for (const item of annual) {
    console.log(item.limitHours === null
      ? `  대상자 ${item.clientId} ${item.year}: 연간 한도 값이 잘못됨(누계 ${item.usedHours}시간) — 대상자 설정에서 고친다`
      : `  대상자 ${item.clientId} ${item.year}: 누계 ${item.usedHours}시간 > 한도 ${item.limitHours}시간`);
  }
}

async function main(): Promise<void> {
  const dryRun = parseDryRun();
  const { range, services } = parseRecalcArgs(process.argv);
  const db = getMigrationDb();
  const readRange = scheduleReadRange(range);
  const splitClients = db.collection("clients").where("splitBonusAtMidnight", "==", true);
  console.log(`고칠 근무: ${describeRange(range)}에 걸친 근무${range.from ? "(전날 밤 시작해 넘어온 근무 포함)" : ""} · ${services.join("·")}`);
  await confirmEstimatedReads([
    { label: `schedules (${services.join("·")}, ${describeRange(readRange)})`, query: schedulesQuery(db, services, readRange) },
    { label: "clients (splitBonusAtMidnight)", query: splitClients },
    { label: "holidays", query: holidaysQuery(db, holidayReadRange(range)) },
  ]);

  const [scheduleSnap, clientSnap, holidaySnap] = await Promise.all([
    schedulesQuery(db, services, readRange).get(),
    splitClients.get(),
    holidaysQuery(db, holidayReadRange(range)).get(),
  ]);
  const rows = scheduleSnap.docs.map(toRow);
  const plan = planScheduleRecalc(rows, {
    splitClientIds: new Set(clientSnap.docs.map((doc) => doc.id)),
    holidaySet: new Set(holidaySnap.docs.map((doc) => doc.id)),
    range,
  });

  const now = new Date().toISOString();
  const changeLog = openMigrationChangeLog(MIGRATION, { dryRun, now });
  const scheduleUpdates: ScheduleUpdate[] = [];
  const affectedMonths = new Set<string>();
  for (const { row, after, message } of plan) {
    affectedMonths.add(monthOf(row.date));
    console.log(`  [${dryRun ? "dry-run" : "update"}] schedules/${row.id} (${row.date} ${row.service}): ${message}`);
    changeLog.record({ path: `schedules/${row.id}`, before: pickBefore(row.stored, Object.keys(after)), after });
    scheduleUpdates.push({ ref: row.ref, source: row, data: { ...toUpdateData(after), updatedAt: now, updatedBy: MIGRATION } });
  }
  changeLog.close();

  if (!dryRun) await commitScheduleUpdates(db, scheduleUpdates, now);
  await recordMigrationAudit(db, MIGRATION, changeLog, { dryRun, now });

  console.log("");
  console.log(`읽은 근무 ${rows.length}건(고칠 범위 앞뒤 여유 포함) / ${plan.length}건 조정 대상`);
  if (affectedMonths.size > 0) {
    console.log(`캐시 무효화 대상 월(${affectedMonths.size}): ${[...affectedMonths].sort().join(", ")}`);
  }
  if (changeLog.file) console.log(`변경 전 값: ${changeLog.file} (만든 사람만 읽을 수 있음)`);
  // 고친 값은 이미 커밋됐다 — 알림 계산이 실패해도 실행 결과는 그대로라 실패로 끝내지 않는다.
  await reportCareCoachLimits(db, rows, plan, range).catch((error: unknown) => {
    console.warn("돌봄코치 한도 확인을 끝내지 못했습니다(고친 값은 그대로):", error);
  });
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
