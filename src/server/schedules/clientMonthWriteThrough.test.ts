// src/server/schedules/clientMonthWriteThrough.test.ts
// 대상자-월 캐시 write-through(`clientMonthWriteThrough.ts`)의 단위 테스트 — 고친 근무 목록·찍는 게이트 값·건너뛰는 경우(낡은 캐시·스키마·
// 상한 넘는 후보·크기·쓰기 몫)·읽기 수. 라우트에서의 동일성(무작위 저장·삭제 뒤 = 원본 재계산)은 `clientMonthWriteThrough.route.test.ts`,
// 에뮬레이터는 `tests/integration/clientMonthWriteThrough.route.test.ts`.
import { describe, expect, it } from "vitest";
import {
  WRITE_THROUGH_MAX_CACHE_BYTES,
  planClientMonthCachePatches,
  patchClientMonthSchedules,
  prepareClientMonthWriteThrough,
  readFreshClientMonthCaches,
  type FreshClientMonthCache,
} from "./clientMonthWriteThrough";
import { CLIENT_MONTH_CACHE_SCHEMA_VERSION, clientMonthCachePayload } from "@/server/cache/reportCache";
import { MAX_SCHEDULE_TRANSACTION_WRITES, WRITE_THROUGH_MAX_CLIENT_MONTHS } from "@/domain/schedule/scheduleMutation";
import type { Firestore, Transaction } from "@/server/firebase/firestore";
import type { Schedule } from "@/types";
import { seeded } from "./scheduleRouteFakeDb";

const NOW = "2026-11-19T00:00:00.000Z";
const MARCH = { from: "2027-02-28", to: "2027-04-01" };

function shift(id: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, clientId: "c1", clientName: "대상자", service: "활동지원", workerId: "w1", workerName: "인력",
    date: "2027-03-10", startTime: "09:00", endTime: "12:00", hours: 3, note: "",
    createdBy: "admin-1", updatedBy: "admin-1", createdAt: NOW, updatedAt: NOW, ...over,
  } as Schedule;
}

/** 트랜잭션·DB 대역 — 문서 경로 → 데이터, getAll 호출을 기록한다. */
function fakeTransaction(docs: Record<string, Record<string, unknown>>) {
  const calls: string[][] = [];
  const db = { collection: (name: string) => ({ doc: (id: string) => ({ id, path: `${name}/${id}` }) }) } as unknown as Firestore;
  const transaction = {
    getAll: async (...refs: Array<{ id: string; path: string }>) => {
      calls.push(refs.map((ref) => ref.path));
      return refs.map((ref) => ({ id: ref.id, data: () => docs[ref.path] }));
    },
  } as unknown as Transaction;
  return { db, transaction, calls };
}

const gates = (clientId: string, versions: [number, number, number]) => ({
  [`schedulesClient-${clientId}-2027-02`]: versions[0],
  [`schedulesClient-${clientId}-2027-03`]: versions[1],
  [`schedulesClient-${clientId}-2027-04`]: versions[2],
});

function marchCache(clientId: string, schedules: Schedule[], versions: [number, number, number]) {
  return clientMonthCachePayload(clientId, 2027, 3, schedules, gates(clientId, versions), "2026-11-01T00:00:00.000Z");
}

describe("patchClientMonthSchedules — 캐시 근무에 이 커밋의 최종 근무를 반영", () => {
  it("지운 근무는 빼고, 고친 근무는 새 값으로, 새 근무는 범위 안이면 넣고, 다른 대상자·범위 밖으로 옮긴 근무는 뺀다", () => {
    const cached = [shift("a", { date: "2027-02-28" }), shift("b"), shift("c"), shift("d"), shift("e", { date: "2027-04-01" })];
    const finals = new Map<string, Schedule | null>([
      ["b", null],
      ["c", shift("c", { startTime: "13:00", endTime: "15:00" })],
      ["d", shift("d", { clientId: "c2" })],
      ["e", shift("e", { date: "2027-04-02" })],
      ["new-in", shift("new-in", { date: "2027-03-31" })],
      ["new-out", shift("new-out", { date: "2027-02-27" })],
      ["other", shift("other", { clientId: "c2" })],
    ]);

    const patched = patchClientMonthSchedules(cached, finals, "c1", MARCH);

    expect(patched.map((schedule) => schedule.id)).toEqual(["a", "c", "new-in"]);
    expect(patched[1].startTime).toBe("13:00");
    // 바뀌지 않은 근무는 캐시의 것 그대로다.
    expect(patched[0]).toBe(cached[0]);
  });

  it("순서는 빌더 조회와 같다 — 날짜, 같으면 문서 id(코드 단위 — 대문자가 소문자보다 앞)", () => {
    const cached = [shift("b"), shift("x", { date: "2027-03-11" })];
    const finals = new Map<string, Schedule | null>([["B", shift("B")], ["a", shift("a")], ["_", shift("_")]]);
    expect(patchClientMonthSchedules(cached, finals, "c1", MARCH).map((schedule) => schedule.id)).toEqual(["B", "_", "a", "b", "x"]);
  });
});

