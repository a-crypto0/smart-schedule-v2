// src/server/directory/rebuildDerivedDocs.test.ts
// 자가 치유 재생성의 **비용 상한**과 **연도 창**을 고정한다.
//
// 이 엔드포인트는 인증된 사용자면 누구나 부를 수 있다. "이미 완전하면 원본을 읽지 않는다"가
// 깨지면 요약을 만들어 아낀 읽기를 재생성이 도로 태운다.
import { beforeEach, describe, expect, it } from "vitest";
import type { Firestore } from "@/server/firebase/firestore";
import { rebuildDerivedDocs } from "@/server/directory/rebuildDerivedDocs";

interface FakeState {
  /** 원본 컬렉션 전체 조회 기록 — 비용 상한 검증의 핵심. */
  sourceReads: string[];
  /** 기록된 문서: id → 페이로드. */
  writes: Map<string, Record<string, unknown>>;
}

function makeFakeDb(seed: Record<string, Record<string, unknown>>): { db: Firestore; state: FakeState } {
  const stored: Record<string, Record<string, unknown>> = { ...seed };
  const state: FakeState = { sourceReads: [], writes: new Map() };

  const docRef = (collection: string, id: string) => ({
    get: async () => ({ id, data: () => stored[`${collection}/${id}`] }),
    set: async (payload: Record<string, unknown>) => {
      stored[`${collection}/${id}`] = payload;
      state.writes.set(`${collection}/${id}`, payload);
    },
  });

  const db = {
    collection: (name: string) => ({
      doc: (id: string) => docRef(name, id),
      get: async () => {
        state.sourceReads.push(name);
        const docs = Object.entries(stored)
          .filter(([key]) => key.startsWith(`${name}/`))
          .map(([key, data]) => ({ id: key.slice(name.length + 1), data: () => data }));
        return { docs, size: docs.length };
      },
    }),
    batch: () => {
      const queued: Array<[string, Record<string, unknown>]> = [];
      return {
        set: (ref: { __key: string }, payload: Record<string, unknown>) => queued.push([ref.__key, payload]),
        commit: async () => {
          for (const [key, payload] of queued) {
            stored[key] = payload;
            state.writes.set(key, payload);
          }
        },
      };
    },
  };

  // batch()가 쓰는 ref는 키만 있으면 된다 — collection().doc()을 그 모양으로 덧씌운다.
  const originalCollection = db.collection;
  db.collection = (name: string) => ({
    ...originalCollection(name),
    doc: (id: string) => ({ ...docRef(name, id), __key: `${name}/${id}` }),
  });

  return { db: db as unknown as Firestore, state };
}

const COMPLETE_DIRECTORY = { entries: {}, complete: true };
const COMPLETE_CLIENT_DIRECTORY = { entries: {}, complete: true };
const COMPLETE_INDEX = { dates: {}, complete: true };

