/* eslint-env node */
// scripts/lib/firestoreExport.js
/*
 * 백업 덤프 쓰기(`scripts/export-firestore-json.js`) — 컬렉션마다 JSONL 1개와 summary.json.
 * 덤프는 이름·연락처·근무가 그대로 든 개인정보라 폴더 0700·파일 0600으로 쓰고, 이미 파일이 있는 폴더에는 쓰지 않는다
 * (종합분석 B5-021 · A7-033 — 예전에는 기본 권한으로 쓰고 기존 폴더를 덮었다).
 */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */
const fs = require("node:fs");
const path = require("node:path");
const { ensurePrivateDir, openPrivateFile, writePrivateFile } = require("./privateFiles.js");
/* eslint-enable @typescript-eslint/no-require-imports */

/** Firestore Timestamp 등 비-JSON 값을 직렬화 가능한 형태로 변환한다. */
function toSerializable(value) {
  if (value === null || typeof value !== "object") return value;
  if (typeof value.toDate === "function") return { __type: "timestamp", iso: value.toDate().toISOString() };
  if (Array.isArray(value)) return value.map(toSerializable);
  const out = {};
  for (const [key, inner] of Object.entries(value)) out[key] = toSerializable(inner);
  return out;
}

/** `--out=`이 없을 때의 폴더 — backups/firestore-export-<시각> */
function defaultExportDir(now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return path.join("backups", `firestore-export-${stamp}`);
}

/** 읽기 전에 부른다 — 이미 파일이 있는 폴더면 아무것도 읽지 않고 멈춘다(만들지는 않는다). */
function assertExportDirUsable(outDir) {
  if (fs.existsSync(outDir) && (!fs.statSync(outDir).isDirectory() || fs.readdirSync(outDir).length > 0)) {
    throw new Error(`${outDir}에 이미 파일이 있습니다. 비어 있는 새 폴더를 --out=으로 지정하세요(덮어쓰지 않습니다).`);
  }
}

/**
 * 컬렉션을 차례로 받아 쓴다. 대용량 컬렉션도 메모리에 다 올리지 않도록 문서 스트림으로 순회한다.
 * @param {{ db: { collection: (id: string) => { stream: () => NodeJS.ReadableStream } },
 *   collectionIds: string[], outDir: string, projectId: string | undefined,
 *   now?: Date, log?: (line: string) => void }} input
 */
async function writeFirestoreExport({ db, collectionIds, outDir, projectId, now = new Date(), log = console.log }) {
  ensurePrivateDir(outDir, { requireEmpty: true });
  const summary = { projectId, exportedAt: now.toISOString(), counts: {} };

  for (const id of collectionIds) {
    const filePath = path.join(outDir, `${id}.jsonl`);
    const stream = fs.createWriteStream(filePath, { fd: openPrivateFile(filePath), encoding: "utf8" });
    let count = 0;
    await new Promise((resolve, reject) => {
      stream.on("error", reject);
      db.collection(id).stream()
        .on("data", (doc) => {
          stream.write(`${JSON.stringify({ id: doc.id, data: toSerializable(doc.data()) })}\n`);
          count += 1;
        })
        .on("end", resolve)
        .on("error", reject);
    });
    await new Promise((resolve) => stream.end(resolve));
    summary.counts[id] = count;
    log(`${id}: ${count} docs -> ${filePath}`);
  }

  writePrivateFile(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

module.exports = { assertExportDirUsable, defaultExportDir, toSerializable, writeFirestoreExport };