describe("planClientMonthCachePatches — 고친 문서와 찍는 게이트 값", () => {
  const fresh = (clientId: string, schedules: Schedule[], versions: [number, number, number]): FreshClientMonthCache =>
    ({ clientId, year: 2027, month: 3, schedules, gates: gates(clientId, versions) });

  it("빌더와 같은 모양, 찍는 값 = 읽은 값 + (이 커밋이 올리는 게이트면 1)", () => {
    const [patch] = planClientMonthCachePatches(
      [fresh("c1", [shift("a")], [4, 7, 0])],
      new Map([["n", shift("n", { date: "2027-04-01" })]]),
      ["c1-2027-03", "c1-2027-04", "c9-2027-03"],
      10,
      NOW,
    );
    expect(patch).toEqual({
      cacheId: "clientMonth-c1-2027-03",
      payload: clientMonthCachePayload("c1", 2027, 3, [shift("a"), shift("n", { date: "2027-04-01" })], gates("c1", [4, 8, 1]), NOW),
    });
    expect(Object.keys(patch.payload)).toEqual(Object.keys(marchCache("c1", [], [0, 0, 0])));
  });

  it("쓰기 몫만큼만(캐시 순서대로), 몫이 0이면 고치지 않는다", () => {
    const caches = [fresh("c1", [], [0, 0, 0]), fresh("c2", [], [0, 0, 0])];
    expect(planClientMonthCachePatches(caches, new Map(), ["c1-2027-03", "c2-2027-03"], 1, NOW).map((patch) => patch.cacheId))
      .toEqual(["clientMonth-c1-2027-03"]);
    expect(planClientMonthCachePatches(caches, new Map(), ["c1-2027-03", "c2-2027-03"], 0, NOW)).toEqual([]);
  });

  it("고친 근무 목록이 크기 상한을 넘는 캐시는 건너뛴다(무효화) — 다음 캐시는 고친다", () => {
    const longNote = "가".repeat(Math.ceil(WRITE_THROUGH_MAX_CACHE_BYTES / 3) + 10);
    const caches = [fresh("c1", [shift("big", { note: longNote })], [0, 0, 0]), fresh("c2", [], [0, 0, 0])];
    const patches = planClientMonthCachePatches(caches, new Map(), ["c1-2027-03", "c2-2027-03"], 10, NOW);
    expect(patches.map((patch) => patch.cacheId)).toEqual(["clientMonth-c2-2027-03"]);
    // 한글 1자 = UTF-8 3바이트 — 글자 수가 아니라 바이트로 잰다.
    const justUnder = "가".repeat(Math.floor((WRITE_THROUGH_MAX_CACHE_BYTES - 2_000) / 3));
    expect(planClientMonthCachePatches([fresh("c1", [shift("ok", { note: justUnder })], [0, 0, 0])], new Map(), ["c1-2027-03"], 10, NOW))
      .toHaveLength(1);
  });

  it("쓰기 몫 안에서만 고치므로 write-through 때문에 커밋 전 쓰기 상한을 넘지 않는다(무작위 2,000회)", () => {
    const random = seeded(55);
    for (let round = 0; round < 2_000; round += 1) {
      const base = Math.floor(random() * (MAX_SCHEDULE_TRANSACTION_WRITES + 1));
      const count = 1 + Math.floor(random() * WRITE_THROUGH_MAX_CLIENT_MONTHS);
      const caches = Array.from({ length: count }, (_, index) => fresh(`c${index}`, [], [0, 0, 0]));
      const patches = planClientMonthCachePatches(caches, new Map(), caches.map((cache) => `${cache.clientId}-2027-03`),
        MAX_SCHEDULE_TRANSACTION_WRITES - base, NOW);
      expect(base + patches.length).toBeLessThanOrEqual(MAX_SCHEDULE_TRANSACTION_WRITES);
      expect(patches).toHaveLength(Math.min(count, MAX_SCHEDULE_TRANSACTION_WRITES - base));
    }
  });
});

