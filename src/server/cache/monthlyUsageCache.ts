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
import { changedClientsSince, scheduleMonthGateOf } from "@/server/cache/scheduleMonthGate";
import type { ScheduleMonthGateSnapshot } from "@/server/cache/reportCacheDocs";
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

/**
 * 한 요청이 **전체 재계산**(그 달 조직 근무 전부 ≈6,200건 읽기)을 하는 달 수의 상한(A3-004).
 *
 * 예전에는 미스 난 달을 `Promise.all`로 한꺼번에 다시 읽었다. 공휴일을 고치면 창의 모든 달이 함께
 * 식으므로 연말 한 요청이 ≈12개월 × 6,200 ≈ 6~8만 읽기 — 일일 한도(50,000)를 혼자 넘겼고, 시간 제한에
 * 걸리면 읽기는 소비된 채 일부 달만 남았다. 이제 달을 **하나씩 순서대로** 계산하고, 한 요청의 재계산은
 * 아래 예산(`RECOMPUTE_BUDGET_PER_REQUEST` — 전체 재계산 이 수만큼의 몫)까지만 한다. 나머지 달은 `pendingMonths`로
 * 알리고 화면이 다시 요청해 이어 계산한다 — 계산한 달은 캐시에 남으므로 이어 받는 총 읽기는 한 번에 하던 것과
 * 같고, 다른 사람의 요청이 먼저 계산한 달은 다시 읽지 않는다.
 */
export const MAX_FULL_RECOMPUTES_PER_REQUEST = 2;

/**
 * 한 요청의 재계산 예산 — "대상자-달" 단위다. 전체 재계산 한 달은 `MAX_INCREMENTAL_CLIENTS`(40)로, 바뀐 대상자만
 * 읽는 달은 바뀐 대상자 수로 센다. 40명을 넘으면 전체로 바꾸는 경계와 같은 값이라 비용이 그 경계에서 끊기지 않고,
 * 40명 증분(≈2,500건)을 전체(≈6,200건)와 같게 치므로 보수적이다.
 *
 * ⚠️ 처음에는 전체 재계산 달만 셌다. 그러면 마이그레이션·여러 달에 걸친 일괄 작업이 달마다 대상자 40명 이하를
 * 건드렸을 때 증분 달 11개(11 × 40 × 62 ≈ 27,000건)가 전체 2달(≈12,400건)과 함께 한 요청에 들어가 ≈4만 건이었고,
 * 대상자가 40명 이하인 센터에서는 모든 변경이 증분이라 상한이 아무것도 막지 못했다.
 * 이제 한 요청은 전체 2달, 또는 대상자-달 80개(≈5,000건), 또는 그 사이 조합이다 — 목표 규모(한 달 ≈6,200건)에서
 * 요청당 ≈12,400건 이하. 어느 달이든 비용이 예산의 절반 이하라 요청마다 적어도 두 달은 계산되고(창 13개월이면
 * 최대 7번), 화면의 "남은 달이 줄지 않으면 실패"에 걸리지 않는다.
 */
export const RECOMPUTE_BUDGET_PER_REQUEST = MAX_FULL_RECOMPUTES_PER_REQUEST * MAX_INCREMENTAL_CLIENTS;

interface MonthlyUsageResult {
  entries: MonthlyUsageEntry[];
  /**
   * 요청 예산 때문에 이번 요청에서 계산하지 못한 달("YYYY-MM", 창 순서). 비어 있지 않으면 `entries`는 그 달이 빠진
   * **부분 결과**다 — 빠진 달을 사용 0으로 읽으면 이월이 부풀므로, 받는 쪽은 이것으로 이월을 계산하면 안 된다.
   */
  pendingMonths: string[];
}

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
 * (공휴일 수정은 드물고, 그때는 창 전체를 다시 계산하는 게 맞다 — 요청 예산만큼씩 차례로, A3-004).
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
 *
 * ⚠️ 재계산은 요청당 `RECOMPUTE_BUDGET_PER_REQUEST`까지다(전체 재계산이면 2달) — `pendingMonths`가 비어 있지
 * 않으면 결과가 부분이다(위 상수 설명).
 */
export async function getOrComputeMonthlyUsage(
  db: Firestore,
  year: number,
  forceRefresh: boolean,
  throughMonth?: number,
): Promise<MonthlyUsageResult> {
  if (forceRefresh) return computeMonthlyUsage(db, year, true, throughMonth);
  return singleFlight(
    `monthlyUsage-${year}-${throughMonth ?? "all"}`,
    () => computeMonthlyUsage(db, year, false, throughMonth),
  );
}

/** 한 달을 어떻게 얻을지 — 캐시 그대로(`hit`), 바뀐 대상자만(`clients`), 그 달 전체(`full`). */
interface MonthPlan {
  target: { key: string; year: number; month: number };
  cacheId: string;
  monthVersions: Record<string, number>;
  gates: Record<string, ScheduleMonthGateSnapshot>;
  cached: Record<string, unknown> | undefined;
  cachedEntries: MonthlyUsageEntry[] | null;
  /** 캐시가 지금 소스와 맞는다(강제 재계산이어도 판정한다 — 예산에 걸린 달을 내줄 수 있는지). */
  valid: boolean;
  changed: Set<string> | null;
  mode: "hit" | "clients" | "full";
}

