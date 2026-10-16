// scripts/lib/migrationRunner.ts
// 마이그레이션 스크립트가 공통으로 쓰는 것 — 인자 파싱, 캐시 무효화, 종료 처리.
import type { Firestore, Query } from "firebase-admin/firestore";
import {
  clientMonthSourceKeys,
  queueReportSourceBumps,
  workerMonthSourceKeys,
  type ReportSourceKind,
} from "@/server/cache/reportCache";
import { queueScheduleMonthGateBumps } from "@/server/cache/scheduleMonthGate";
import { queueScheduleVersionBumps } from "@/server/schedules/scheduleVersions";

/** `--dry-run`이 붙었는지. 모든 마이그레이션이 같은 플래그를 쓴다. */
export function parseDryRun(): boolean {
  return process.argv.includes("--dry-run");
}

/** "YYYY-MM-DD" → "YYYY-MM" */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** 캐시 무효화에 필요한 근무의 세 축. 근무 문서 그대로 넘겨도 된다. */
export interface ScheduleCacheSourceRow {
  clientId?: string | null;
  workerId?: string | null;
  date?: string | null;
}

/** 월별 고친 근무 — 조직 월 게이트의 대상자 맵(`clients`)을 저장 경로와 같은 키로 올린다. */
function groupRowsByMonth(rows: ScheduleCacheSourceRow[]): Map<string, ScheduleCacheSourceRow[]> {
  const byMonth = new Map<string, ScheduleCacheSourceRow[]>();
  for (const row of rows) {
    const month = monthOf(row.date as string);
    byMonth.set(month, [...(byMonth.get(month) ?? []), row]);
  }
  return byMonth;
}

/** 대상자별 고친 근무 날짜 — 신호 문서의 월별 카운터(`months`)를 저장 경로와 같은 키로 올린다. */
function groupDatesByClient(rows: ScheduleCacheSourceRow[]): Map<string, string[]> {
  const byClient = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.clientId || typeof row.date !== "string") continue;
    byClient.set(row.clientId, [...(byClient.get(row.clientId) ?? []), row.date]);
  }
  return byClient;
}

/** 한 배치에 담을 쓰기 수 — Firestore 상한(500)보다 여유를 둔다. */
const BUMP_BATCH_SIZE = 400;

/**
 * 근무 문서를 고친 스크립트가 **저장 경로와 같은 키로** 캐시 소스를 올린다.
 *
 * 올리는 것(전부 `src/server`의 저장 경로가 쓰는 함수 그대로):
 * - `reportSources/schedules-{YYYY-MM}` — 급여·자부담·현황(조직 단위 + 대상자 맵)
 * - `reportSources/schedulesClient-{clientId}-{YYYY-MM}` — 달력 `by-clients` 캐시
 * - `reportSources/schedulesWorker-{workerId}-{YYYY-MM}` — 지원인력 달력 `/mine` 캐시
 * - `scheduleVersions/{clientId}` — 열려 있는 달력이 실시간으로 듣는 신호
 *
 * ⚠️ 예전 헬퍼(`bumpScheduleMonthVersions`)는 첫 줄만 올려서, 마이그레이션 뒤에도 달력과
 * 지원인력 달력이 그 대상자·근무자가 다시 저장될 때까지 옛 값을 보여줬다(5차에 생긴 축을
 * 따라가지 못했다). 축을 늘리면 이 함수 하나만 고친다.
 */
export async function bumpScheduleCacheSources(
  db: Firestore,
  rows: Iterable<ScheduleCacheSourceRow>,
  now: string,
  options: { extraSourceIds?: Array<{ kind: ReportSourceKind; key: string }> } = {},
): Promise<{ sourceWrites: number; signalWrites: number }> {
  const list = [...rows].filter((row) => typeof row.date === "string" && row.date.length >= 7);
  const operations: Array<
    | { type: "gate"; rows: ScheduleCacheSourceRow[] }
    | { type: "source"; kind: ReportSourceKind; key: string }
    | { type: "signal"; clientId: string; dates: string[] }
  > = [
    ...[...groupRowsByMonth(list).values()].map((monthRows) => ({ type: "gate" as const, rows: monthRows })),
    ...clientMonthSourceKeys(list).map((key) => ({ type: "source" as const, kind: "schedulesClient" as const, key })),
    ...workerMonthSourceKeys(list).map((key) => ({ type: "source" as const, kind: "schedulesWorker" as const, key })),
    ...(options.extraSourceIds ?? []).map((source) => ({ type: "source" as const, ...source })),
    ...[...groupDatesByClient(list)].map(([clientId, dates]) => ({ type: "signal" as const, clientId, dates })),
  ];

  for (let offset = 0; offset < operations.length; offset += BUMP_BATCH_SIZE) {
    const chunk = operations.slice(offset, offset + BUMP_BATCH_SIZE);
    const batch = db.batch();
    const byKind = new Map<ReportSourceKind, string[]>();
    for (const operation of chunk) {
      if (operation.type !== "source") continue;
      byKind.set(operation.kind, [...(byKind.get(operation.kind) ?? []), operation.key]);
    }
    for (const [kind, keys] of byKind) queueReportSourceBumps(batch, db, kind, keys, now);
    // 한 달의 행은 한 연산에 모여 있어 월당 쓰기 1건이다.
    for (const operation of chunk) {
      if (operation.type === "gate") queueScheduleMonthGateBumps(batch, db, operation.rows, now);
    }
    queueScheduleVersionBumps(
      batch,
      db,
      chunk.flatMap((operation) => (operation.type === "signal"
        ? operation.dates.map((date) => ({ clientId: operation.clientId, date }))
        : [])),
      now,
    );
    await batch.commit();
  }

  const signalWrites = operations.filter((operation) => operation.type === "signal").length;
  return { sourceWrites: operations.length - signalWrites, signalWrites };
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
