import type { Schedule } from "@/types";

export const HISTORICAL_SCHEDULE_CACHE_PREFIX = "historical-";
export const HISTORICAL_SCHEDULE_CACHE_VERSION = 1;
export const HISTORICAL_SCHEDULE_CACHE_TTL_MS = 15 * 60 * 1000;
export const SCHEDULE_HISTORY_INVALIDATED_EVENT = "schedule-history-invalidated";

interface HistoricalScheduleCacheEntry {
  version: number;
  cachedAt: number;
  data: Schedule[];
}

export function readHistoricalScheduleCache(
  storage: Storage,
  key: string,
  now = Date.now(),
): Schedule[] | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const entry = JSON.parse(raw) as Partial<HistoricalScheduleCacheEntry>;
    if (
      entry.version !== HISTORICAL_SCHEDULE_CACHE_VERSION
      || typeof entry.cachedAt !== "number"
      || now - entry.cachedAt > HISTORICAL_SCHEDULE_CACHE_TTL_MS
      || !Array.isArray(entry.data)
    ) {
      storage.removeItem(key);
      return null;
    }
    return entry.data;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

export function writeHistoricalScheduleCache(
  storage: Storage,
  key: string,
  data: Schedule[],
  now = Date.now(),
): void {
  storage.setItem(key, JSON.stringify({
    version: HISTORICAL_SCHEDULE_CACHE_VERSION,
    cachedAt: now,
    data,
  } satisfies HistoricalScheduleCacheEntry));
}

export function clearHistoricalScheduleCache(storage: Storage): void {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(HISTORICAL_SCHEDULE_CACHE_PREFIX)) keys.push(key);
  }
  keys.forEach((key) => storage.removeItem(key));
}

export function invalidateHistoricalScheduleCache(): void {
  if (typeof window === "undefined") return;
  try { clearHistoricalScheduleCache(window.sessionStorage); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(SCHEDULE_HISTORY_INVALIDATED_EVENT));
}
