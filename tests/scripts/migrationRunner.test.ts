// tests/scripts/migrationRunner.test.ts
// 마이그레이션이 근무를 고친 뒤 올리는 캐시 소스 — 저장 경로(POST/DELETE)와 같은 키여야 한다.
// 예전 헬퍼는 조직 단위 `schedules-{월}`만 올려서 달력·지원인력 달력 캐시가 옛 값을 줬다.
import { describe, expect, it } from "vitest";
import { bumpScheduleCacheSources } from "../../scripts/lib/migrationRunner";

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

  it("고친 근무가 없으면 아무것도 쓰지 않는다", async () => {
    const { db, commits } = fakeDb();
    expect(await bumpScheduleCacheSources(db, [], "now")).toEqual({ sourceWrites: 0, signalWrites: 0 });
    expect(commits).toEqual([]);
  });
});
