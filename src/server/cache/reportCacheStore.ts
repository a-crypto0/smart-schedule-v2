// src/server/cache/reportCacheStore.ts
// 보고서 캐시(`reportCache.ts`·`monthlyUsageCache.ts`)가 함께 쓰는 저장소 원시 함수 —
// 소스 버전 읽기·비교, 캐시 쓰기, 공휴일 조회.
import { FieldPath, type Firestore } from "@/server/firebase/firestore";
import { pad2 } from "@/domain/shared/dateHelpers";
import {
  HOLIDAY_INDEX_COLLECTION,
  holidayIndexYearId,
  isCompleteHolidayIndex,
} from "@/domain/shared/holidayIndex";
import type { ReportCacheDoc } from "@/server/cache/reportCacheDocs";

export const REPORT_CACHES = "reportCaches";
export const REPORT_SOURCES = "reportSources";

export type ReportSourceKind =
  | "schedules" | "houseCoachShifts" | "holidays" | "schedulesWorker" | "schedulesClient" | "clientNames" | "workerNames";

export function monthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

export function sourceDocId(kind: ReportSourceKind, key: string): string {
  return `${kind}-${key}`;
}

type SourceData = Record<string, unknown> | undefined;

/** 소스 문서를 통째로 읽는다 — 버전 외 필드(조직 월 게이트의 대상자 맵)가 필요한 쪽이 쓴다. */
export async function readSourceDocs(db: Firestore, ids: string[]): Promise<Map<string, SourceData>> {
  if (ids.length === 0) return new Map();
  const snaps = await db.getAll(...ids.map((id) => db.collection(REPORT_SOURCES).doc(id)));
  return new Map(snaps.map((snap) => [snap.id, snap.data() as SourceData]));
}

export function versionOf(data: SourceData): number {
  const value = data?.version;
  return typeof value === "number" ? value : 0;
}

export async function readVersions(db: Firestore, ids: string[]): Promise<Record<string, number>> {
  const docs = await readSourceDocs(db, ids);
  return Object.fromEntries([...docs].map(([id, data]) => [id, versionOf(data)]));
}

export function versionsMatch(current: Record<string, number>, cached: unknown): boolean {
  if (!cached || typeof cached !== "object") return false;
  const cachedMap = cached as Record<string, number>;
  const keys = Object.keys(current);
  if (keys.length !== Object.keys(cachedMap).length) return false;
  return keys.every((key) => current[key] === cachedMap[key]);
}

export async function writeCache(
  db: Firestore,
  cacheId: string,
  payload: ReportCacheDoc,
): Promise<void> {
  try {
    await db.collection(REPORT_CACHES).doc(cacheId).set(payload);
  } catch (error) {
    // 1 MiB 문서 한도 초과 등 → 캐시 없이 계산 결과만 반환(기존 동작과 동일, 오류 아님).
    console.error(`reportCache write skipped (${cacheId}):`, error);
  }
}

/**
 * 한 해 공휴일 — 연 색인(`holidayIndex/{YYYY}`) 1건으로 읽는다.
 *
 * 예전에는 연도마다 `holidays`를 범위로 읽어(연 15~20건) 13개월 현황 재계산이 공휴일에만 ≈35건을 썼다.
 * 색인은 원본과 같은 batch에서 갱신된다. 원본 전체로 만든 표시(`complete`)가 없으면 조각일 수 있으므로
 * 종전 범위 조회로 폴백한다 — 조각을 전체로 오해하면 공휴일 가산이 조용히 빠진다.
 */
export async function fetchHolidaySet(db: Firestore, year: number): Promise<Set<string>> {
  const index = (await db.collection(HOLIDAY_INDEX_COLLECTION).doc(holidayIndexYearId(year)).get()).data();
  if (isCompleteHolidayIndex(index)) {
    const dates = (index?.dates ?? {}) as Record<string, unknown>;
    return new Set(Object.keys(dates).filter((date) => typeof dates[date] === "string"));
  }
  const snap = await db
    .collection("holidays")
    .where(FieldPath.documentId(), ">=", `${year}-01-01`)
    .where(FieldPath.documentId(), "<=", `${year}-12-31`)
    .get();
  return new Set(snap.docs.map((doc) => doc.id));
}