describe("rebuildDerivedDocs", () => {
  let seq = 0;
  beforeEach(() => { seq += 1; });

  it("이미 완전하면 원본을 한 번도 읽지 않는다 (비용 상한)", async () => {
    const { db, state } = makeFakeDb({
      "directories/workers": COMPLETE_DIRECTORY,
      "directories/clients": COMPLETE_CLIENT_DIRECTORY,
      "holidayIndex/2026": COMPLETE_INDEX,
    });
    const result = await rebuildDerivedDocs(db, { currentYear: 2026 });
    expect(result).toEqual({ workerDirectory: false, clientDirectory: false, holidayIndex: false });
    expect(state.sourceReads).toEqual([]);
    expect(state.writes.size).toBe(0);
  });

  it("조각이면 원본 전체에서 다시 만들고 완전 표시를 찍는다", async () => {
    const { db, state } = makeFakeDb({
      // 증분 갱신이 만든 조각 — 표시가 없다.
      "directories/workers": { entries: { w1: { name: "가", roles: ["worker"] } } },
      "directories/clients": { entries: { c1: { name: "대상자" } } },
      "clients/c1": { name: "대상자", isActive: true },
      "holidayIndex/2026": { dates: { "2026-01-01": "신정" } },
      "users/w1": { name: "가", roles: ["worker"], isActive: true },
      "users/w2": { name: "나", roles: ["coach"], isActive: true },
      "users/s1": { name: "다", roles: ["staff"], isActive: true },
      "holidays/2026-01-01": { name: "신정" },
      "holidays/2026-05-01": { name: "근로자의날" },
    });
    const result = await rebuildDerivedDocs(db, { currentYear: 2026 });
    expect(result).toEqual({ workerDirectory: true, clientDirectory: true, holidayIndex: true });
    expect(state.sourceReads.sort()).toEqual(["clients", "holidays", "users"]);

    // 대상자 요약에는 이름·팀만 담는다 — 금액·바우처는 검색 결과로 나가지 않는다.
    const clientDirectory = state.writes.get("directories/clients")!;
    expect(clientDirectory.complete).toBe(true);
    expect(clientDirectory.entries).toEqual({ c1: { name: "대상자" } });

    const directory = state.writes.get("directories/workers")!;
    expect(directory.complete).toBe(true);
    // staff는 인력 디렉터리 대상이 아니다.
    expect(Object.keys(directory.entries as object).sort()).toEqual(["w1", "w2"]);
    // 명세서는 완성된 디렉터리에서만 현재 이름을 쓴다 — 같은 batch에서 이름 게이트를 올린다(설계 D3-04).
    expect(state.writes.get("reportSources/workerNames-all")).toMatchObject({ updatedAt: expect.any(String) });

    const index2026 = state.writes.get("holidayIndex/2026")!;
    expect(index2026.complete).toBe(true);
    expect(index2026.dates).toEqual({ "2026-01-01": "신정", "2026-05-01": "근로자의날" });
  });

  it("공휴일이 없는 해에도 빈 문서를 쓴다 (안 그러면 매 세션 재생성이 반복된다)", async () => {
    const { db, state } = makeFakeDb({ "holidays/2026-01-01": { name: "신정" } });
    await rebuildDerivedDocs(db, { currentYear: 2026 });
    // 달력은 year-1 … year를 읽는다 — 앞뒤로 넉넉히 덮어야 "없음"과 "미생성"이 구분된다.
    for (const year of ["2024", "2025", "2026", "2027"]) {
      const written = state.writes.get(`holidayIndex/${year}`);
      expect(written, `${year} 문서가 없다`).toBeDefined();
      expect(written!.complete).toBe(true);
    }
    expect(state.writes.get("holidayIndex/2025")!.dates).toEqual({});
  });

  it("동시 요청은 한 번으로 합쳐진다 (배포 직후 몰릴 때)", async () => {
    const { db, state } = makeFakeDb({ "users/w1": { name: "가", roles: ["worker"], isActive: true } });
    await Promise.all([
      rebuildDerivedDocs(db, { currentYear: 2030 + seq }),
      rebuildDerivedDocs(db, { currentYear: 2030 + seq }),
      rebuildDerivedDocs(db, { currentYear: 2030 + seq }),
    ]);
    expect(state.sourceReads.filter((name) => name === "users")).toHaveLength(1);
  });

  it("요청한 해의 색인이 없으면 올해가 완전해도 다시 만들고, 그 해 문서도 쓴다 (설계 D2-03)", async () => {
    const { db, state } = makeFakeDb({
      "directories/workers": COMPLETE_DIRECTORY,
      "directories/clients": COMPLETE_CLIENT_DIRECTORY,
      "holidayIndex/2026": COMPLETE_INDEX,
      "holidays/2019-01-01": { name: "신정" },
    });
    // 달력이 2019년을 보면 2018·2019를 읽는다 — 올해만 보면 이 폴백이 영원히 이어졌다.
    const result = await rebuildDerivedDocs(db, { currentYear: 2026, holidayYears: [2018, 2019] });
    expect(result).toEqual({ workerDirectory: false, clientDirectory: false, holidayIndex: true });
    expect(state.sourceReads).toEqual(["holidays"]);
    expect(state.writes.get("holidayIndex/2018")).toMatchObject({ complete: true, dates: {} });
    expect(state.writes.get("holidayIndex/2019")).toMatchObject({ complete: true, dates: { "2019-01-01": "신정" } });
  });

  it("요청한 해까지 완전하면 원본을 읽지 않는다", async () => {
    const { db, state } = makeFakeDb({
      "directories/workers": COMPLETE_DIRECTORY,
      "directories/clients": COMPLETE_CLIENT_DIRECTORY,
      "holidayIndex/2025": COMPLETE_INDEX,
      "holidayIndex/2026": COMPLETE_INDEX,
    });
    const result = await rebuildDerivedDocs(db, { currentYear: 2026, holidayYears: [2025] });
    expect(result.holidayIndex).toBe(false);
    expect(state.sourceReads).toEqual([]);
  });

  it("인력 디렉터리 키는 문서 id다 — 문서에 남은 uid 사본이 덮지 못한다 (E15)", async () => {
    const { db, state } = makeFakeDb({
      "users/w1": { uid: "stale-copy", name: "가", roles: ["worker"], isActive: true },
    });
    await rebuildDerivedDocs(db, { currentYear: 2040 + seq });
    expect(Object.keys(state.writes.get("directories/workers")!.entries as object)).toEqual(["w1"]);
  });

  it("force는 완전한 문서도 다시 만든다 (원본을 직접 편집해 어긋났을 때의 복구)", async () => {
    const { db, state } = makeFakeDb({
      "directories/workers": COMPLETE_DIRECTORY,
      "directories/clients": COMPLETE_CLIENT_DIRECTORY,
      "holidayIndex/2026": COMPLETE_INDEX,
      "users/w1": { name: "가", roles: ["worker"], isActive: true },
    });
    const result = await rebuildDerivedDocs(db, { force: true, currentYear: 2026 });
    expect(result).toEqual({ workerDirectory: true, clientDirectory: true, holidayIndex: true });
    expect(Object.keys(state.writes.get("directories/workers")!.entries as object)).toEqual(["w1"]);
  });
});
