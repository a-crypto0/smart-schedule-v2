// scripts/migrate-recalc-surcharge-break.ts
/*
 * 실근무·가산 시간 백필 마이그레이션 (30분 격자 · 공휴일 가산 반올림 · 휴게 공제 비례)
 *
 * 계산은 **전부 도메인 함수를 그대로 쓴다**(`@/domain/schedule/workCalculation`의 calcWork, `typeABonusAllocation`의 가산 캡 배분). 예전에는 이 파일이
 * `.js`라 TS를 import할 수 없어 계산식 미러(147줄)를 들고 있었고, 도메인이 바뀔 때마다
 * 손으로 맞춰야 했다. tsx 러너를 도입하면서 미러를 지웠다.
 *
 * 하는 일:
 *  1) 활동지원·자부담 — `allocateTypeADayBonusMinutes`로 일 4h 캡을 근무자·날짜 단위로
 *     재배분해 `bonusHours`를 다시 쓴다. (`hours`는 건드리지 않는다)
 *  2) 돌봄코치·일용근로 — `calcWork`로 `hours`(휴게 공제 후 실근무)와 `bonusHours`를 다시 쓴다.
 *
 * 전체 재계산 방식이라 여러 번 실행해도 같은 결과가 나온다(멱등).
 * 실제로 고칠 때는 문서마다 변경 전 값을 backups/migrations/에 남기고(만든 사람만 읽음), 실행 요약 1건을
 * auditLogs(관리 › 변경 이력)에 남긴다 — 바뀐 문서가 없으면 둘 다 남기지 않는다(scripts/lib/migrationRunner.ts).
 *
 * ⚠ 2)는 13h 이상 돌봄코치·일용근로 근무의 과거 hours를 바꾸므로 과거 급여 재계산에
 *   영향을 줄 수 있다. 반드시 --dry-run으로 영향 문서/월을 먼저 확인할 것.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 쓴다(scripts/lib/firebaseAdmin.ts).
 * `FIRESTORE_EMULATOR_HOST`가 있으면 에뮬레이터에 붙는다.
 *
 * 사용:
 *   npm run migrate:recalc-surcharge-break -- --dry-run --yes   # 변경 없이 미리보기
 *   npm run migrate:recalc-surcharge-break -- --yes             # 실제 변환 수행
 */
import type { DocumentReference } from "firebase-admin/firestore";
import { calcWork } from "@/domain/schedule/workCalculation";
import {
  allocateTypeADayBonusMinutes,
  allocatedOrUncappedTypeABonusMinutes,
} from "@/domain/schedule/typeABonusAllocation";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import { getMigrationDb } from "./lib/firebaseAdmin";
import {
  bumpScheduleCacheSources,
  confirmEstimatedReads,
  monthOf,
  openMigrationChangeLog,
  parseDryRun,
  pickBefore,
  recordMigrationAudit,
  runMigration,
  toUpdateData,
} from "./lib/migrationRunner";

const MIGRATION = "migrate:recalc-surcharge-break";

/** 재계산 대상 — 가산 캡을 공유하는 활동지원·자부담 + 휴게 공제가 있는 돌봄코치·일용근로.
 *  분류는 `isTypeABonusService`로 하므로 여기서만 서비스명을 나열한다. */
const TARGET_SERVICES = ["활동지원", "자부담", "돌봄코치", "일용근로"];

interface ScheduleRow {
  id: string;
  ref: DocumentReference;
  clientId: string;
  workerId: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  splitBonusAtMidnight: boolean;
  service: string;
  hours: number;
  bonusHours: number;
  /** 문서에 지금 저장된 값 그대로 — 변경 기록의 before */
  stored: FirebaseFirestore.DocumentData;
}

const asString = (value: unknown): string => (typeof value === "string" ? value : "");
const asNumber = (value: unknown): number => (typeof value === "number" ? value : 0);

