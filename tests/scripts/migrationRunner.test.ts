// tests/scripts/migrationRunner.test.ts
// 마이그레이션이 근무를 고친 뒤 올리는 캐시 소스 — 저장 경로(POST/DELETE)와 같은 키여야 한다.
// 예전 헬퍼는 조직 단위 `schedules-{월}`만 올려서 달력·지원인력 달력 캐시가 옛 값을 줬다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bumpScheduleCacheSources,
  commitScheduleUpdates,
  confirmEstimatedReads,
  openMigrationChangeLog,
  pickBefore,
  recordMigrationAudit,
  toUpdateData,
} from "../../scripts/lib/migrationRunner";

interface Write { path: string; data: Record<string, unknown>; kind?: "update" }

function fakeDb() {
  const commits: Write[][] = [];
  const db = {
    collection: (collection: string) => ({ doc: (id: string) => ({ path: `${collection}/${id}` }) }),
    batch: () => {
      const writes: Write[] = [];
      return {
        set: (ref: { path: string }, data: Record<string, unknown>) => { writes.push({ path: ref.path, data }); },
        update: (ref: { path: string }, data: Record<string, unknown>) => { writes.push({ path: ref.path, data, kind: "update" }); },
        commit: async () => { commits.push(writes); },
      };
    },
  };
  return { db: db as unknown as Parameters<typeof bumpScheduleCacheSources>[0], commits };
}

afterEach(() => vi.restoreAllMocks());

describe("bumpScheduleCacheSources", () => {
  it("조직·대상자·근무자 축과 달력 신호를 저장 경로와 같은 키로 올린다", async () => {
    const { db, commits } = fakeDb();
    const result = await bumpScheduleCacheSources(db, [
      { clientId: "c1", workerId: "w1", date: "2026-09-30" },
      { clientId: "c1", workerId: "w2", date: "2026-10-01" },
      { clientId: "c2", workerId: "w1", date: "2026-10-05" },
    ], "2026-10-16T00:00:00.000Z");

    const paths = commits.flat().map((write) => write.path).sort();
    expect(paths).toEqual([
      "reportSources/schedules-2026-09",
      "reportSources/schedules-2026-10",
      "reportSources/schedulesClient-c1-2026-09",
      "reportSources/schedulesClient-c1-2026-10",
      "reportSources/schedulesClient-c2-2026-10",
      "reportSources/schedulesWorker-w1-2026-09",
      "reportSources/schedulesWorker-w1-2026-10",
      "reportSources/schedulesWorker-w2-2026-10",
      "scheduleVersions/c1",
      "scheduleVersions/c2",
    ]);
    expect(result).toEqual({ sourceWrites: 8, signalWrites: 2 });
    // 신호 문서는 rules가 담당·팀을 판정하는 clientId 필드와, 저장 경로와 같은 월별 카운터를 쓴다.
    const signal = commits.flat().find((write) => write.path === "scheduleVersions/c2");
    expect(signal?.data.clientId).toBe("c2");
    const c1 = commits.flat().find((write) => write.path === "scheduleVersions/c1");
    expect(Object.keys(c1?.data.months as object).sort()).toEqual(["2026-09", "2026-10"]);
    expect(c1?.data.trackedVersion).toBeDefined();
    // 조직 월 게이트는 대상자 맵을 함께 올린다 — 현황 이월 캐시가 바뀐 대상자만 다시 계산한다.
    const october = commits.flat().find((write) => write.path === "reportSources/schedules-2026-10");
    expect(Object.keys(october?.data.clients as object).sort()).toEqual(["c1", "c2"]);
    expect(october?.data.trackedVersion).toBeDefined();
  });

  it("추가 소스(개명 캐시)를 함께 올리고, 날짜·축이 비어 있는 행은 그 축만 건너뛴다", async () => {
    const { db, commits } = fakeDb();
    await bumpScheduleCacheSources(db, [
      { clientId: "c1", workerId: "", date: "2026-10-01" },
      { clientId: "c1", workerId: "w1", date: null },
    ], "now", { extraSourceIds: [{ kind: "clientNames", key: "all" }] });

    expect(commits.flat().map((write) => write.path).sort()).toEqual([
      "reportSources/clientNames-all",
      "reportSources/schedules-2026-10",
      "reportSources/schedulesClient-c1-2026-10",
      "scheduleVersions/c1",
    ]);
  });

  it("배치 하나에 400건까지만 담는다(Firestore 상한 500)", async () => {
    const { db, commits } = fakeDb();
    const rows = Array.from({ length: 450 }, (_, index) => ({
      clientId: `c${index}`, workerId: "w", date: "2026-10-01",
    }));
    await bumpScheduleCacheSources(db, rows, "now");
    // 조직 1 + 대상자 450 + 근무자 1 + 신호 450 = 902건 → 400·400·102
    expect(commits.map((writes) => writes.length)).toEqual([400, 400, 102]);
  });

  it("지문 — 저장 경로와 같은 계획으로 모으기 전후 같은 문서·값·배치 크기(B1 2-B)", async () => {
    // 시드 고정 무작위 행(축이 빈 행·날짜 없는 행 포함). 배치 안 순서는 결과에 영향이 없어 경로순으로 비교한다.
    let state = 101;
    const random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
    const rows = Array.from({ length: 700 }, () => ({
      clientId: random() < 0.1 ? "" : `c${Math.floor(random() * 300)}`,
      workerId: random() < 0.1 ? "" : pick(["w1", "w2", "vacant"]),
      date: random() < 0.05 ? null : pick(["2025-12-31", "2026-01-01", "2026-06-30", "2026-07-01"]),
    }));
    const { db, commits } = fakeDb();
    const result = await bumpScheduleCacheSources(db, rows, "now", { extraSourceIds: [{ kind: "clientNames", key: "all" }] });
    const writes = commits.flat()
      .map((write) => [write.path, JSON.stringify(write.data, (_key, item) => (
        item && typeof item === "object" && /Transform$/.test(item.constructor?.name ?? "")
          ? `${item.constructor.name}(${(item as { operand?: number }).operand ?? ""})`
          : item
      ))])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const text = JSON.stringify({ result, sizes: commits.map((batch) => batch.length), writes });
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    expect(`${text.length}:${hash.toString(16).padStart(8, "0")}`).toBe("122272:99d72736");
  });

  it("고친 근무가 없으면 아무것도 쓰지 않는다", async () => {
    const { db, commits } = fakeDb();
    expect(await bumpScheduleCacheSources(db, [], "now")).toEqual({ sourceWrites: 0, signalWrites: 0 });
    expect(commits).toEqual([]);
  });
});

