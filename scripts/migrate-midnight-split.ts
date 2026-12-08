// scripts/migrate-midnight-split.ts
/*
 * 자정 분할(splitBonusAtMidnight) 백필 마이그레이션
 *
 * 대상자 문서의 `splitBonusAtMidnight` 설정을 활동지원·자부담 근무 문서로 내려쓰고(denormalize),
 * 그 설정이 바뀐 만큼 가산 일 4h 캡을 다시 배분해 `bonusHours`를 맞춘다. 대상자 설정을 바꿔도 서버(`src/server/routes/clients.ts`)는
 * 근무를 고치지 않으므로 이 스크립트를 돌린다.
 *
 * 계획은 `src/domain/schedule/scheduleRecalcPlan.ts`(재계산 스크립트와 같은 함수 — 분할 여부는 **대상자**에서 읽는다)다.
 * ⚠️ 분할 대상자가 0명이어도 끝까지 돈다 — 설정을 모두 끈 뒤 근무에 남은 `true` 사본과 그 가산을 되돌려야 한다.
 * ⚠️ 배분은 **전체 활동지원·자부담 근무**로 한다 — 캡이 같은 근무자의 형제 근무와 공유되므로, split 대상자의 근무만 넣으면
 *    형제 몫이 빠져 잘못 배분된다. 문서 갱신은 값이 실제로 바뀐 것만 한다.
 *
 * 근무 갱신과 캐시 게이트·달력 신호는 같은 배치로 커밋한다(`commitScheduleUpdates`). 실제로 고칠 때는 문서마다 변경 전 값을
 * backups/migrations/에, 실행 요약 1건을 auditLogs에 남긴다(scripts/lib/migrationRunner.ts).
 *
 * 자격증명은 서버 API와 동일한 환경변수를 쓴다(scripts/lib/firebaseAdmin.ts).
 * `FIRESTORE_EMULATOR_HOST`가 있으면 에뮬레이터에 붙는다.
 *
 * 사용:
 *   npm run migrate:midnight-split -- --dry-run --yes   # 변경 없이 미리보기
 *   npm run migrate:midnight-split -- --yes             # 실제 변환 수행
 */
import type { DocumentData, DocumentReference } from "firebase-admin/firestore";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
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
import { planScheduleRecalc, RECALC_SERVICES, type RecalcScheduleRow } from "@/domain/schedule/scheduleRecalcPlan";

const MIGRATION = "migrate:midnight-split";

/** 가산 일 4h 캡을 공유하는 서비스(활동지원·자부담) — 캡 배분은 이 둘을 함께 봐야 성립한다. */
const TYPE_A_SERVICES = RECALC_SERVICES.filter(isTypeABonusService);

interface ScheduleRow extends RecalcScheduleRow {
  ref: DocumentReference;
  /** 문서에 지금 저장된 값 그대로 — 변경 기록의 before */
  stored: DocumentData;
}

const asString = (value: unknown): string => (typeof value === "string" ? value : "");
const asNumber = (value: unknown): number => (typeof value === "number" ? value : 0);

async function main(): Promise<void> {
  const dryRun = parseDryRun();
  const db = getMigrationDb();
  await confirmEstimatedReads([
    { label: "clients (splitBonusAtMidnight)", query: db.collection("clients").where("splitBonusAtMidnight", "==", true) },
    { label: `schedules (${TYPE_A_SERVICES.join("·")})`, query: db.collection("schedules").where("service", "in", TYPE_A_SERVICES) },
    { label: "holidays", query: db.collection("holidays") },
  ]);

  const [clientSnap, scheduleSnap, holidaySnap] = await Promise.all([
    db.collection("clients").where("splitBonusAtMidnight", "==", true).get(),
    db.collection("schedules").where("service", "in", TYPE_A_SERVICES).get(),
    db.collection("holidays").get(),
  ]);
  const splitClientIds = new Set(clientSnap.docs.map((doc) => doc.id));
  const rows: ScheduleRow[] = scheduleSnap.docs.map((docSnap) => {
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
  });
  const plan = planScheduleRecalc(rows, { splitClientIds, holidaySet: new Set(holidaySnap.docs.map((doc) => doc.id)) });

  const now = new Date().toISOString();
  const affectedMonths = new Set<string>();
  const changeLog = openMigrationChangeLog(MIGRATION, { dryRun, now });
  const scheduleUpdates: ScheduleUpdate[] = [];
  for (const { row, after, message } of plan) {
    affectedMonths.add(monthOf(row.date));
    console.log(`  [${dryRun ? "dry-run" : "update"}] schedules/${row.id} (${row.date} ${row.service}): ${message}`);
    // null = 필드 지움. 쓰기 목록에 넣기 전에 변경 전 값을 기록한다.
    changeLog.record({ path: `schedules/${row.id}`, before: pickBefore(row.stored, Object.keys(after)), after });
    scheduleUpdates.push({ ref: row.ref, source: row, data: { ...toUpdateData(after), updatedAt: now, updatedBy: MIGRATION } });
  }
  changeLog.close();

  // 자부담 명세서·현황(조직 단위)과 달력(대상자)·지원인력 달력(근무자) 캐시 게이트와 달력 신호를 근무 갱신과 같은 배치로 올린다.
  if (!dryRun) await commitScheduleUpdates(db, scheduleUpdates, now);
  await recordMigrationAudit(db, MIGRATION, changeLog, { dryRun, now });

  console.log("");
  console.log(`splitBonusAtMidnight 대상자 ${splitClientIds.size}명 / 활동지원·자부담 ${rows.length}건 검사 / ${plan.length}건 조정 대상`);
  if (affectedMonths.size > 0) {
    console.log(`캐시 무효화 대상 월(${affectedMonths.size}): ${[...affectedMonths].sort().join(", ")}`);
  }
  if (changeLog.file) console.log(`변경 전 값: ${changeLog.file} (만든 사람만 읽을 수 있음)`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
