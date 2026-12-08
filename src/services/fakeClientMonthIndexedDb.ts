// src/services/fakeClientMonthIndexedDb.ts
// 테스트 전용: 대상자-월 캐시(`client-month-cache`)가 쓰는 만큼만 흉내 낸 메모리 IndexedDB.
// node·jsdom 테스트 환경에는 IndexedDB가 없어, 메모리 층만 보는 테스트는 "디스크에 남았는가"(A4-006·B5-009)를 못 본다.
// `installFakeClientMonthIndexedDb()`가 전역 `indexedDB`·`IDBKeyRange`를 끼우고, 돌려준 `rows`로 디스크에 남은 항목을 직접 본다.
// 아무것도 import하지 않는다.

type Row = { key: string; savedAt: number } & Record<string, unknown>;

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

/** 저장된 행 — 테스트가 디스크에 무엇이 남았는지 직접 본다. */
export function installFakeClientMonthIndexedDb(): { rows: Map<string, Row>; storedKeys: () => string[] } {
  const rows = new Map<string, Row>();

  const cursorRequest = (range: FakeKeyRange | null) => {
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
  };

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

  Object.assign(globalThis, { indexedDB: fakeIndexedDb, IDBKeyRange: FakeKeyRange });
  return { rows, storedKeys: () => [...rows.keys()].sort() };
}
