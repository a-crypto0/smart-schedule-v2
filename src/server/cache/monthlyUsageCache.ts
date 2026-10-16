// src/server/cache/monthlyUsageCache.ts
// 이월(carryover)·연간 한도 계산용 월별 사용량 캐시 — 월 단위 13건, 미스 때는 **바뀐 대상자만** 다시 읽는다.
import type { Firestore } from "@/server/firebase/firestore";
import {
  monthlyUsageFetchRange,
  monthlyUsageSourceMonthKeys,
  replaceClientsInMonthlyUsage,
  summarizeMonthlyUsage,
  type MonthlyUsageEntry,
} from "@/domain/schedule/monthlyUsage";
import { fetchSchedules, fetchSchedulesOfClients } from "@/server/cache/reportSourceQueries";
import {
  REPORT_CACHES,
  fetchHolidaySet,
  monthKey,
  readSourceDocs,
  sourceDocId,
  versionOf,
  versionsMatch,
  writeCache,
} from "@/server/cache/reportCacheStore";
import {
  changedClientsSince,
  scheduleMonthGateOf,
  type ScheduleMonthGateSnapshot,
} from "@/server/cache/scheduleMonthGate";
import { singleFlight } from "@/server/cache/singleFlight";

// v2: 연 단위 캐시 1건 → 월 단위 캐시 13건으로 분할(무효화 입도를 월로 낮춤).
// 게이트 상태(`gates`)는 필드 추가라 버전을 올리지 않는다 — 올리면 배포 직후 13개월이 한꺼번에 식는다.
// 상태가 없는 옛 캐시는 다음 미스에서 한 번 전체 재계산하며 상태를 얻는다.
const MONTHLY_USAGE_CACHE_SCHEMA_VERSION = 2;

/**
 * 바뀐 대상자가 이보다 많으면 전체를 다시 읽는다. 대상자 1명의 한 달은 ≈62건이라 40명이면
 * ≈2,500건 — 이 이상이면 전체(≈6,000건)와 차이가 작고, 대상자 조회 묶음만 늘어난다.
 */
const MAX_INCREMENTAL_CLIENTS = 40;

/** monthlyUsage가 다루는 창: 전년도 12월 + 당해 12개월. 전년도 12월은 연말 자정 귀속용이다. */
export function monthlyUsageWindow(year: number): Array<{ key: string; year: number; month: number }> {
  return [
    { key: monthKey(year - 1, 12), year: year - 1, month: 12 },
    ...Array.from({ length: 12 }, (_, index) => ({ key: monthKey(year, index + 1), year, month: index + 1 })),
  ];
}

/**
 * 한 달 캐시가 의존하는 소스 문서.
 *
 * 근무는 **읽는 범위와 같은 달들**을 본다 — 자기 달 + 전월(전월 말일에 시작한 자정 넘김
 * 근무가 이 달 몫을 만든다). 자기 달 하나만 보면 월말 야간 근무를 저장해도 다음 달 캐시가
 * 유효한 것으로 판정돼 그 근무의 다음 달 몫이 영원히 빠진다.
 * `selfPay`·`workerMonth`·`clientMonth`도 같은 이유로 앞뒤 달을 게이트에 넣는다.
 *
 * 공휴일은 가산 시간에 영향을 주고 창 전체가 같은 두 연도를 쓰므로 두 연도 모두 게이트에 넣는다
 * (공휴일 수정은 드물고, 그때는 13개월이 함께 재계산되는 게 맞다).
 */
function monthlyUsageSourceIds(
  year: number,
  target: { year: number; month: number },
  windowStart: string,
): { schedules: string[]; holidays: string[] } {
  return {
    schedules: monthlyUsageSourceMonthKeys(target.year, target.month, windowStart)
      .map((key) => sourceDocId("schedules", key)),
    holidays: [sourceDocId("holidays", String(year - 1)), sourceDocId("holidays", String(year))],
  };
}

/**
 * 이월(carryover)·연간 한도 계산용 월별 사용량 요약.
 *
 * 달력이 연초~전월 근무를 통째로 읽던 것을 대체한다(관리자 기준 한 번에 수만 건).
 *
 * 캐시는 **월 단위 13건**이다. 예전에는 연 1건이라 연중 아무 근무 1건만 저장해도 창 전체가
 * 무효화되어 다음 조회가 13개월을 다시 스캔했다 — 근무 입력 중에는 사실상 상시 콜드였다.
 * 월 단위로 쪼개면 저장한 그 달만 다시 계산한다.
 *
 * `throughMonth`를 주면 그 달 **이전**까지만 조립한다. 이월은 전월까지만 쓰므로
 * 편집 중인 당월 저장이 이월 응답에 아무 영향을 주지 않는다(항상 캐시 히트).
 */
export async function getOrComputeMonthlyUsage(
  db: Firestore,
  year: number,
  forceRefresh: boolean,
  throughMonth?: number,
): Promise<MonthlyUsageEntry[]> {
  if (forceRefresh) return computeMonthlyUsage(db, year, true, throughMonth);
  return singleFlight(
    `monthlyUsage-${year}-${throughMonth ?? "all"}`,
    () => computeMonthlyUsage(db, year, false, throughMonth),
  );
}

