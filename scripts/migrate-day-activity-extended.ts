// scripts/migrate-day-activity-extended.ts
/*
 * 주간활동(확장형) 폐지 마이그레이션
 *
 * 1. schedules / patterns: service "주간활동(확장형)" → "주간활동"
 * 2. clients: serviceLimits["주간활동(확장형)"] → dayActivityExtendedHours 필드로 이전
 *    (이 값은 이제 이용 시간 표시와 체크 판정에만 쓴다. 활동지원에서 빼는 시간은 그 해 정해진 값을
 *    복지부에서 뺀다 — clientLimits.ts · dayActivityExtendedDeduction.ts, A2-002)
 *
 * 서비스 이름은 급여·청구를 가른다 — 실제로 고칠 때는 문서마다 변경 전 값을 backups/migrations/에,
 * 실행 요약 1건을 auditLogs에 남긴다(scripts/lib/migrationRunner.ts).
 *
 * 자격증명은 서버 API와 동일한 환경변수를 쓴다(scripts/lib/firebaseAdmin.ts).
 *
 * 사용:
 *   npm run migrate:day-activity-extended -- --dry-run --yes   # 변경 없이 미리보기
 *   npm run migrate:day-activity-extended -- --yes             # 실제 변환 수행
 *
 * 중요: "주간활동(확장형)"을 제거한 코드를 배포하기 "전에" 실행할 것.
 * (미실행 시 해당 일정의 수정·패턴 적용이 invalid-schedule-input으로 거부된다.)
 */
import {
  FieldPath,
  FieldValue,
  type BulkWriter,
  type Firestore,
} from "firebase-admin/firestore";
import { getMigrationDb } from "./lib/firebaseAdmin";
import {
  commitScheduleUpdates,
  confirmEstimatedReads,
  openMigrationChangeLog,
  parseDryRun,
  recordMigrationAudit,
  runMigration,
  type MigrationChangeLog,
  type ScheduleCacheSourceRow,
  type ScheduleUpdate,
} from "./lib/migrationRunner";

const MIGRATION = "migrate:day-activity-extended";
const LEGACY_SERVICE = "주간활동(확장형)";
const TARGET_SERVICE = "주간활동";

/** 근무는 캐시 게이트·신호와 같은 배치로 커밋하도록 목록으로 돌려주고(`commitScheduleUpdates`), 패턴은 writer에 싣는다. */
async function migrateServiceField(
  db: Firestore,
  writer: BulkWriter,
  collection: "schedules" | "patterns",
  dryRun: boolean,
  changeLog: MigrationChangeLog,
): Promise<{ count: number; scheduleUpdates: ScheduleUpdate[] }> {
  const snap = await db.collection(collection).where("service", "==", LEGACY_SERVICE).get();
  const scheduleUpdates: ScheduleUpdate[] = [];
  snap.forEach((docSnap) => {
    console.log(`  [${dryRun ? "dry-run" : "update"}] ${collection}/${docSnap.id}: service → ${TARGET_SERVICE}`);
    changeLog.record({ path: `${collection}/${docSnap.id}`, before: { service: LEGACY_SERVICE }, after: { service: TARGET_SERVICE } });
    if (collection === "schedules") {
      scheduleUpdates.push({ ref: docSnap.ref, source: docSnap.data() as ScheduleCacheSourceRow, data: { service: TARGET_SERVICE } });
    } else if (!dryRun) {
      writer.update(docSnap.ref, { service: TARGET_SERVICE });
    }
  });
  return { count: snap.size, scheduleUpdates };
}

async function migrateClientLimits(
  db: Firestore,
  writer: BulkWriter,
  dryRun: boolean,
  changeLog: MigrationChangeLog,
): Promise<number> {
  const snap = await db.collection("clients").get();
  let updated = 0;
  snap.forEach((docSnap) => {
    const data = docSnap.data();
    const serviceLimits: unknown = data.serviceLimits;
    const legacyLimit =
      serviceLimits && typeof serviceLimits === "object"
        ? (serviceLimits as Record<string, unknown>)[LEGACY_SERVICE]
        : undefined;
    if (typeof legacyLimit !== "number") return;

    updated += 1;
    console.log(
      `  [${dryRun ? "dry-run" : "update"}] clients/${docSnap.id}: serviceLimits["${LEGACY_SERVICE}"]=${legacyLimit} → dayActivityExtendedHours=${legacyLimit}`,
    );
    changeLog.record({
      path: `clients/${docSnap.id}`,
      before: { [`serviceLimits.${LEGACY_SERVICE}`]: legacyLimit, dayActivityExtendedHours: data.dayActivityExtendedHours ?? null },
      after: { [`serviceLimits.${LEGACY_SERVICE}`]: null, dayActivityExtendedHours: legacyLimit },
    });
    if (!dryRun) {
      writer.update(
        docSnap.ref,
        new FieldPath("serviceLimits", LEGACY_SERVICE),
        FieldValue.delete(),
        new FieldPath("dayActivityExtendedHours"),
        legacyLimit,
      );
    }
  });
  return updated;
}

async function main(): Promise<void> {
  const dryRun = parseDryRun();
  const db = getMigrationDb();
  await confirmEstimatedReads([
    { label: `schedules (${LEGACY_SERVICE})`, query: db.collection("schedules").where("service", "==", LEGACY_SERVICE) },
    { label: `patterns (${LEGACY_SERVICE})`, query: db.collection("patterns").where("service", "==", LEGACY_SERVICE) },
    { label: "clients", query: db.collection("clients") },
  ]);
  const writer = db.bulkWriter();
  const now = new Date().toISOString();
  const changeLog = openMigrationChangeLog(MIGRATION, { dryRun, now });

  const { count: scheduleCount, scheduleUpdates } = await migrateServiceField(db, writer, "schedules", dryRun, changeLog);
  const { count: patternCount } = await migrateServiceField(db, writer, "patterns", dryRun, changeLog);
  const clientCount = await migrateClientLimits(db, writer, dryRun, changeLog);

  if (!dryRun) await writer.close();
  changeLog.close();
  // 서비스명이 바뀌면 급여·현황·달력 캐시가 모두 달라진다 — 근무 갱신과 같은 배치로 저장 경로와 같은 키를 올린다.
  if (!dryRun) await commitScheduleUpdates(db, scheduleUpdates, now);
  await recordMigrationAudit(db, MIGRATION, changeLog, { dryRun, now });

  console.log("");
  console.log(`schedules ${scheduleCount} / patterns ${patternCount} / clients ${clientCount} 변환 대상`);
  if (changeLog.file) console.log(`변경 전 값: ${changeLog.file} (만든 사람만 읽을 수 있음)`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