/**
 * 이 달을 다시 계산하는 비용(대상자-달, `RECOMPUTE_BUDGET_PER_REQUEST` 단위). 바뀐 대상자가 없는 증분은 근무를
 * 읽지 않으므로 0이다.
 */
function recomputeCost(plan: MonthPlan): number {
  if (plan.mode === "hit") return 0;
  if (plan.mode === "clients") return plan.changed?.size ?? 0;
  return MAX_INCREMENTAL_CLIENTS;
}

/** 캐시가 계산된 시각 — 없으면 빈 문자열이라 가장 먼저 다시 계산된다. */
function computedAtOf(cached: Record<string, unknown> | undefined): string {
  return typeof cached?.computedAt === "string" ? cached.computedAt : "";
}

async function computeMonthlyUsage(
  db: Firestore,
  year: number,
  forceRefresh: boolean,
  throughMonth?: number,
): Promise<MonthlyUsageResult> {
  const windowStart = `${year - 1}-12-01`;
  const limit = throughMonth === undefined ? null : monthKey(year, throughMonth);
  const months = monthlyUsageWindow(year).filter((entry) => limit === null || entry.key < limit);
  if (months.length === 0) return { entries: [], pendingMonths: [] };

  const sourceIds = [...new Set(months.flatMap((entry) => {
    const ids = monthlyUsageSourceIds(year, entry, windowStart);
    return [...ids.schedules, ...ids.holidays];
  }))];
  const sourceDocs = await readSourceDocs(db, sourceIds);

  // 강제 재계산도 캐시를 읽는다(≤13건) — 어느 달부터 다시 계산할지(가장 오래전에 계산한 달부터) 고르고,
  // 상한에 걸린 달 중 아직 유효한 것은 그대로 내주기 위해서다.
  const cacheIds = months.map((entry) => `monthlyUsage-${entry.key}`);
  const cachedSnaps = await db.getAll(...cacheIds.map((id) => db.collection(REPORT_CACHES).doc(id)));
  const cachedById = new Map(cachedSnaps.map((snap) => [snap.id, snap.data()]));

  // 재계산이 필요한 달이 하나라도 있을 때만 공휴일을 읽는다(두 연도 한 번씩 — 프로미스를 메모한다).
  let holidaySetPromise: Promise<Set<string>> | null = null;
  const loadHolidaySet = (): Promise<Set<string>> => {
    holidaySetPromise ??= Promise.all([fetchHolidaySet(db, year - 1), fetchHolidaySet(db, year)])
      .then(([previous, current]) => new Set([...previous, ...current]));
    return holidaySetPromise;
  };

  // ① 달마다 할 일을 정한다(읽기 없음).
  const plans: MonthPlan[] = months.map((target) => {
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
    const valid = cachedEntries !== null && versionsMatch(monthVersions, cached?.sourceVersions);
    const changed = !forceRefresh && cachedEntries && !valid
      ? changedClientsOf(cached, monthVersions, ids.holidays, gates)
      : null;
    const mode = !forceRefresh && valid
      ? "hit"
      : changed !== null && changed.size <= MAX_INCREMENTAL_CLIENTS ? "clients" : "full";
    return { target, cacheId, monthVersions, gates, cached, cachedEntries, valid, changed, mode };
  });

  // ② 재계산은 요청 예산까지만 — 평소에는 창 순서(앞 달부터), 강제 재계산은 가장 오래전에 계산한 달부터 예산을 준다.
  // 강제 재계산을 거듭 부르면 창 전체가 차례로 다시 계산된다(앞 달만 되풀이하지 않는다). sort는 안정 정렬이라
  // 같은 시각이면 창 순서를 지킨다. 예산을 넘는 달은 건너뛰되 뒤의 더 싼 달(대상자 몇 명의 증분)은 받는다.
  const candidates = plans.filter((plan) => plan.mode !== "hit");
  if (forceRefresh) candidates.sort((a, b) => computedAtOf(a.cached).localeCompare(computedAtOf(b.cached)));
  const allowed = new Set<string>();
  let budget = RECOMPUTE_BUDGET_PER_REQUEST;
  for (const plan of candidates) {
    const cost = recomputeCost(plan);
    if (cost > budget) continue;
    allowed.add(plan.cacheId);
    budget -= cost;
  }

  // ③ 한 달씩 순서대로 계산한다 — 여러 달의 전체 조회를 동시에 띄우지 않는다.
  const entries: MonthlyUsageEntry[] = [];
  const pendingMonths: string[] = [];
  for (const plan of plans) {
    if (plan.mode === "hit") {
      entries.push(...plan.cachedEntries!);
    } else if (!allowed.has(plan.cacheId)) {
      // 예산에 걸린 달. 강제 재계산 중이라도 캐시가 아직 유효하면 내준다(다음 강제 재계산이 이 달을 고친다).
      if (plan.valid) entries.push(...plan.cachedEntries!);
      else pendingMonths.push(plan.target.key);
    } else {
      entries.push(...await recomputeMonth(db, plan, windowStart, loadHolidaySet));
    }
  }
  return { entries, pendingMonths };
}

async function recomputeMonth(
  db: Firestore,
  plan: MonthPlan,
  windowStart: string,
  loadHolidaySet: () => Promise<Set<string>>,
): Promise<MonthlyUsageEntry[]> {
  const { target, cacheId, monthVersions, gates, cachedEntries, changed } = plan;
  const { from, to } = monthlyUsageFetchRange(target.year, target.month, windowStart);
  const incremental = plan.mode === "clients" && changed !== null;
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
