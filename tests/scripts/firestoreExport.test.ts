// tests/scripts/firestoreExport.test.ts
// 백업 덤프(npm run backup:export)는 이름·연락처·근무가 그대로 든 개인정보다 — 만든 사람만 읽게(폴더 0700·파일 0600) 쓰고,
// 이미 파일이 있는 폴더에는 쓰지 않는다(종합분석 B5-021 · A7-033). 예전에는 기본 권한(보통 0644)으로 쓰고 기존 폴더를 덮었다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import exportModule from "../../scripts/lib/firestoreExport.js";

type Doc = { id: string; data: () => Record<string, unknown> };
const { assertExportDirUsable, defaultExportDir, writeFirestoreExport } = exportModule as unknown as {
  assertExportDirUsable: (outDir: string) => void;
  defaultExportDir: (now?: Date) => string;
  writeFirestoreExport: (input: {
    db: { collection: (id: string) => { stream: () => NodeJS.ReadableStream } };
    collectionIds: string[];
    outDir: string;
    projectId: string | undefined;
    now?: Date;
    log?: (line: string) => void;
  }) => Promise<{ projectId?: string; exportedAt: string; counts: Record<string, number> }>;
};

const POSIX = process.platform !== "win32";
const tempRoots: string[] = [];
function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "firestore-export-"));
  tempRoots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempRoots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function fakeDb(collections: Record<string, Doc[]>) {
  return { collection: (id: string) => ({ stream: () => Readable.from(collections[id] ?? []) }) };
}

const timestamp = { toDate: () => new Date("2026-11-25T00:00:00.000Z") };
const DATA = {
  users: [{ id: "u1", data: () => ({ name: "김지원", phone: "010-0000-0000" }) }],
  auditLogs: [{ id: "a1", data: () => ({ action: "schedule.create", expireAt: timestamp }) }],
};

describe("백업 덤프 쓰기", () => {
  it("폴더는 0700, 컬렉션 파일과 요약은 0600으로 쓴다", async () => {
    const outDir = path.join(tempRoot(), "backups", "firestore-export-2026-11-25T00-00-00");
    await writeFirestoreExport({ db: fakeDb(DATA), collectionIds: ["users", "auditLogs"], outDir, projectId: "prod-a", log: () => {} });

    expect(fs.readdirSync(outDir).sort()).toEqual(["auditLogs.jsonl", "summary.json", "users.jsonl"]);
    if (POSIX) {
      expect(fs.statSync(outDir).mode & 0o777).toBe(0o700);
      for (const file of fs.readdirSync(outDir)) {
        expect([file, fs.statSync(path.join(outDir, file)).mode & 0o777]).toEqual([file, 0o600]);
      }
    }
  });

  it("문서 1건 = 1줄, Timestamp는 iso로, 요약에 프로젝트와 건수를 싣는다", async () => {
    const outDir = path.join(tempRoot(), "dump");
    const summary = await writeFirestoreExport({
      db: fakeDb(DATA), collectionIds: ["users", "auditLogs"], outDir, projectId: "prod-a",
      now: new Date("2026-11-25T01:02:03.000Z"), log: () => {},
    });
    expect(summary).toEqual({ projectId: "prod-a", exportedAt: "2026-11-25T01:02:03.000Z", counts: { users: 1, auditLogs: 1 } });
    expect(fs.readFileSync(path.join(outDir, "auditLogs.jsonl"), "utf8"))
      .toBe(`${JSON.stringify({ id: "a1", data: { action: "schedule.create", expireAt: { __type: "timestamp", iso: "2026-11-25T00:00:00.000Z" } } })}\n`);
    expect(JSON.parse(fs.readFileSync(path.join(outDir, "summary.json"), "utf8")).counts).toEqual({ users: 1, auditLogs: 1 });
  });

  it("이미 파일이 있는 폴더에는 쓰지 않는다 — 읽기 전에 멈추고 기존 파일을 그대로 둔다", async () => {
    const outDir = path.join(tempRoot(), "old-dump");
    fs.mkdirSync(outDir);
    fs.writeFileSync(path.join(outDir, "users.jsonl"), "old\n");

    expect(() => assertExportDirUsable(outDir)).toThrow(/이미 파일이 있습니다/);
    await expect(writeFirestoreExport({ db: fakeDb(DATA), collectionIds: ["users"], outDir, projectId: "p", log: () => {} }))
      .rejects.toThrow(/이미 파일이 있습니다/);
    expect(fs.readFileSync(path.join(outDir, "users.jsonl"), "utf8")).toBe("old\n");
  });

  it("비어 있는 기존 폴더는 쓰되 소유자 전용으로 바꾼다", async () => {
    const outDir = path.join(tempRoot(), "empty");
    fs.mkdirSync(outDir, { mode: 0o755 });
    fs.chmodSync(outDir, 0o755);
    expect(() => assertExportDirUsable(outDir)).not.toThrow();
    await writeFirestoreExport({ db: fakeDb(DATA), collectionIds: ["users"], outDir, projectId: "p", log: () => {} });
    if (POSIX) expect(fs.statSync(outDir).mode & 0o777).toBe(0o700);
  });

  it("기본 폴더는 backups/ 아래 시각 이름이다(.gitignore가 backups/를 막는다)", () => {
    expect(defaultExportDir(new Date("2026-11-25T01:02:03.456Z"))).toBe(path.join("backups", "firestore-export-2026-11-25T01-02-03"));
  });
});

describe("export-firestore-json.js", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../../scripts/export-firestore-json.js"), "utf8");

  it("붙기 전에 대상을 출력하고, 파일은 소유자 전용 쓰기(firestoreExport)로만 쓴다", () => {
    expect(source.indexOf("announceFirebaseTarget()")).toBeGreaterThan(-1);
    expect(source.indexOf("announceFirebaseTarget()")).toBeLessThan(source.indexOf("admin.initializeApp("));
    expect(source).toContain("writeFirestoreExport(");
    expect(source).not.toMatch(/fs\.(createWriteStream|writeFileSync|mkdirSync)\(/);
  });
});
