// scripts/lib/migrationRunner.ts
// 마이그레이션 스크립트가 공통으로 쓰는 것 — 인자 파싱, 캐시 무효화, 변경 전 값 기록, 종료 처리.
import fs from "node:fs";
import path from "node:path";
import { FieldValue, type DocumentData, type DocumentReference, type Firestore, type Query } from "firebase-admin/firestore";
import { buildMigrationAuditLog } from "@/domain/audit/auditLog";
import type { ReportSourceKind } from "@/server/cache/reportCache";
import {
  planScheduleCacheBumps,
  queueScheduleCacheBumps,
  type ScheduleCacheBumpSource,
} from "@/server/schedules/scheduleCacheBumps";
import privateFiles from "./privateFiles.js";

/** `--dry-run`이 붙었는지. 모든 마이그레이션이 같은 플래그를 쓴다. */
export function parseDryRun(): boolean {
  return process.argv.includes("--dry-run");
}

/** "YYYY-MM-DD" → "YYYY-MM" */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** 캐시 무효화에 필요한 근무의 세 축. 근무 문서 그대로 넘겨도 된다. */
export type ScheduleCacheSourceRow = ScheduleCacheBumpSource;

/** 한 배치에 담을 쓰기 수 — Firestore 상한(500)보다 여유를 둔다. */
const BUMP_BATCH_SIZE = 400;

/**
 * 근무 축의 캐시 소스만 **저장 경로와 같은 계획으로** 올린다 — 원본은 따로 고친 뒤 부른다.
 *
 * 근무 문서를 고치는 `migrate-*`는 이것 대신 `commitScheduleUpdates`(원본과 같은 배치)를 쓴다. 이것은 대상자 이름 사본을 근무·할 일·
 * 패턴에 맞추는 `scripts/backfill-client-names.ts`만 쓴다 — 그 스크립트는 다시 돌리면 고친 것이 없어도 그 대상자의 근무 축을 모두
 * 다시 올려, 중간에 멈춘 실행이 남긴 낡은 캐시를 되살린다.
 *
 * 저장(POST)·삭제(DELETE)가 쓰는 `planScheduleCacheBumps`·`queueScheduleCacheBumps`(`src/server/schedules/scheduleCacheBumps.ts`)
 * 그대로다 — 조직 월 게이트(대상자 맵 포함)·대상자 월·근무자 월 게이트와 `scheduleVersions` 신호.
 * 한 커밋에 다 못 담으므로 `BUMP_BATCH_SIZE`씩 나눠 싣는다(항목 1개 = 쓰기 1건).
 * 날짜가 없는 행은 어느 축도 올리지 않는다(월을 모르면 게이트 키를 만들 수 없다).
 *
 * ⚠️ 예전 헬퍼(`bumpScheduleMonthVersions`)는 첫 축만 올려서, 마이그레이션 뒤에도 달력과
 * 지원인력 달력이 그 대상자·근무자가 다시 저장될 때까지 옛 값을 보여줬다(5차에 생긴 축을
 * 따라가지 못했다). 축을 늘리면 저장 경로와 함께 `scheduleCacheBumps.ts` 하나만 고친다.
 */
export async function bumpScheduleCacheSources(
  db: Firestore,
  rows: Iterable<ScheduleCacheSourceRow>,
  now: string,
  options: { extraSourceIds?: Array<{ kind: ReportSourceKind; key: string }> } = {},
): Promise<{ sourceWrites: number; signalWrites: number }> {
  const list = [...rows].filter((row) => typeof row.date === "string" && row.date.length >= 7);
  const { bumps } = planScheduleCacheBumps(list, options.extraSourceIds);

  for (let offset = 0; offset < bumps.length; offset += BUMP_BATCH_SIZE) {
    const batch = db.batch();
    queueScheduleCacheBumps(batch, db, bumps.slice(offset, offset + BUMP_BATCH_SIZE), now);
    await batch.commit();
  }

  const signalWrites = bumps.filter((bump) => bump.kind === "signal").length;
  return { sourceWrites: bumps.length - signalWrites, signalWrites };
}

