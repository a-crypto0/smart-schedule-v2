// src/lib/reportCache.ts
// 급여/자부담 집계 서버 캐시.
// 패널이 월 전체 schedules(최대 수천 건)를 매번 직접 구독하던 것을, 서버가 한 번
// 계산해 `reportCaches` 문서에 담아두고 패널은 요약 1건만 받도록 바꾼다.
// 무효화는 `reportSources/{kind}-{key}` 버전 카운터로 한다(쓰기 경로에서 best-effort 증가).
// 버전이 그대로면(=해당 월/연 소스가 안 바뀜) 재계산 없이 캐시를 돌려준다 → 연말 다개월
// 조회·다수 admin 동시 조회의 읽기를 대폭 줄인다. 시급 적용/CSV는 그대로 클라이언트에서 한다.
import { FieldPath, FieldValue, type Firestore } from "firebase-admin/firestore";
import { getMonthRange } from "@/utils/dateHelpers";
import { summarizePayroll, type PayrollSummary } from "@/utils/payroll";
import { summarizeSelfPay, type SelfPaySummary } from "@/utils/selfPay";
import { summarizeMonthlyUsage, type MonthlyUsageMap } from "@/utils/monthlyUsage";
import type { HouseCoachShift, Schedule } from "@/types";

const REPORT_CACHES = "reportCaches";
const REPORT_SOURCES = "reportSources";

export type ReportSourceKind = "schedules" | "houseCoachShifts" | "holidays";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function monthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

function sourceDocId(kind: ReportSourceKind, key: string): string {
  return `${kind}-${key}`;
}

/** "YYYY-MM-DD" 목록 → 중복 제거한 "YYYY-MM" 키 목록 */
export function monthKeysFromDates(dates: Iterable<string>): string[] {
  return [...new Set([...dates].map((date) => date.slice(0, 7)))];
}

/** "YYYY-MM-DD" 목록 → 중복 제거한 "YYYY" 키 목록 */
export function yearKeysFromDates(dates: Iterable<string>): string[] {
  return [...new Set([...dates].map((date) => date.slice(0, 4)))];
}

/**
 * 소스 버전 카운터를 증가시킨다. 쓰기 경로에서 본 작업이 성공한 "이후" best-effort로
 * 호출하며, 실패해도 호출부가 삼켜야 한다(원래 변경은 이미 커밋됨).
 */
export async function bumpReportSources(
  db: Firestore,
  kind: ReportSourceKind,
  keys: Iterable<string>,
): Promise<void> {
  const unique = [...new Set(keys)].filter((key) => key.length > 0);
  if (unique.length === 0) return;
  const batch = db.batch();
  const now = new Date().toISOString();
  for (const key of unique) {
    batch.set(
      db.collection(REPORT_SOURCES).doc(sourceDocId(kind, key)),
      { version: FieldValue.increment(1), updatedAt: now },
      { merge: true },
    );
  }
  await batch.commit();
}

async function readVersions(db: Firestore, ids: string[]): Promise<Record<string, number>> {
  if (ids.length === 0) return {};
  const snaps = await db.getAll(...ids.map((id) => db.collection(REPORT_SOURCES).doc(id)));
  const versions: Record<string, number> = {};
  for (const snap of snaps) {
    const value = snap.data()?.version;
    versions[snap.id] = typeof value === "number" ? value : 0;
  }
  return versions;
}

function versionsMatch(current: Record<string, number>, cached: unknown): boolean {
  if (!cached || typeof cached !== "object") return false;
  const cachedMap = cached as Record<string, number>;
  const keys = Object.keys(current);
  if (keys.length !== Object.keys(cachedMap).length) return false;
  return keys.every((key) => current[key] === cachedMap[key]);
}

async function fetchSchedules(db: Firestore, from: string, to: string): Promise<Schedule[]> {
  const snap = await db.collection("schedules").where("date", ">=", from).where("date", "<=", to).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Schedule));
}

async function fetchCoachShifts(db: Firestore, from: string, to: string): Promise<HouseCoachShift[]> {
  const snap = await db.collection("houseCoachShifts").where("date", ">=", from).where("date", "<=", to).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as HouseCoachShift));
}

async function fetchHolidaySet(db: Firestore, year: number): Promise<Set<string>> {
  const snap = await db
    .collection("holidays")
    .where(FieldPath.documentId(), ">=", `${year}-01-01`)
    .where(FieldPath.documentId(), "<=", `${year}-12-31`)
    .get();
  return new Set(snap.docs.map((doc) => doc.id));
}