// D2-02 — 근무 갱신과 그 캐시 게이트·신호를 같은 배치로. 갱신을 다 쓰고 게이트를 나중에 올리면, 그 사이에 멈춘 실행을 다시 돌려도
// 바뀐 근무가 없어 게이트를 올리지 않고 캐시가 낡은 채 남는다.
describe("commitScheduleUpdates", () => {
  const update = (id: string, clientId: string, workerId = "w1", date = "2026-12-02") => ({
    ref: { path: `schedules/${id}` } as never,
    source: { clientId, workerId, date },
    data: { hours: 4 },
  });

  it("근무 갱신과 그 근무의 조직·근무자·대상자 월 게이트와 달력 신호를 한 배치에 커밋한다", async () => {
    const { db, commits } = fakeDb();
    const result = await commitScheduleUpdates(db, [update("s1", "c1"), update("s2", "c2", "w2", "2027-01-01")], "now");
    expect(commits).toHaveLength(1);
    expect(commits[0].map((write) => `${write.kind ?? "set"} ${write.path}`).sort()).toEqual([
      "set reportSources/schedules-2026-12",
      "set reportSources/schedules-2027-01",
      "set reportSources/schedulesClient-c1-2026-12",
      "set reportSources/schedulesClient-c2-2027-01",
      "set reportSources/schedulesWorker-w1-2026-12",
      "set reportSources/schedulesWorker-w2-2027-01",
      "set scheduleVersions/c1",
      "set scheduleVersions/c2",
      "update schedules/s1",
      "update schedules/s2",
    ]);
    expect(commits[0].find((write) => write.path === "schedules/s1")?.data).toEqual({ hours: 4 });
    expect(result).toEqual({ batches: 1, scheduleWrites: 2, cacheWrites: 8 });
  });

  it("90건씩 나누고, 배치마다 그 배치 근무의 게이트만 싣는다 — 최악(근무마다 축 4개)도 배치 쓰기 500건 안", async () => {
    const { db, commits } = fakeDb();
    // 근무마다 다른 대상자·근무자·달 — 조직·근무자·대상자 월 게이트와 신호가 근무마다 따로 생기는 최악이다(90 × (1 + 4) = 450).
    const monthOf = (index: number) => `${2000 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-15`;
    const updates = Array.from({ length: 200 }, (_, index) => update(`s${index}`, `c${index}`, `w${index}`, monthOf(index)));
    const result = await commitScheduleUpdates(db, updates, "now");
    expect(commits.map((writes) => writes.filter((write) => write.kind === "update").length)).toEqual([90, 90, 20]);
    expect(commits.map((writes) => writes.length)).toEqual([90 * 5, 90 * 5, 20 * 5]);
    for (const writes of commits) {
      expect(writes.length).toBeLessThanOrEqual(500);
      const updatedClients = writes.filter((write) => write.kind === "update").map((write) => write.path.replace("schedules/s", "c"));
      const signalled = writes.filter((write) => write.path.startsWith("scheduleVersions/")).map((write) => write.path.slice("scheduleVersions/".length));
      expect(signalled.sort()).toEqual(updatedClients.sort());
    }
    expect(result).toEqual({ batches: 3, scheduleWrites: 200, cacheWrites: 200 * 4 });
  });

  it("고친 근무가 없으면 아무것도 쓰지 않는다", async () => {
    const { db, commits } = fakeDb();
    expect(await commitScheduleUpdates(db, [], "now")).toEqual({ batches: 0, scheduleWrites: 0, cacheWrites: 0 });
    expect(commits).toEqual([]);
  });
});

