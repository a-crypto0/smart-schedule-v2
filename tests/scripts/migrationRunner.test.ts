// tests/scripts/migrationRunner.test.ts
// 마이그레이션이 근무를 고친 뒤 올리는 캐시 소스 — 저장 경로(POST/DELETE)와 같은 키여야 한다.
// 예전 헬퍼는 조직 단위 `schedules-{월}`만 올려서 달력·지원인력 달력 캐시가 옛 값을 줬다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { bumpScheduleCacheSources, confirmEstimatedReads } from "../../scripts/lib/migrationRunner";

interface Write { path: string; data: Record<string, unknown> }

function fakeDb() {
  const commits: Write[][] = [];
  const db = {
    collection: (collection: string) => ({ doc: (id: string) => ({ path: `${collection}/${id}` }) }),
    batch: () => {
      const writes: Write[] = [];
      return {
        set: (ref: { path: string }, data: Record<string, unknown>) => { writes.push({ path: ref.path, data }); },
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