describe("readFreshClientMonthCaches — 트랜잭션 안의 읽기", () => {
  it("캐시가 없으면 캐시 문서만 읽고(없는 문서도 1건) 게이트는 읽지 않는다", async () => {
    const { db, transaction, calls } = fakeTransaction({});
    expect(await readFreshClientMonthCaches(transaction, db, ["c1-2027-03"])).toEqual([]);
    expect(calls).toEqual([["reportCaches/clientMonth-c1-2027-03"]]);
  });

  it("맞는 캐시는 게이트(전월·당월·익월)를 읽어 돌려주고, 같은 대상자의 이웃 달 게이트는 한 번만 읽는다", async () => {
    const { db, transaction, calls } = fakeTransaction({
      "reportCaches/clientMonth-c1-2027-03": marchCache("c1", [shift("a")], [1, 2, 0]),
      "reportCaches/clientMonth-c1-2027-04": clientMonthCachePayload("c1", 2027, 4, [], {
        "schedulesClient-c1-2027-03": 2, "schedulesClient-c1-2027-04": 0, "schedulesClient-c1-2027-05": 0,
      }, NOW),
      "reportSources/schedulesClient-c1-2027-02": { version: 1 },
      "reportSources/schedulesClient-c1-2027-03": { version: 2 },
    });
    const caches = await readFreshClientMonthCaches(transaction, db, ["c1-2027-03", "c1-2027-04"]);
    expect(caches.map(({ year, month, gates: values }) => ({ year, month, values }))).toEqual([
      { year: 2027, month: 3, values: gates("c1", [1, 2, 0]) },
      { year: 2027, month: 4, values: { "schedulesClient-c1-2027-03": 2, "schedulesClient-c1-2027-04": 0, "schedulesClient-c1-2027-05": 0 } },
    ]);
    expect(calls[1]).toEqual([
      "reportSources/schedulesClient-c1-2027-02", "reportSources/schedulesClient-c1-2027-03",
      "reportSources/schedulesClient-c1-2027-04", "reportSources/schedulesClient-c1-2027-05",
    ]);
  });

  it("다른 쓰기가 게이트를 올렸으면(낡은 캐시) 돌려주지 않는다 — 그 캐시는 무효화만", async () => {
    const { db, transaction } = fakeTransaction({
      "reportCaches/clientMonth-c1-2027-03": marchCache("c1", [shift("a")], [0, 2, 0]),
      "reportSources/schedulesClient-c1-2027-03": { version: 3 },
    });
    expect(await readFreshClientMonthCaches(transaction, db, ["c1-2027-03"])).toEqual([]);
  });

  it("스키마가 다르거나 근무 목록이 없는 캐시는 없는 것으로 본다(게이트를 읽지 않는다)", async () => {
    const { db, transaction, calls } = fakeTransaction({
      "reportCaches/clientMonth-c1-2027-03": { ...marchCache("c1", [], [0, 0, 0]), schemaVersion: CLIENT_MONTH_CACHE_SCHEMA_VERSION + 1 },
      "reportCaches/clientMonth-c2-2027-03": { ...marchCache("c2", [], [0, 0, 0]), schedules: "망가짐" },
    });
    expect(await readFreshClientMonthCaches(transaction, db, ["c1-2027-03", "c2-2027-03"])).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("관여한 대상자-월이 상한을 넘으면(대상자가 많은 일괄 청크) 아무것도 읽지 않는다", async () => {
    const { db, transaction, calls } = fakeTransaction({});
    const keys = Array.from({ length: WRITE_THROUGH_MAX_CLIENT_MONTHS + 1 }, (_, index) => `c${index}-2027-03`);
    expect(await readFreshClientMonthCaches(transaction, db, keys)).toEqual([]);
    expect(await readFreshClientMonthCaches(transaction, db, [])).toEqual([]);
    expect(calls).toEqual([]);
    await readFreshClientMonthCaches(transaction, db, keys.slice(0, WRITE_THROUGH_MAX_CLIENT_MONTHS));
    expect(calls).toHaveLength(1);
  });

  it("대상자 id에 '-'가 있어도 키를 대상자·연·월로 나눈다", async () => {
    const { db, transaction, calls } = fakeTransaction({});
    await readFreshClientMonthCaches(transaction, db, ["client-with-dash-2027-03"]);
    expect(calls).toEqual([["reportCaches/clientMonth-client-with-dash-2027-03"]]);
  });
});

describe("prepareClientMonthWriteThrough — 후보는 저장·삭제하는 근무(수정 전 포함)의 대상자-월", () => {
  it("후보를 근무의 (대상자, 시작일의 달)로 모으고, 쓰기 몫이 없으면 읽지도 않는다", async () => {
    const docs = {
      "reportCaches/clientMonth-c1-2027-03": marchCache("c1", [shift("a")], [0, 0, 0]),
    };
    const sources = [shift("a", { date: "2027-03-31" }), shift("a", { date: "2027-04-01" })];
    const finals = new Map([["a", shift("a", { date: "2027-04-01" })]]);

    const first = fakeTransaction(docs);
    const patches = await prepareClientMonthWriteThrough(first.transaction, first.db, {
      sources, bumpedClientMonthKeys: ["c1-2027-03", "c1-2027-04"], finals, writeBudget: 5, now: NOW,
    });
    expect(first.calls[0]).toEqual(["reportCaches/clientMonth-c1-2027-03", "reportCaches/clientMonth-c1-2027-04"]);
    expect(patches).toHaveLength(1);
    expect(patches[0].payload.sourceVersions).toEqual(gates("c1", [0, 1, 1]));
    expect((patches[0].payload.schedules as Schedule[]).map((schedule) => schedule.date)).toEqual(["2027-04-01"]);

    const none = fakeTransaction(docs);
    expect(await prepareClientMonthWriteThrough(none.transaction, none.db, {
      sources, bumpedClientMonthKeys: ["c1-2027-03"], finals, writeBudget: 0, now: NOW,
    })).toEqual([]);
    expect(none.calls).toEqual([]);
  });
});
