// scripts/lib/migrationRunner.ts
// 마이그레이션 스크립트가 공통으로 쓰는 것 — 인자 파싱, 캐시 무효화, 종료 처리.
import type { Firestore, Query } from "firebase-admin/firestore";
import type { ReportSourceKind } from "@/server/cache/reportCache";
import {
  planScheduleCacheBumps,
  queueScheduleCacheBumps,
  type ScheduleCacheBumpSource,
} from "@/server/schedules/scheduleCacheBumps";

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
 * 근무 문서를 고친 스크립트가 **저장 경로와 같은 계획으로** 캐시 소스를 올린다.
 *
 * 저장(POST)·삭제(DELETE)가 쓰는 `planScheduleCacheBumps`·`queueScheduleCacheBumps`(`src/server/schedules/scheduleCacheBumps.ts`)
 * 그대로다 — 조직 월 게이트(대상자 맵 포함)·대상자 월·근무자 월 게이트와 `scheduleVersions` 신호.
 * 고친 근무가 많아 한 커밋에 다 못 담으므로 `BUMP_BATCH_SIZE`씩 나눠 싣는다(항목 1개 = 쓰기 1건).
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