async function computeMonthlyUsage(
  db: Firestore,
  year: number,
  forceRefresh: boolean,
  throughMonth?: number,
): Promise<MonthlyUsageEntry[]> {
  const windowStart = `${year - 1}-12-01`;
  const limit = throughMonth === undefined ? null : monthKey(year, throughMonth);
  const months = monthlyUsageWindow(year).filter((entry) => limit === null || entry.key < limit);
  if (months.length === 0) return [];

  const sourceIds = [...new Set(months.flatMap((entry) => {
    const ids = monthlyUsageSourceIds(year, entry, windowStart);
    return [...ids.schedules, ...ids.holidays];
  }))];
  const sourceDocs = await readSourceDocs(db, sourceIds);

  const cacheIds = months.map((entry) => `monthlyUsage-${entry.key}`);
  const cachedSnaps = forceRefresh
    ? []
    : await db.getAll(...cacheIds.map((id) => db.collection(REPORT_CACHES).doc(id)));
  const cachedById = new Map(cachedSnaps.map((snap) => [snap.id, snap.data()]));

  // 재계산이 필요한 달이 하나라도 있을 때만 공휴일을 읽는다.
  // 달들은 병렬로 처리되므로 **프로미스**를 메모해야 한다 — 값을 메모하면 동시에 미스한
  // 달마다 공휴일 조회가 따로 나간다(13개월 재계산 시 2건이 26건이 된다).
  let holidaySetPromise: Promise<Set<string>> | null = null;
  const loadHolidaySet = (): Promise<Set<string>> => {
    holidaySetPromise ??= Promise.all([fetchHolidaySet(db, year - 1), fetchHolidaySet(db, year)])
      .then(([previous, current]) => new Set([...previous, ...current]));
    return holidaySetPromise;
  };

  const perMonth = await Promise.all(months.map(async (target) => {
    const cacheId = `monthlyUsage-${target.key}`;
    const ids = monthlyUsageSourceIds(year, target, windowStart);
    const monthVersions = Object.fromEntries(
      [...ids.schedules, ...ids.holidays].map((id) => [id, versionOf(sourceDocs.get(id))]),
    );
    const gates = Object.fromEntries(ids.schedules.map((id) => [id, scheduleMonthGateOf(sourceDocs.get(id))]));
    const cached = cachedById.get(cacheId);
    const cachedEntries = Array.isArray(cached?.entries) && cached.schemaVersion === MONTHLY_USAGE_CACHE_SCHEMA_VERSION
      ? cached.entries as MonthlyUsageEntry[]
      : null;
    if (cachedEntries && versionsMatch(monthVersions, cached?.sourceVersions)) return cachedEntries;

    const changed = cachedEntries ? changedClientsOf(cached, monthVersions, ids.holidays, gates) : null;
    const { from, to } = monthlyUsageFetchRange(target.year, target.month, windowStart);
    const incremental = changed !== null && changed.size <= MAX_INCREMENTAL_CLIENTS;
    const schedules = incremental
      ? (changed.size > 0 ? await fetchSchedulesOfClients(db, [...changed], from, to) : [])
      : await fetchSchedules(db, from, to);
    // 전월 말일에 시작한 근무는 그 달 몫도 만들어내므로 이 달 항목만 남긴다.
    // 읽은 근무가 없으면(창의 미래 달 등) 공휴일도 읽지 않는다.
    const holidaySet = schedules.length > 0 ? await loadHolidaySet() : new Set<string>();
    const fresh = summarizeMonthlyUsage(schedules, holidaySet).filter((entry) => entry.month === target.key);
    const entries = incremental && cachedEntries
      ? replaceClientsInMonthlyUsage(cachedEntries, fresh, changed)
      : fresh;
    await writeCache(db, cacheId, {
      scope: "monthlyUsage",
      year: target.year,
      month: target.month,
      entries,
      schemaVersion: MONTHLY_USAGE_CACHE_SCHEMA_VERSION,
      sourceVersions: monthVersions,
      gates,
      // 운영 확인용 — 이 캐시가 어떻게 만들어졌는지(전체 재계산이 잦으면 증가 지점 누락을 의심한다).
      recompute: incremental ? { mode: "clients", clients: changed.size } : { mode: "full" },
      computedAt: new Date().toISOString(),
    });
    return entries;
  }));

  return perMonth.flat();
}

/**
 * 캐시 이후 바뀐 대상자. `null`이면 전체를 다시 계산한다 — 공휴일이 바뀌었거나(가산이 모든 대상자에
 * 걸린다), 캐시가 다른 소스 집합으로 만들어졌거나, 대상자를 모르는 변경이 있었을 때다.
 */
function changedClientsOf(
  cached: Record<string, unknown> | undefined,
  monthVersions: Record<string, number>,
  holidayIds: string[],
  gates: Record<string, ScheduleMonthGateSnapshot>,
): Set<string> | null {
  const cachedVersions = cached?.sourceVersions as Record<string, unknown> | undefined;
  if (!cachedVersions || Object.keys(cachedVersions).length !== Object.keys(monthVersions).length) return null;
  if (!holidayIds.every((id) => cachedVersions[id] === monthVersions[id])) return null;
  return changedClientsSince(cached?.gates, gates);
}
