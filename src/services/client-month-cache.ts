// src/services/client-month-cache.ts
// 달력 "대상자-월" 결과의 브라우저 캐시 — 메모리 + IndexedDB.
//
// 같은 달을 다시 열 때(새로고침·화면 이동·다음 날 재방문) 서버에 묻지 않고 그린다.
// 낡았는지는 여기서 판단하지 않는다 — 항목마다 저장해 둔 **신호 도장**(`domain/schedule/clientMonthSignal.ts`)을
// 호출부가 지금 신호와 비교한다. 이 모듈은 저장·조회·정리만 한다.
//
// 정책:
// - 키에 uid를 넣는다. 같은 기기에서 다른 사람이 로그인해도 남의 항목을 꺼내지 않는다.
// - 읽기 기준 24시간 — 그보다 오래된 항목은 쓰지 않는다. 신호를 올리지 않는 쓰기 경로가 생겨도 하루 안에
//   바로잡힌다. 그리고 **읽기·쓰기 때 만료 항목을 지운다** — 예전에는 무시만 하고 300건 상한에 밀릴 때까지
//   대상자명·근무 시간·메모가 디스크에 남았다(A4-006).
// - 항목 수 상한 300개 — 오래 저장된 것부터 지운다.
// - 로그아웃·비활성 계정 로그아웃 때 **그 사람(uid)의 항목은 정책과 무관하게** 지운다. 다른 사람 항목은
//   남는다(같은 기기의 다음 사용자가 다시 받는 읽기를 아끼는 기본값). 공유 PC 배포는
//   `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`로 전부 비우고, `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0`이면
//   처음부터 메모리만 쓴다.
// - IndexedDB가 없거나 막힌 환경(사생활 보호 모드·일부 인앱 브라우저)에서는 조용히 메모리만 쓴다.
//   캐시는 선택 사항이라 어떤 실패도 화면 동작을 막지 않는다.
import type { Schedule } from "@/types";

export interface CachedClientMonth {
  /** 받을 때의 신호 도장 */
  stamp: string;
  schedules: Schedule[];
}

interface StoredEntry extends CachedClientMonth {
  key: string;
  uid: string;
  clientId: string;
  month: string;
  savedAt: number;
}

const DB_NAME = "smart-schedule-data";
const STORE = "clientMonth";
const SAVED_AT_INDEX = "savedAt";
export const CLIENT_MONTH_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const CLIENT_MONTH_CACHE_MAX_ENTRIES = 300;
/** IndexedDB가 응답하지 않을 때 화면을 붙잡지 않는 상한. */
const IDB_TIMEOUT_MS = 1500;

const PERSISTENT = process.env.NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE !== "0";
const CLEAR_ON_LOGOUT = process.env.NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT === "1";

const memory = new Map<string, StoredEntry>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function entryKey(uid: string, clientId: string, month: string): string {
  return `${uid}:${clientId}:${month}`;
}

function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), IDB_TIMEOUT_MS); });
  return Promise.race([promise.catch(() => fallback), timeout]).finally(() => clearTimeout(timer));
}

function openDb(): Promise<IDBDatabase | null> {
  if (!PERSISTENT || typeof indexedDB === "undefined") return Promise.resolve(null);
  dbPromise ??= withTimeout(new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex(SAVED_AT_INDEX, "savedAt");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }), null);
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function isFresh(entry: StoredEntry | undefined, now: number): entry is StoredEntry {
  return !!entry && now - entry.savedAt < CLIENT_MONTH_CACHE_MAX_AGE_MS;
}

