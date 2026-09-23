// scripts/lib/migrationRunner.ts
// 마이그레이션 스크립트가 공통으로 쓰는 것 — 인자 파싱, 캐시 무효화, 종료 처리.
import { FieldValue, type Firestore } from "firebase-admin/firestore";

/** `--dry-run`이 붙었는지. 모든 마이그레이션이 같은 플래그를 쓴다. */
export function parseDryRun(): boolean {
  return process.argv.includes("--dry-run");
}

/** "YYYY-MM-DD" → "YYYY-MM" */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/**
 * 값이 바뀐 달의 `reportSources/schedules-{YYYY-MM}` 버전을 올린다.
 *
 * ⚠️ 빠뜨리면 문서는 고쳐졌는데 급여·자부담·현황이 **옛 요약을 계속 돌려준다**
 * (버전 게이팅 캐시라 소스가 안 바뀐 달은 재계산되지 않는다). 계산 규칙을 바꾸는
 * 마이그레이션에는 항상 따라붙어야 해서 헬퍼로 뺐다.
 */
export async function bumpScheduleMonthVersions(
  db: Firestore,
  months: Iterable<string>,
  now: string,
): Promise<void> {
  const batch = db.batch();
  let count = 0;
  for (const month of months) {
    batch.set(
      db.collection("reportSources").doc(`schedules-${month}`),
      { version: FieldValue.increment(1), updatedAt: now },
      { merge: true },
    );
    count += 1;
  }
  if (count > 0) await batch.commit();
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