async function main(): Promise<void> {
  const dryRun = parseDryRun();
  const db = getMigrationDb();
  await confirmEstimatedReads([
    { label: `schedules (${TARGET_SERVICES.join("·")})`, query: db.collection("schedules").where("service", "in", TARGET_SERVICES) },
    { label: "holidays", query: db.collection("holidays") },
  ]);
  const writer = db.bulkWriter();

  const [scheduleSnap, holidaySnap] = await Promise.all([
    db.collection("schedules").where("service", "in", TARGET_SERVICES).get(),
    db.collection("holidays").get(),
  ]);
  const holidaySet = new Set(holidaySnap.docs.map((doc) => doc.id));

  const typeA: ScheduleRow[] = [];
  const breakSvc: ScheduleRow[] = [];
  scheduleSnap.forEach((docSnap) => {
    const data = docSnap.data();
    const schedule: ScheduleRow = {
      id: docSnap.id,
      ref: docSnap.ref,
      clientId: asString(data.clientId),
      workerId: asString(data.workerId),
      date: asString(data.date),
      startTime: asString(data.startTime),
      endTime: asString(data.endTime),
      isOvernightEnd: data.isOvernightEnd === true,
      splitBonusAtMidnight: data.splitBonusAtMidnight === true,
      service: asString(data.service),
      hours: asNumber(data.hours),
      bonusHours: asNumber(data.bonusHours),
      stored: data,
    };
    if (isTypeABonusService(schedule.service)) typeA.push(schedule);
    else breakSvc.push(schedule);
  });

  const now = new Date().toISOString();
  const affectedMonths = new Set<string>();
  const changed: ScheduleRow[] = [];
  const changeLog = openMigrationChangeLog(MIGRATION, { dryRun, now });
  let updated = 0;

  /** after의 null = 필드 지움. 쓰기를 큐에 넣기 전에 변경 전 값을 기록한다. */
  const markUpdate = (schedule: ScheduleRow, after: Record<string, number | null>, logMsg: string) => {
    updated += 1;
    affectedMonths.add(monthOf(schedule.date));
    changed.push(schedule);
    console.log(`  [${dryRun ? "dry-run" : "update"}] schedules/${schedule.id} (${schedule.date} ${schedule.service}): ${logMsg}`);
    changeLog.record({ path: `schedules/${schedule.id}`, before: pickBefore(schedule.stored, Object.keys(after)), after });
    if (!dryRun) {
      writer.update(schedule.ref, { ...toUpdateData(after), updatedAt: now, updatedBy: MIGRATION });
    }
  };

  // 1) 활동지원·자부담 — bonusHours 재계산 (hours는 변경 없음)
  const allocation = allocateTypeADayBonusMinutes(typeA, holidaySet);
  for (const schedule of typeA) {
    const bonusHours = allocatedOrUncappedTypeABonusMinutes(schedule, allocation, holidaySet) / 60;
    if (Math.abs(schedule.bonusHours - bonusHours) <= 1e-9) continue;
    markUpdate(
      schedule,
      { bonusHours: bonusHours > 0 ? bonusHours : null },
      `bonusHours ${schedule.bonusHours} → ${bonusHours > 0 ? bonusHours : "(삭제)"}`,
    );
  }

  // 2) 돌봄코치·일용근로 — hours(실근무) + bonusHours 재계산
  for (const schedule of breakSvc) {
    const calc = calcWork(schedule, holidaySet);
    const hours = calc.effectiveMinutes / 60;
    const bonusHours = calc.bonusMinutes / 60;
    const hoursChanged = Math.abs(schedule.hours - hours) > 1e-9;
    const bonusChanged = Math.abs(schedule.bonusHours - bonusHours) > 1e-9;
    if (!hoursChanged && !bonusChanged) continue;
    const fields: Record<string, number | null> = {};
    if (hoursChanged) fields.hours = hours;
    if (bonusChanged) fields.bonusHours = bonusHours > 0 ? bonusHours : null;
    markUpdate(
      schedule,
      fields,
      `${hoursChanged ? `hours ${schedule.hours} → ${hours}` : ""}${hoursChanged && bonusChanged ? ", " : ""}${bonusChanged ? `bonusHours ${schedule.bonusHours} → ${bonusHours > 0 ? bonusHours : "(삭제)"}` : ""}`,
    );
  }

  if (!dryRun) await writer.close();
  changeLog.close();

  // 캐시 무효화 — 값이 바뀐 근무의 월·대상자·근무자 축과 달력 신호까지(저장 경로와 같은 키).
  if (!dryRun) await bumpScheduleCacheSources(db, changed, now);
  await recordMigrationAudit(db, MIGRATION, changeLog, { dryRun, now });

  console.log("");
  console.log(`활동지원·자부담 ${typeA.length}건 / 돌봄코치·일용근로 ${breakSvc.length}건 검사 / ${updated}건 조정 대상`);
  if (affectedMonths.size > 0) {
    console.log(`캐시 무효화 대상 월(${affectedMonths.size}): ${[...affectedMonths].sort().join(", ")}`);
  }
  if (changeLog.file) console.log(`변경 전 값: ${changeLog.file} (만든 사람만 읽을 수 있음)`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
