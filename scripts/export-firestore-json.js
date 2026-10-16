/* eslint-env node */
/*
 * Firestore 전체 컬렉션 JSON 백업 (Spark 무료 플랜에서도 동작).
 *
 * GCS 예약 내보내기·PITR은 Blaze 플랜이 필요하므로, 무료 플랜 운영 구간의
 * 최소 백업 수단으로 루트 컬렉션 전체를 로컬 JSONL 파일로 덤프한다.
 * 데이터 초기화(설정 > 데이터 관리) 실행 전에 반드시 한 번 떠 둘 것.
 *
 * 자격증명은 서버 API와 동일한 환경변수를 사용한다:
 *   FIREBASE_SERVICE_ACCOUNT_KEY  (JSON 문자열)  또는
 *   FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
 *
 * 사용:
 *   npm run backup:export                       # 예상 읽기 수만 보여주고 멈춘다
 *   npm run backup:export -- --yes              # ./backups/firestore-export-<시각>/ 에 저장
 *   node scripts/export-firestore-json.js --out=./my-backup-dir --yes
 *
 * ⚠️ 모든 문서를 1건씩 읽으므로 **읽기 수 = 전체 문서 수**다(무료 한도 50,000/일을 함께 쓴다).
 * 그래서 먼저 count()로 세어 보여주고 `--yes`가 있을 때만 받는다. 한도의 하루는 한국 16:00
 * (서머타임 해제 기간 17:00)에 바뀌므로, 여유가 확인된 날 초기화 직전에 돌리는 것이 안전하다.
 *
 * 출력:
 *   <outDir>/<collection>.jsonl   컬렉션별 문서 1건 = 1줄 {"id": "...", "data": {...}}
 *   <outDir>/summary.json         컬렉션별 문서 수, 실행 시각, 프로젝트 ID
 *
 * 복원은 별도 스크립트 없이 jsonl을 읽어 BulkWriter로 set 하면 된다(문서 참조:
 * docs/deployment/firestore-backup.md). Timestamp 필드는 ISO 문자열로 직렬화되므로
 * 복원 시 원 타입이 필요하면 변환이 필요하다 — 이 저장소의 도메인 문서는 날짜를
 * 문자열로 저장하므로 실질 영향은 auditLogs.expireAt 정도다.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const admin = require("firebase-admin");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const fs = require("node:fs");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트
const path = require("node:path");

function buildCredential() {
  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountKey) return admin.credential.cert(JSON.parse(serviceAccountKey));

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n") : undefined;
  if (projectId && clientEmail && privateKey) {
    return admin.credential.cert({ projectId, clientEmail, privateKey });
  }

  throw new Error(
    "Firebase Admin credentials are missing. Set FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY.",
  );
}

/** Firestore Timestamp 등 비-JSON 값을 직렬화 가능한 형태로 변환한다. */
function toSerializable(value) {
  if (value === null || typeof value !== "object") return value;
  if (typeof value.toDate === "function") return { __type: "timestamp", iso: value.toDate().toISOString() };
  if (Array.isArray(value)) return value.map(toSerializable);
  const out = {};
  for (const [key, inner] of Object.entries(value)) out[key] = toSerializable(inner);
  return out;
}

async function main() {
  const outArg = process.argv.find((arg) => arg.startsWith("--out="));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = outArg ? outArg.slice("--out=".length) : path.join("backups", `firestore-export-${stamp}`);

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  admin.initializeApp({ credential: buildCredential(), projectId });
  const db = admin.firestore();

  const collections = await db.listCollections();
  const counts = await Promise.all(collections.map(async (col) => [col.id, (await col.count().get()).data().count]));
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  console.log("예상 읽기(문서 수):");
  for (const [id, count] of counts) console.log(`  ${id}: ${count}`);
  console.log(`  합계: ${total} / 무료 한도 50,000/일 (${Math.round((total / 50000) * 100)}%)`);
  if (!process.argv.includes("--yes")) {
    console.error("읽기 한도를 함께 쓰는 작업입니다. 위 수치를 확인한 뒤 --yes를 붙여 다시 실행하세요.");
    process.exitCode = 2;
    return;
  }

  fs.mkdirSync(outDir, { recursive: true });
  const summary = { projectId, exportedAt: new Date().toISOString(), counts: {} };

  for (const col of collections) {
    const filePath = path.join(outDir, `${col.id}.jsonl`);
    const stream = fs.createWriteStream(filePath, { encoding: "utf8" });
    let count = 0;
    // 대용량 컬렉션도 메모리에 다 올리지 않도록 문서 스트림으로 순회한다.
    await new Promise((resolve, reject) => {
      db.collection(col.id).stream()
        .on("data", (doc) => {
          stream.write(`${JSON.stringify({ id: doc.id, data: toSerializable(doc.data()) })}\n`);
          count += 1;
        })
        .on("end", resolve)
        .on("error", reject);
    });
    await new Promise((resolve) => stream.end(resolve));
    summary.counts[col.id] = count;
    console.log(`${col.id}: ${count} docs -> ${filePath}`);
  }

  fs.writeFileSync(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(`\n백업 완료: ${outDir} (${Object.keys(summary.counts).length}개 컬렉션)`);
}

main().catch((error) => {
  console.error("백업 실패:", error.message || error);
  process.exitCode = 1;
});