describe("confirmEstimatedReads", () => {
  const counted = (count: number) => ({ count: () => ({ get: async () => ({ data: () => ({ count }) }) }) }) as never;

  it("예상 읽기를 세어 보여주고 --yes가 없으면 멈춘다(--dry-run도 같은 양을 읽는다)", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(confirmEstimatedReads(
      [{ label: "schedules", query: counted(40_000) }, { label: "holidays", query: counted(30) }],
      ["node", "script", "--dry-run"],
    )).rejects.toThrow(/--yes/);
    expect(log.mock.calls.flat().join("\n")).toContain("합계: 40030");
  });

  it("--yes가 있으면 합계를 돌려주고 진행한다", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await confirmEstimatedReads([{ label: "x", query: counted(7) }], ["--yes"])).toBe(7);
  });
});

// B5-021 · A7-011 — 급여·청구에 닿는 값을 한꺼번에 다시 쓰는 스크립트는 변경 전 값을 남기고, 실행 요약을 감사 로그에 남긴다.
// 예전에는 콘솔 출력뿐이라 잘못 돌렸을 때 되돌릴 원래 값이 없었다.
describe("변경 전 값 기록(openMigrationChangeLog)", () => {
  const tempDirs: string[] = [];
  const tempDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "migration-log-"));
    tempDirs.push(dir);
    return path.join(dir, "backups", "migrations");
  };
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  const POSIX = process.platform !== "win32";

  it("문서마다 한 줄(경로·변경 전·변경 후)을 만든 사람만 읽는 파일에 남긴다", () => {
    const dir = tempDir();
    const log = openMigrationChangeLog("migrate:recalc-surcharge-break", { dryRun: false, now: "2026-11-25T07:08:09.123Z", dir });
    log.record({ path: "schedules/s1", before: { hours: 13, bonusHours: null }, after: { hours: 12, bonusHours: 1.5 } });
    log.record({ path: "schedules/s2", before: { bonusHours: 2 }, after: { bonusHours: null } });
    log.close();

    expect(log.file).toBe(path.join(dir, "migrate-recalc-surcharge-break-2026-11-25T07-08-09.jsonl"));
    expect(log.count).toBe(2);
    expect(log.fields).toEqual(["bonusHours", "hours"]);
    const lines = fs.readFileSync(log.file as string, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(lines).toEqual([
      { path: "schedules/s1", before: { hours: 13, bonusHours: null }, after: { hours: 12, bonusHours: 1.5 } },
      { path: "schedules/s2", before: { bonusHours: 2 }, after: { bonusHours: null } },
    ]);
    if (POSIX) {
      expect(fs.statSync(log.file as string).mode & 0o777).toBe(0o600);
      expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
    }
  });

  it("기록은 쓰기 전에 바로 디스크에 남는다 — 중간에 멈춰도 그때까지의 원래 값이 있다", () => {
    const log = openMigrationChangeLog("migrate:roles", { dryRun: false, now: "2026-11-25T00:00:00.000Z", dir: tempDir() });
    log.record({ path: "users/u1", before: { roles: null }, after: { roles: ["worker"] } });
    // close() 전에 읽어도 있다
    expect(fs.readFileSync(log.file as string, "utf8")).toContain("users/u1");
    log.close();
  });

  it("dry-run은 파일을 만들지 않고 셈만 한다", () => {
    const dir = tempDir();
    const log = openMigrationChangeLog("migrate:midnight-split", { dryRun: true, now: "2026-11-25T00:00:00.000Z", dir });
    log.record({ path: "schedules/s1", before: { bonusHours: 1 }, after: { bonusHours: 2 } });
    log.close();
    expect(log.count).toBe(1);
    expect(log.file).toBeNull();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it("바뀐 문서가 없으면(다시 돌린 경우) 파일을 만들지 않는다", () => {
    const dir = tempDir();
    const log = openMigrationChangeLog("migrate:midnight-split", { dryRun: false, now: "2026-11-25T00:00:00.000Z", dir });
    log.close();
    expect(log.file).toBeNull();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it("pickBefore는 없던 필드를 null로, toUpdateData는 null을 필드 지움으로 바꾼다", () => {
    expect(pickBefore({ hours: 3, other: 1 }, ["hours", "bonusHours"])).toEqual({ hours: 3, bonusHours: null });
    const update = toUpdateData({ hours: 3, bonusHours: null });
    expect(update.hours).toBe(3);
    expect(update.bonusHours?.constructor?.name).toMatch(/DeleteTransform/);
  });
});

describe("실행 요약 감사 로그(recordMigrationAudit)", () => {
  function auditDb() {
    const written: Array<{ collection: string; data: Record<string, unknown> }> = [];
    const db = {
      collection: (collection: string) => ({
        doc: () => ({ set: async (data: Record<string, unknown>) => { written.push({ collection, data }); } }),
      }),
    };
    return { db: db as unknown as Parameters<typeof recordMigrationAudit>[0], written };
  }

  it("바뀐 문서 수·필드·기록 파일 이름을 auditLogs에 1건 남긴다(변경 전 값 자체는 싣지 않는다)", async () => {
    const { db, written } = auditDb();
    const recorded = await recordMigrationAudit(
      db,
      "migrate:recalc-surcharge-break",
      { count: 12, fields: ["hours", "bonusHours"], file: "/home/op/app/backups/migrations/migrate-recalc-surcharge-break-2026-11-25T07-08-09.jsonl" },
      { dryRun: false, now: "2026-11-25T07:08:09.123Z" },
    );
    expect(recorded).toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0].collection).toBe("auditLogs");
    expect(written[0].data).toMatchObject({
      action: "system.migration.run",
      resource: "system",
      resourceId: "migrate:recalc-surcharge-break",
      actorRole: "system",
      timestamp: "2026-11-25T07:08:09.123Z",
      summary: { changedCount: 12, fields: ["bonusHours", "hours"], changeLogFile: "migrate-recalc-surcharge-break-2026-11-25T07-08-09.jsonl" },
    });
    expect(written[0].data.expireAt).toBeInstanceOf(Date);
  });

  it("dry-run이거나 바뀐 문서가 없으면 남기지 않는다", async () => {
    const { db, written } = auditDb();
    expect(await recordMigrationAudit(db, "migrate:roles", { count: 3, fields: ["roles"], file: null }, { dryRun: true, now: "now" })).toBe(false);
    expect(await recordMigrationAudit(db, "migrate:roles", { count: 0, fields: [], file: null }, { dryRun: false, now: "now" })).toBe(false);
    expect(written).toEqual([]);
  });
});

describe("문서를 한꺼번에 고치는 스크립트", () => {
  const SCRIPTS_DIR = path.resolve(__dirname, "../../scripts");
  const rewriting = fs.readdirSync(SCRIPTS_DIR)
    .filter((name) => /^migrate-.*\.ts$/.test(name))
    .map((name) => ({ name, source: fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8") }));

  it("목록이 비어 있지 않다", () => {
    expect(rewriting.map((script) => script.name)).toEqual(expect.arrayContaining([
      "migrate-recalc-surcharge-break.ts",
      "migrate-midnight-split.ts",
      "migrate-day-activity-extended.ts",
      "migrate-roles.ts",
    ]));
  });

  it.each(rewriting.map((script) => [script.name, script.source]))("%s — 읽기 수를 먼저 보이고(--yes), 쓰기 전에 변경 전 값을 기록하고, 요약을 감사 로그에 남긴다", (_name, source) => {
    expect(source).toContain("confirmEstimatedReads(");
    expect(source).toContain("openMigrationChangeLog(");
    expect(source).toContain("recordMigrationAudit(");
    // 문서를 고치는 곳(writer.update/set, 근무 갱신 목록)마다 바로 앞에 changeLog.record가 있다.
    const writes = [...source.matchAll(/writer\.(update|set)\(|scheduleUpdates\.push\(/g)].map((match) => match.index ?? 0);
    expect(writes.length).toBeGreaterThan(0);
    for (const index of writes) {
      const before = source.slice(Math.max(0, index - 600), index);
      expect(before).toMatch(/changeLog\.record\(/);
    }
  });

  it.each(rewriting.map((script) => [script.name, script.source]))("%s — 근무 갱신은 캐시 게이트·신호와 같은 배치로 커밋한다(D2-02)", (_name, source) => {
    expect(source).not.toContain("bumpScheduleCacheSources(");
    if (source.includes("scheduleUpdates.push(")) expect(source).toContain("commitScheduleUpdates(");
  });
});
