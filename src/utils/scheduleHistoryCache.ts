// src/utils/scheduleHistoryCache.ts
import type { Schedule } from "@/types";

const HISTORICAL_SCHEDULE_CACHE_PREFIX = "historical-";
const HISTORICAL_SCHEDULE_CACHE_VERSION = 1;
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

/**
 * 캐시 키가 덮는 월 범위. 키는 `historical-{uid}-{roles}-{year}-{month}` 형태이고,
 * 이월 응답은 **그 달 직전까지**만 조립한다(`through=YYYY-MM`) — 즉
 * `{year-1}-12` ~ `{year}-{month-1}`이다. uid·역할에 `-`가 섞일 수 있으므로 **뒤에서** 자른다.
 */
export function historicalCacheCoveredRange(key: string): { from: string; to: string } | null {
  if (!key.startsWith(HISTORICAL_SCHEDULE_CACHE_PREFIX)) return null;
  const parts = key.split("-");
  const month = Number(parts.at(-1));
  const year = Number(parts.at(-2));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  const to = month === 1
    ? `${year - 1}-12`
    : `${year}-${String(month - 1).padStart(2, "0")}`;
  return { from: `${year - 1}-12`, to };
}

/** 이 캐시 항목이 해당 월(`YYYY-MM`)의 변경에 영향을 받는가. */
export function historicalCacheCoversMonth(key: string, month: string): boolean {
  const range = historicalCacheCoveredRange(key);
  return range !== null && month >= range.from && month <= range.to;
}

/**
 * `affectedMonths`(YYYY-MM)에 실제로 걸리는 항목만 지운다. 지운 것이 있으면 true.
 *
 * ⚠️ 예전에는 저장·삭제마다 전부 지웠다. 이월은 **전월까지**만 쓰므로 당월 저장은 응답을
 * 바꾸지 않는데도 매번 `/api/reports/monthly-usage`를 다시 부르게 했다 —
 * 현황 패널이 기본 열려 있는 사회복지사는 저장 20건에 ≈540 읽기가 그냥 나갔다.
 * `affectedMonths`가 비어 있으면(예전 서버 응답) 안전하게 전부 지운다.
 */
export function clearHistoricalScheduleCache(storage: Storage, affectedMonths?: string[]): boolean {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(HISTORICAL_SCHEDULE_CACHE_PREFIX)) continue;
    if (affectedMonths && affectedMonths.length > 0
      && !affectedMonths.some((month) => historicalCacheCoversMonth(key, month))) continue;
    keys.push(key);
  }
  keys.forEach((key) => storage.removeItem(key));
  return keys.length > 0;
}

/**
 * 로그아웃 정리 — 이 탭의 이월 요약(`historical-…`)을 모두 지운다. 다른 사람이 같은 탭에서 로그인해도 앞사람의 근무 요약이 남지 않게
 * (설계 D8-06 · 실행 목록 E59 ④). 등록은 `src/features/app-shell/AppProviders.tsx` 한 곳이다. 소비처를 깨우지 않는다(로그아웃 중이다).
 */
export function clearHistoricalScheduleCacheOnLogout(): void {
  if (typeof window === "undefined") return;
  try { clearHistoricalScheduleCache(window.sessionStorage); }
  catch { /* storage unavailable — 지울 것도 없다 */ }
}

export function invalidateHistoricalScheduleCache(affectedMonths?: string[]): void {
  if (typeof window === "undefined") return;
  let cleared = true;
  try { cleared = clearHistoricalScheduleCache(window.sessionStorage, affectedMonths); }
  catch { /* storage unavailable — 이벤트는 그대로 보내 소비처가 다시 받게 한다 */ }
  // 지운 것이 없으면 소비처를 깨우지 않는다(재요청이 목적인 이벤트다).
  if (cleared) window.dispatchEvent(new Event(SCHEDULE_HISTORY_INVALIDATED_EVENT));
}
