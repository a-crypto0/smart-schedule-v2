// 대상자 개명 후 과거 근무·할일·패턴에 복사된 이름을 현재 이름으로 맞춘다.
// 사용: npm run backfill:client-names -- --dry-run
//       npm run backfill:client-names -- --client-id=CLIENT_ID
// 중단되면 그대로 다시 실행할 수 있다. 이미 같은 이름인 문서는 건너뛴다.
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { getMigrationDb } from "./lib/firebaseAdmin";
import { parseDryRun, runMigration } from "./lib/migrationRunner";

type Row = { ref: DocumentReference; clientName?: string; date?: string; workerId?: string };
const COLLECTIONS = ["schedules", "todos", "patterns"] as const;

function option(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}

async function bumpVersions(keys: Set<string>): Promise<void> {
  const db = getMigrationDb();
  const now = new Date().toISOString();
  const all = [...keys];
  for (let offset = 0; offset < all.length; offset += 400) {
    const batch = db.batch();
    for (const key of all.slice(offset, offset + 400)) {
      batch.set(db.collection("reportSources").doc(key),
        { version: FieldValue.increment(1), updatedAt: now }, { merge: true });
    }
    await batch.commit();
  }
}

async function main(): Promise<void> {
  const db = getMigrationDb();
  const dryRun = parseDryRun();
  const onlyClientId = option("client-id");
  const afterClientId = option("after-client-id");
  if (onlyClientId && afterClientId) throw new Error("--client-id와 --after-client-id는 함께 사용할 수 없습니다.");
  const clientDocs = onlyClientId
    ? [await db.collection("clients").doc(onlyClientId).get()]
    : (await db.collection("clients").get()).docs.sort((a, b) => a.id.localeCompare(b.id));

  let changedTotal = 0;
  for (const client of clientDocs) {
    if (!client.exists || (afterClientId && client.id <= afterClientId)) continue;
    const name = client.data()?.name;
    if (typeof name !== "string" || !name) continue;

    const rows = new Map<string, Row[]>();
    for (const collection of COLLECTIONS) {
      const snapshot = await db.collection(collection).where("clientId", "==", client.id).get();
      rows.set(collection, snapshot.docs.map((doc) => ({
        ref: doc.ref,
        clientName: doc.data().clientName,
        date: doc.data().date,
        workerId: doc.data().workerId,
      })));
    }
    const stale = [...rows.values()].flat().filter((row) => row.clientName !== name);
    console.log(`${client.id}: ${stale.length}개 변경 ${dryRun ? "예정" : "실행"}`);
    if (dryRun) { changedTotal += stale.length; continue; }

    if (stale.length > 0) {
      const writer = db.bulkWriter();
      try {
        await Promise.all(stale.map((row) => writer.update(row.ref, { clientName: name })));
      } finally {
        await writer.close();
      }
      changedTotal += stale.length;
    }

    // 재시작 시 이미 변경된 문서도 포함해 캐시 버전을 다시 올린다. 중단 직후의
    // 부분 쓰기로 캐시가 오래된 상태라도 다음 실행에서 반드시 복구된다.
    const keys = new Set<string>(["clientNames-all"]);
    for (const row of rows.get("schedules") ?? []) {
      if (typeof row.date !== "string" || row.date.length < 7) continue;
      const month = row.date.slice(0, 7);
      keys.add(`schedules-${month}`);
      keys.add(`schedulesClient-${client.id}-${month}`);
      if (row.workerId) keys.add(`schedulesWorker-${row.workerId}-${month}`);
    }
    await bumpVersions(keys);
    console.log(`완료: ${client.id} (재시작: --after-client-id=${client.id})`);
  }
  console.log(`총 ${changedTotal}개 ${dryRun ? "변경 예정" : "변경"}`);
}

runMigration(main);