/** 근무 문서 1건의 갱신 — 스크립트는 `changeLog.record` 뒤에 목록에 넣는다(변경 전 값이 쓰기보다 먼저 남는다). */
export interface ScheduleUpdate {
  ref: DocumentReference;
  /** 캐시 무효화 축 — 근무 문서(수정 전 값)를 그대로 넘겨도 된다. 이 스크립트들은 대상자·근무자·날짜를 바꾸지 않는다. */
  source: ScheduleCacheSourceRow;
  data: Record<string, unknown>;
}

/** 배치 하나에 담는 근무 수 — 근무 1건 = 갱신 1 + 캐시 축 최대 4(조직 월·근무자 월·대상자 월·신호)라 90건이면 쓰기 450건. */
export const SCHEDULE_UPDATES_PER_BATCH = 90;
const BATCH_WRITE_LIMIT = 500;

/**
 * 근무 문서 갱신과 그 근무의 캐시 게이트·신호를 **같은 배치**로 커밋한다(설계 결정 D2-02).
 *
 * 배치마다 그 배치의 근무만으로 무효화 계획을 세운다 — 저장 경로와 같은 `planScheduleCacheBumps`·`queueScheduleCacheBumps`.
 * 중간에 멈춰도 커밋된 배치는 원본과 게이트가 함께 올라가 있어, 캐시가 고친 값을 모른 채 히트하는 틈이 없다.
 * ⚠️ 갱신을 bulkWriter로 다 쓰고 게이트를 나중에 올리는 모양(`bumpScheduleCacheSources`)으로 되돌리지 않는다 — 그 사이에 멈추면
 * 다시 돌려도 바뀐 근무가 없어 게이트를 올리지 않고, 캐시가 낡은 채 남는다.
 */
export async function commitScheduleUpdates(
  db: Firestore,
  updates: readonly ScheduleUpdate[],
  now: string,
): Promise<{ batches: number; scheduleWrites: number; cacheWrites: number }> {
  let batches = 0;
  let cacheWrites = 0;
  for (let offset = 0; offset < updates.length; offset += SCHEDULE_UPDATES_PER_BATCH) {
    const chunk = updates.slice(offset, offset + SCHEDULE_UPDATES_PER_BATCH);
    const { bumps } = planScheduleCacheBumps(chunk.map((update) => update.source));
    if (chunk.length + bumps.length > BATCH_WRITE_LIMIT) {
      throw new Error(`배치 쓰기 ${chunk.length + bumps.length}건이 상한 ${BATCH_WRITE_LIMIT}건을 넘습니다.`);
    }
    const batch = db.batch();
    for (const update of chunk) batch.update(update.ref, update.data);
    queueScheduleCacheBumps(batch, db, bumps, now);
    await batch.commit();
    batches += 1;
    cacheWrites += bumps.length;
  }
  return { batches, scheduleWrites: updates.length, cacheWrites };
}

/**
 * 큰 읽기 전에 **예상 읽기 수를 세어 보여주고** `--yes`가 없으면 멈춘다.
 *
 * 마이그레이션·백필은 대상 컬렉션을 통째로 읽는다(`--dry-run`도 같은 양). 무료 한도(읽기 50,000/일)를
 * 함께 쓰므로 한 번 실행이 그날 업무를 멈출 수 있다 — 2026-10-15 한도 초과 조사에서 확인했다.
 * 세는 것은 count() 집계라 1,000건당 1회 읽기다.
 *
 * 한도의 하루는 태평양 자정에 바뀐다(한국 16:00, 서머타임 해제 기간 17:00). 저녁에 돌리면 다음 날
 * 오전 업무 몫을 쓰고, 그날 여유가 확인된 날 초기화 직전에 돌리면 남는 몫을 쓴다.
 */
export async function confirmEstimatedReads(
  estimates: Array<{ label: string; query: Query }>,
  argv: string[] = process.argv,
): Promise<number> {
  const counted = await Promise.all(estimates.map(async ({ label, query }) => ({
    label,
    count: (await query.count().get()).data().count,
  })));
  const total = counted.reduce((sum, item) => sum + item.count, 0);
  console.log("예상 읽기(문서 수):");
  for (const item of counted) console.log(`  ${item.label}: ${item.count}`);
  console.log(`  합계: ${total} / 무료 한도 50,000/일 (${Math.round((total / 50_000) * 100)}%)`);
  if (!argv.includes("--yes")) {
    throw new Error("읽기 한도를 함께 쓰는 작업입니다. 위 수치를 확인한 뒤 --yes를 붙여 다시 실행하세요"
      + " (--dry-run도 같은 양을 읽습니다).");
  }
  return total;
}