/** uid 하나의 모든 키(`{uid}:…`)를 덮는 범위. */
function uidKeyRange(uid: string): IDBKeyRange {
  const prefix = `${uid}:`;
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

/** 이 사용자·이 달의 대상자 결과를 꺼낸다(메모리 → IndexedDB). 24시간이 지난 항목은 쓰지 않고 지운다. */
export async function readCachedClientMonths(
  uid: string,
  month: string,
  clientIds: string[],
  now = Date.now(),
): Promise<Map<string, CachedClientMonth>> {
  pruneMemory(now);
  const found = new Map<string, CachedClientMonth>();
  const missing: string[] = [];
  for (const clientId of clientIds) {
    const entry = memory.get(entryKey(uid, clientId, month));
    if (isFresh(entry, now)) found.set(clientId, { stamp: entry.stamp, schedules: entry.schedules });
    else missing.push(clientId);
  }
  if (missing.length === 0) return found;

  const db = await openDb();
  if (!db) return found;
  const stored = await withTimeout((async () => {
    const store = db.transaction(STORE, "readonly").objectStore(STORE);
    return Promise.all(missing.map((clientId) =>
      requestToPromise(store.get(entryKey(uid, clientId, month))) as Promise<StoredEntry | undefined>));
  })(), [] as Array<StoredEntry | undefined>);
  for (const entry of stored) {
    if (!isFresh(entry, now)) continue;
    memory.set(entry.key, entry);
    found.set(entry.clientId, { stamp: entry.stamp, schedules: entry.schedules });
  }
  // 디스크에서 만료 항목을 지운다. 화면을 붙잡지 않도록 상한 안에서만 기다린다.
  await withTimeout(pruneStored(db, now), undefined);
  return found;
}

/** 메모리에서 만료 항목을 지운다(디스크와 같은 기준). */
function pruneMemory(now: number): void {
  for (const [key, entry] of memory) if (!isFresh(entry, now)) memory.delete(key);
}

/** 받은 결과를 저장한다. 실패해도 화면에는 영향이 없다. */
export async function writeCachedClientMonth(
  uid: string,
  clientId: string,
  month: string,
  value: CachedClientMonth,
  now = Date.now(),
): Promise<void> {
  const entry: StoredEntry = { key: entryKey(uid, clientId, month), uid, clientId, month, savedAt: now, ...value };
  pruneMemory(now);
  memory.set(entry.key, entry);
  if (memory.size > CLIENT_MONTH_CACHE_MAX_ENTRIES) {
    const oldest = [...memory.values()].sort((a, b) => a.savedAt - b.savedAt)[0];
    memory.delete(oldest.key);
  }

  const db = await openDb();
  if (!db) return;
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    await requestToPromise(store.put(entry));
    await pruneStored(db, now);
  } catch { /* 저장 공간 부족 등 — 캐시는 선택 사항이다 */ }
}

/** 저장 시각 색인을 앞에서부터 훑으며 `limit`개까지 지운다. */
function deleteBySavedAt(store: IDBObjectStore, range: IDBKeyRange | null, limit: number): Promise<void> {
  return new Promise<void>((resolve) => {
    let removed = 0;
    const cursorRequest = store.index(SAVED_AT_INDEX).openCursor(range);
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor || removed >= limit) { resolve(); return; }
      cursor.delete();
      removed += 1;
      cursor.continue();
    };
    cursorRequest.onerror = () => resolve();
  });
}

/** 만료(읽기 기준 24시간이 지난) 항목을 모두 지우고, 그래도 상한을 넘으면 오래 저장된 것부터 지운다. */
async function pruneStored(db: IDBDatabase, now: number): Promise<void> {
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    await deleteBySavedAt(store, IDBKeyRange.upperBound(now - CLIENT_MONTH_CACHE_MAX_AGE_MS), Infinity);
    const excess = (await requestToPromise(store.count())) - CLIENT_MONTH_CACHE_MAX_ENTRIES;
    if (excess > 0) await deleteBySavedAt(store, null, excess);
  } catch { /* 정리 실패는 다음 읽기·쓰기에서 다시 한다 */ }
}

/** 이 사용자가 더는 볼 수 없는 대상자의 항목을 모든 달에서 지운다(담당 해제 등). */
export async function forgetCachedClient(uid: string, clientId: string): Promise<void> {
  const prefix = `${uid}:${clientId}:`;
  for (const key of [...memory.keys()]) if (key.startsWith(prefix)) memory.delete(key);
  const db = await openDb();
  if (!db) return;
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    await requestToPromise(store.delete(IDBKeyRange.bound(prefix, `${prefix}￿`)));
  } catch { /* 무시 */ }
}

/**
 * 로그아웃·비활성 계정 로그아웃 때 부른다. 메모리는 늘 비운다.
 * - `uid`를 주면 **그 사람의 IndexedDB 항목은 정책과 무관하게** 지운다(A4-006) — 로그아웃한 사람의
 *   근무 문서가 디스크에 남지 않게. 다른 사람 항목은 그대로다.
 * - 공유 PC 정책(`NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`, 또는 `persistent: true`)이면 전부 비운다 —
 *   Firestore 영속 캐시와 같은 규칙이다.
 */
export async function clearClientMonthCache(options: { uid?: string | null; persistent?: boolean } = {}): Promise<void> {
  memory.clear();
  const clearAll = options.persistent ?? CLEAR_ON_LOGOUT;
  if (!clearAll && !options.uid) return;
  const db = await openDb();
  if (!db) return;
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    await requestToPromise(clearAll ? store.clear() : store.delete(uidKeyRange(options.uid!)));
  } catch { /* 무시 */ }
}
