// src/services/client-month-cache.test.ts
// 달력 대상자-월 IndexedDB 캐시의 보관 정책(A4-006·B5-009).
// "최대 24시간"은 읽을 때 무시하는 기준일 뿐이라 만료 항목이 300건 상한에 밀릴 때까지 디스크에 남았고,
// 로그아웃해도(공유 PC 정책이 아니면) 그 사람의 근무 문서·메모가 그대로 남았다.
//
// 이 파일은 node 환경이라 IndexedDB가 없다 — 모듈이 쓰는 만큼만 흉내 낸 메모리 구현을 끼운다.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  CLIENT_MONTH_CACHE_MAX_AGE_MS,
  clearClientMonthCache,
  readCachedClientMonths,
  writeCachedClientMonth,
} from "./client-month-cache";

type Row = { key: string; savedAt: number } & Record<string, unknown>;

/** 저장된 행 — 테스트가 디스크에 무엇이 남았는지 직접 본다. */
const rows = new Map<string, Row>();

class FakeKeyRange {
  constructor(readonly lower: unknown, readonly upper: unknown, readonly lowerOpen = false, readonly upperOpen = false) {}
  static bound(lower: unknown, upper: unknown) { return new FakeKeyRange(lower, upper); }
  static upperBound(upper: unknown, open = false) { return new FakeKeyRange(undefined, upper, false, open); }
  includes(value: unknown): boolean {
    const v = value as string | number;
    if (this.lower !== undefined && (this.lowerOpen ? v <= (this.lower as typeof v) : v < (this.lower as typeof v))) return false;
    if (this.upper !== undefined && (this.upperOpen ? v >= (this.upper as typeof v) : v > (this.upper as typeof v))) return false;
    return true;
  }
}

function request<T>(produce: () => T) {
  const req: { result?: T; error?: unknown; onsuccess?: () => void; onerror?: () => void } = {};
  queueMicrotask(() => {
    try {
      req.result = produce();
      req.onsuccess?.();
    } catch (error) {
      req.error = error;
      req.onerror?.();
    }
  });
  return req;
}

function cursorRequest(range: FakeKeyRange | null) {
  const matches = [...rows.values()]
    .filter((row) => !range || range.includes(row.savedAt))
    .sort((a, b) => a.savedAt - b.savedAt);
  let index = 0;
  const req: { result: unknown; onsuccess?: () => void; onerror?: () => void } = { result: null };
  const step = () => queueMicrotask(() => {
    const row = matches[index];
    req.result = row
      ? { value: row, delete: () => { rows.delete(row.key); }, continue: () => { index += 1; step(); } }
      : null;
    req.onsuccess?.();
  });
  step();
  return req;
}

const store = {
  get: (key: string) => request(() => rows.get(key)),
  put: (value: Row) => request(() => { rows.set(value.key, structuredClone(value)); }),
  delete: (key: string | FakeKeyRange) => request(() => {
    for (const k of [...rows.keys()]) if (key instanceof FakeKeyRange ? key.includes(k) : k === key) rows.delete(k);
  }),
  clear: () => request(() => { rows.clear(); }),
  count: () => request(() => rows.size),
  index: () => ({ openCursor: (range: FakeKeyRange | null = null) => cursorRequest(range) }),
  createIndex: () => {},
};

const fakeIndexedDb = {
  open: () => {
    const req: { result?: unknown; onupgradeneeded?: () => void; onsuccess?: () => void } = {};
    const db = {
      createObjectStore: () => store,
      transaction: () => ({ objectStore: () => store }),
    };
    queueMicrotask(() => {
      req.result = db;
      req.onupgradeneeded?.();
      req.onsuccess?.();
    });
    return req;
  },
};

beforeAll(() => {
  Object.assign(globalThis, { indexedDB: fakeIndexedDb, IDBKeyRange: FakeKeyRange });
});

const T0 = Date.parse("2026-11-01T09:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const month = "2026-11";
const value = (stamp: string) => ({ stamp, schedules: [] });
const storedKeys = () => [...rows.keys()].sort();

beforeEach(async () => {
  await clearClientMonthCache({ persistent: true });
  rows.clear();
});

describe("client-month-cache — 만료 항목은 지운다", () => {
  it("읽을 때 24시간이 지난 항목을 쓰지 않을 뿐 아니라 디스크에서 지운다", async () => {
    await writeCachedClientMonth("u1", "old", month, value("a"), T0);
    await writeCachedClientMonth("u1", "fresh", month, value("b"), T0 + 23 * HOUR);
    expect(storedKeys()).toEqual(["u1:fresh:2026-11", "u1:old:2026-11"]);

    const now = T0 + CLIENT_MONTH_CACHE_MAX_AGE_MS + 1;
    const found = await readCachedClientMonths("u1", month, ["old", "fresh"], now);
    expect([...found.keys()]).toEqual(["fresh"]);
    expect(storedKeys()).toEqual(["u1:fresh:2026-11"]);
  });

  it("다른 사람·다른 달의 만료 항목도 읽기·쓰기 때 함께 지운다(대상자명·메모가 남지 않게)", async () => {
    await writeCachedClientMonth("u2", "c9", "2026-09", value("x"), T0);
    await writeCachedClientMonth("u1", "c1", month, value("y"), T0 + 25 * HOUR);
    expect(storedKeys()).toEqual(["u1:c1:2026-11"]);
  });

  it("24시간 안의 항목은 그대로 둔다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    const found = await readCachedClientMonths("u1", month, ["c1"], T0 + CLIENT_MONTH_CACHE_MAX_AGE_MS - 1);
    expect(found.get("c1")?.stamp).toBe("a");
    expect(storedKeys()).toEqual(["u1:c1:2026-11"]);
  });
});

describe("client-month-cache — 로그아웃", () => {
  it("공유 PC 정책이 아니어도 로그아웃한 사람(uid)의 항목은 디스크에서 지운다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    await writeCachedClientMonth("u1", "c2", "2026-10", value("b"), T0);
    await writeCachedClientMonth("u2", "c1", month, value("c"), T0);

    await clearClientMonthCache({ uid: "u1" });

    expect(storedKeys()).toEqual(["u2:c1:2026-11"]);
    expect((await readCachedClientMonths("u1", month, ["c1"], T0 + HOUR)).size).toBe(0);
  });

  it("uid가 없으면(이미 세션이 없는 경우) 메모리만 비우고 디스크는 정책을 따른다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    await clearClientMonthCache();
    expect(storedKeys()).toEqual(["u1:c1:2026-11"]);
  });

  it("공유 PC 정책이면 모든 사람의 항목을 비운다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    await writeCachedClientMonth("u2", "c1", month, value("b"), T0);
    await clearClientMonthCache({ uid: "u1", persistent: true });
    expect(storedKeys()).toEqual([]);
  });
});