/** 문서 1건에서 바꾸는 필드 — 지금 값(before)과 새 값(after). 없던 필드·지우는 필드는 null로 적는다. */
export interface MigrationChange {
  path: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface MigrationChangeLog {
  /** 기록 파일 — dry-run이거나 바뀐 문서가 아직 없으면 null */
  readonly file: string | null;
  readonly count: number;
  /** 바뀐 필드 이름(모든 기록의 합집합) */
  readonly fields: string[];
  record(change: MigrationChange): void;
  close(): void;
}

/** 변경 기록 폴더 — backups/는 .gitignore에 있다. */
export const MIGRATION_CHANGE_LOG_DIR = path.join("backups", "migrations");

/**
 * 문서를 한꺼번에 고치는 스크립트의 **변경 전 값 기록**(종합분석 B5-021 · A7-011).
 *
 * 급여·청구에 닿는 값(`hours`·`bonusHours`·`service` 등)을 대량으로 다시 쓰면서 예전에는 콘솔 출력만 남아,
 * 잘못 돌렸을 때 되돌릴 원래 값이 없었다. 이제 쓰기를 **큐에 넣기 전에** 문서마다 한 줄(JSONL)로 남긴다 —
 * 중간에 멈춰도 그때까지 고친 문서의 원래 값은 파일에 있다. 파일은 만든 사람만 읽는다(폴더 0700·파일 0600).
 * dry-run은 쓰지 않고, 바뀐 문서가 없으면 파일을 만들지 않는다(다시 돌려도 같은 결과 — 멱등).
 */
export function openMigrationChangeLog(
  migration: string,
  { dryRun, now, dir = MIGRATION_CHANGE_LOG_DIR }: { dryRun: boolean; now: string; dir?: string },
): MigrationChangeLog {
  let fd: number | null = null;
  let file: string | null = null;
  let count = 0;
  const fields = new Set<string>();
  return {
    get file() { return file; },
    get count() { return count; },
    get fields() { return [...fields].sort(); },
    record(change) {
      count += 1;
      for (const key of Object.keys(change.after)) fields.add(key);
      if (dryRun) return;
      if (fd === null) {
        privateFiles.ensurePrivateDir(dir);
        const stamp = now.replace(/[:.]/g, "-").slice(0, 19);
        file = path.join(dir, `${migration.replace(/[^A-Za-z0-9_-]/g, "-")}-${stamp}.jsonl`);
        fd = privateFiles.openPrivateFile(file);
      }
      fs.writeSync(fd, `${JSON.stringify({ path: change.path, before: change.before, after: change.after })}\n`);
    },
    close() {
      if (fd !== null) fs.closeSync(fd);
      fd = null;
    },
  };
}

/** 문서의 지금 값 중 `keys`만 — 없던 필드는 null(변경 기록의 before). */
export function pickBefore(data: DocumentData | undefined, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, data?.[key] ?? null]));
}

/** 변경 기록의 after를 Firestore 갱신 값으로 — null은 필드 지움. */
export function toUpdateData(after: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(after).map(([key, value]) => [key, value === null ? FieldValue.delete() : value]));
}

/**
 * 실행 요약 1건을 auditLogs에 남긴다 — 서버 저장 경로가 가산 재배분을 감사 로그에 남기는 것과 같은 자리(관리 › 변경 이력).
 * 바뀐 문서가 없거나 dry-run이면 남기지 않는다. 변경 전 값 자체는 싣지 않고 기록 파일 이름만 적는다.
 */
export async function recordMigrationAudit(
  db: Firestore,
  migration: string,
  changeLog: Pick<MigrationChangeLog, "count" | "fields" | "file">,
  { dryRun, now }: { dryRun: boolean; now: string },
): Promise<boolean> {
  if (dryRun || changeLog.count === 0) return false;
  await db.collection("auditLogs").doc().set(buildMigrationAuditLog({
    migration,
    changedCount: changeLog.count,
    fields: changeLog.fields,
    changeLogFile: changeLog.file ? path.basename(changeLog.file) : null,
    timestamp: now,
  }));
  return true;
}

/** 마이그레이션 본체를 감싸 종료 코드를 일관되게 맞춘다. */
export function runMigration(main: () => Promise<void>): void {
  main().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
