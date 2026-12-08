// scripts/migrate-midnight-split.ts
/*
 * 자정 분할(splitBonusAtMidnight) 백필 마이그레이션
 *
 * 대상자 문서의 `splitBonusAtMidnight` 설정을 근무 문서로 내려쓰고(denormalize),
 * 그 설정이 바뀐 만큼 가산 일 4h 캡을 다시 배분해 `bonusHours`를 맞춘다.
 *
 * 계산은 **전부 도메인 함수를 그대로 쓴다**(`@/domain/schedule/typeABonusAllocation`의 가산 캡 배분). 예전에는 이 파일이
 * `.js`라 TS를 import할 수 없어 계산식 미러(98줄)를 들고 있었다. 그 미러는 한때 30분
 * 반올림이 빠져 원본과 어긋나 있었고, 2026-08-09에 손으로 맞춰야 했다 — tsx 러너를
 * 도입하면서 미러 자체를 지웠다.
 *
 * ⚠️ 이 마이그레이션의 핵심: 근무의 `splitBonusAtMidnight`는 **대상자 문서에서 파생**한다
 *    (저장된 근무 필드가 아니라). 그래서 캡 배분에 넘기는 값도 파생값이어야 한다.
 *
 * ⚠️ 배분은 **전체 활동지원·자부담 근무**로 한다 — 캡이 같은 근무자의 형제 근무와
 *    공유되므로, split 대상자의 근무만 넣으면 형제 몫이 빠져 잘못 배분된다.
 *    문서 갱신은 값이 실제로 바뀐 것만 한다.
 *
 * 실제로 고칠 때는 문서마다 변경 전 값을 backups/migrations/에, 실행 요약 1건을 auditLogs에 남긴다(scripts/lib/migrationRunner.ts).
 *
 * 자격증명은 서버 API와 동일한 환경변수를 쓴다(scripts/lib/firebaseAdmin.ts).
 * `FIRESTORE_EMULATOR_HOST`가 있으면 에뮬레이터에 붙는다.
 *
 * 사용:
 *   npm run migrate:midnight-split -- --dry-run --yes   # 변경 없이 미리보기
 *   npm run migrate:midnight-split -- --yes             # 실제 변환 수행
 */
import type { DocumentData, DocumentReference } from "firebase-admin/firestore";
import { allocateTypeADayBonusMinutes, allocatedOrUncappedTypeABonusMinutes } from "@/domain/schedule/typeABonusAllocation";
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

const MIGRATION = "migrate:midnight-split";

/** 가산 일 4h 캡을 공유하는 서비스 — 캡 배분은 이 둘을 함께 봐야 성립한다. */
const TYPE_A_SERVICES = ["활동지원", "자부담"];

interface ScheduleRow {
  id: string;
  ref: DocumentReference;
  clientId: string;
  workerId: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  service: string;
  bonusHours: number;
  /** 근무 문서에 지금 저장돼 있는 값 */
  storedSplit: boolean;
  /** 대상자 문서에서 파생한 값 — 이게 정본이다 */
  splitBonusAtMidnight: boolean;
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
  const writer = db.bulkWriter();

  const [clientSnap, scheduleSnap, holidaySnap] = await Promise.all([
    db.collection("clients").where("splitBonusAtMidnight", "==", true).get(),
    db.collection("schedules").where("service", "in", TYPE_A_SERVICES).get(),
    db.collection("holidays").get(),
  ]);
  const splitClientIds = new Set(clientSnap.docs.map((doc) => doc.id));
  const holidaySet = new Set(holidaySnap.docs.map((doc) => doc.id));

  if (splitClientIds.size === 0) {
    console.log("splitBonusAtMidnight 대상자가 없습니다 — 변경할 근무가 없습니다.");
    process.exit(0);
  }

  const schedules: ScheduleRow[] = scheduleSnap.docs.map((docSnap) => {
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
      bonusHours: asNumber(data.bonusHours),
      storedSplit: data.splitBonusAtMidnight === true,
      splitBonusAtMidnight: splitClientIds.has(asString(data.clientId)),
      stored: data,
    };
  });

  const allocation = allocateTypeADayBonusMinutes(schedules, holidaySet);

  const now = new Date().toISOString();
  const affectedMonths = new Set<string>();
  const changed: ScheduleRow[] = [];
  const changeLog = openMigrationChangeLog(MIGRATION, { dryRun, now });
  let updated = 0;
  for (const schedule of schedules) {
    const bonusHours = allocatedOrUncappedTypeABonusMinutes(schedule, allocation, holidaySet) / 60;
    const bonusChanged = Math.abs(schedule.bonusHours - bonusHours) > 1e-9;
    const flagChanged = schedule.storedSplit !== schedule.splitBonusAtMidnight;
    if (!bonusChanged && !flagChanged) continue;
    updated += 1;
    affectedMonths.add(monthOf(schedule.date));
    changed.push(schedule);
    console.log(
      `  [${dryRun ? "dry-run" : "update"}] schedules/${schedule.id} (${schedule.date} ${schedule.service}): ` +
      `bonusHours ${schedule.bonusHours} → ${bonusHours > 0 ? bonusHours : "(삭제)"}` +
      (flagChanged ? `, split ${schedule.storedSplit} → ${schedule.splitBonusAtMidnight}` : ""),
    );
    // null = 필드 지움. 쓰기를 큐에 넣기 전에 변경 전 값을 기록한다.
    const after = {
      bonusHours: bonusHours > 0 ? bonusHours : null,
      splitBonusAtMidnight: schedule.splitBonusAtMidnight ? true : null,
    };
    changeLog.record({ path: `schedules/${schedule.id}`, before: pickBefore(schedule.stored, Object.keys(after)), after });
    if (!dryRun) {
      writer.update(schedule.ref, { ...toUpdateData(after), updatedAt: now, updatedBy: MIGRATION });
    }
  }

  if (!dryRun) await writer.close();
  changeLog.close();

  // 자부담 명세서·현황(조직 단위)과 달력(대상자)·지원인력 달력(근무자) 캐시를 함께 무효화하고
  // 열려 있는 달력에 신호를 보낸다 — bonusHours가 바뀐 근무만.
  if (!dryRun) await bumpScheduleCacheSources(db, changed, now);
  await recordMigrationAudit(db, MIGRATION, changeLog, { dryRun, now });

  console.log("");
  console.log(`splitBonusAtMidnight 대상자 ${splitClientIds.size}명 / 활동지원·자부담 ${scheduleSnap.size}건 검사 / ${updated}건 조정 대상`);
  if (affectedMonths.size > 0) {
    console.log(`캐시 무효화 대상 월(${affectedMonths.size}): ${[...affectedMonths].sort().join(", ")}`);
  }
  if (changeLog.file) console.log(`변경 전 값: ${changeLog.file} (만든 사람만 읽을 수 있음)`);
  console.log(dryRun ? "dry-run 모드 — 변경 없음." : "완료.");
}

runMigration(main);