async function writeCache(
  db: Firestore,
  cacheId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    await db.collection(REPORT_CACHES).doc(cacheId).set(payload);
  } catch (error) {
    // 1 MiB 문서 한도 초과 등 → 캐시 없이 계산 결과만 반환(기존 동작과 동일, 오류 아님).
    console.error(`reportCache write skipped (${cacheId}):`, error);
  }
}

export async function getOrComputePayrollSummary(
  db: Firestore,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<PayrollSummary> {
  const mk = monthKey(year, month);
  const sourceIds = [
    sourceDocId("schedules", mk),
    sourceDocId("houseCoachShifts", mk),
    sourceDocId("holidays", String(year)),
  ];
  const versions = await readVersions(db, sourceIds);
  const cacheId = `payroll-${mk}`;

  if (!forceRefresh) {
    const cached = (await db.collection(REPORT_CACHES).doc(cacheId).get()).data();
    if (cached?.summary && versionsMatch(versions, cached.sourceVersions)) {
      return cached.summary as PayrollSummary;
    }
  }

  const { from, to } = getMonthRange(year, month);
  const [schedules, houseCoachShifts, holidaySet] = await Promise.all([
    fetchSchedules(db, from, to),
    fetchCoachShifts(db, from, to),
    fetchHolidaySet(db, year),
  ]);
  const summary = summarizePayroll({ schedules, houseCoachShifts, holidaySet });
  await writeCache(db, cacheId, {
    scope: "payroll",
    year,
    month,
    summary,
    sourceVersions: versions,
    computedAt: new Date().toISOString(),
  });
  return summary;
}

/**
 * 한 달치 이월 사용량 집계(대상자×서비스 시간 합계)를 버전 캐시로 반환한다.
 * 해당 월의 schedules 소스 버전이 그대로면 재계산 없이 캐시를 돌려준다 → 과거월은
 * 거의 항상 캐시 적중(불변), 현재월만 변경 시 그 한 달만 재계산한다.
 */
async function getOrComputeMonthUsage(
  db: Firestore,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<MonthlyUsageMap> {
  const mk = monthKey(year, month);
  const sourceIds = [sourceDocId("schedules", mk)];
  const versions = await readVersions(db, sourceIds);
  const cacheId = `monthlyUsage-${mk}`;

  if (!forceRefresh) {
    const cached = (await db.collection(REPORT_CACHES).doc(cacheId).get()).data();
    if (cached?.usage && versionsMatch(versions, cached.sourceVersions)) {
      return cached.usage as MonthlyUsageMap;
    }
  }

  const { from, to } = getMonthRange(year, month);
  const schedules = await fetchSchedules(db, from, to);
  const usage = summarizeMonthlyUsage(schedules);
  await writeCache(db, cacheId, {
    scope: "monthlyUsage",
    year,
    month,
    usage,
    sourceVersions: versions,
    computedAt: new Date().toISOString(),
  });
  return usage;
}

/**
 * 한 해 전체의 이월 사용량 맵(대상자×월×서비스 시간 합계)을 월별 캐시로 조립해 반환한다.
 * 월 단위로 캐시·무효화하므로 현재월의 잦은 편집이 과거월 캐시를 깨지 않는다.
 */
export async function getOrComputeMonthlyUsage(
  db: Firestore,
  year: number,
  forceRefresh: boolean,
): Promise<MonthlyUsageMap> {
  const monthMaps = await Promise.all(
    Array.from({ length: 12 }, (_, i) => getOrComputeMonthUsage(db, year, i + 1, forceRefresh)),
  );
  const merged: MonthlyUsageMap = {};
  for (const monthUsage of monthMaps) {
    for (const [clientId, months] of Object.entries(monthUsage)) {
      const target = (merged[clientId] ??= {});
      Object.assign(target, months);
    }
  }
  return merged;
}

export async function getOrComputeSelfPaySummary(
  db: Firestore,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<SelfPaySummary> {
  const mk = monthKey(year, month);
  const sourceIds = [sourceDocId("schedules", mk), sourceDocId("holidays", String(year))];
  const versions = await readVersions(db, sourceIds);
  const cacheId = `selfPay-${mk}`;

  if (!forceRefresh) {
    const cached = (await db.collection(REPORT_CACHES).doc(cacheId).get()).data();
    if (cached?.summary && versionsMatch(versions, cached.sourceVersions)) {
      return cached.summary as SelfPaySummary;
    }
  }

  const { from, to } = getMonthRange(year, month);
  const [schedules, holidaySet] = await Promise.all([
    fetchSchedules(db, from, to),
    fetchHolidaySet(db, year),
  ]);
  const summary = summarizeSelfPay({ schedules, holidaySet });
  await writeCache(db, cacheId, {
    scope: "selfPay",
    year,
    month,
    summary,
    sourceVersions: versions,
    computedAt: new Date().toISOString(),
  });
  return summary;
}
