// src/server/cache/reportCache.ts
// 급여/자부담 집계 서버 캐시.
// 패널이 월 전체 schedules(최대 수천 건)를 매번 직접 구독하던 것을, 서버가 한 번
// 계산해 `reportCaches` 문서에 담아두고 패널은 요약 1건만 받도록 바꾼다.
// 무효화는 `reportSources/{kind}-{key}` 버전 카운터로 하며 원본 쓰기와 원자적으로 증가한다.
// 버전이 그대로면(=해당 월/연 소스가 안 바뀜) 재계산 없이 캐시를 돌려준다 → 연말 다개월
// 조회·다수 admin 동시 조회의 읽기를 대폭 줄인다. 시급 적용/CSV는 그대로 클라이언트에서 한다.
import {
  FieldPath,
  FieldValue,
  type Firestore,
  type Transaction,
  type WriteBatch,
} from "@/server/firebase/firestore";
import { getMonthRange, pad2, shiftDate } from "@/domain/shared/dateHelpers";
import {
  monthlyUsageFetchRange,
  monthlyUsageSourceMonthKeys,
  summarizeMonthlyUsage,
  type MonthlyUsageEntry,
} from "@/domain/schedule/monthlyUsage";
import { summarizePayroll, type PayrollSummary } from "@/domain/payroll/payroll";
import { summarizeSelfPay, type SelfPaySummary } from "@/domain/payroll/selfPay";
import { withCurrentClientNames } from "@/domain/client/clientName";
import { PAYROLL_SERVICES } from "@/domain/service/serviceRegistry";
import {
  fetchSchedules,
  fetchSchedulesOfServices,
  fetchSelfPaySchedules,
  SELF_PAY_SERVICE,
} from "@/server/cache/reportSourceQueries";
import { singleFlight } from "@/server/cache/singleFlight";
import type { HouseCoachShift, Schedule } from "@/types";

const REPORT_CACHES = "reportCaches";
const REPORT_SOURCES = "reportSources";

// summary 구조가 바뀌면 올린다 — 소스 버전이 그대로여도 구 스키마 캐시를 무효화한다.
// v2: 주거코치 격일제 개편(연장가산·dayType 마커·coachWork·monthHolidayDates 추가).
const PAYROLL_CACHE_SCHEMA_VERSION = 2;
// v2: 월경계 자정 분할 가산 캡 계산에 전월 말일·익월 첫날 형제 근무를 포함한다.
const SELF_PAY_CACHE_SCHEMA_VERSION = 3;
// 이월 계산용 (대상자 × 서비스 × 월) 사용량 요약.
// v2: 연 단위 캐시 1건 → 월 단위 캐시 13건으로 분할(무효화 입도를 월로 낮춤).
const MONTHLY_USAGE_CACHE_SCHEMA_VERSION = 2;
// 지원인력 본인 월 근무 캐시.
const WORKER_MONTH_CACHE_SCHEMA_VERSION = 1;
// 대상자 1명의 월 근무 캐시(사회복지사·관리자 달력).
const CLIENT_MONTH_CACHE_SCHEMA_VERSION = 1;

export type ReportSourceKind =
  | "schedules" | "houseCoachShifts" | "holidays" | "schedulesWorker" | "schedulesClient" | "clientNames";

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

/** 수정 전·후 날짜를 함께 포함한 캐시 월 키. 월 이동 시 양쪽 보고서를 모두 무효화한다. */
export function monthKeysFromCurrentAndPrevious(
  currentDates: Iterable<string>,
  previousDates: Iterable<string>,
): string[] {
  return monthKeysFromDates([...currentDates, ...previousDates]);
}

/** "YYYY-MM-DD" 목록 → 중복 제거한 "YYYY" 키 목록 */
export function yearKeysFromDates(dates: Iterable<string>): string[] {
  return [...new Set([...dates].map((date) => date.slice(0, 4)))];
}

/**
 * (근무자, 월) 쌍 → `schedulesWorker` 소스 키.
 *
 * 근무자별 캐시를 **자기 근무 변경에만** 무효화하기 위한 축이다. 조직 단위 `schedules`
 * 버전으로 게이팅하면 누가 어디서 근무 1건만 저장해도 지원인력 150명의 캐시가 전부
 * 식는다 — 근무 입력이 몰리는 시간대에는 사실상 상시 콜드가 된다(3차에서 연 캐시를
 * 월 단위로 쪼갠 것과 같은 이유다).
 */
export function workerMonthSourceKeys(
  entries: Iterable<{ workerId?: string | null; date?: string | null }>,
): string[] {
  const keys = new Set<string>();
  for (const entry of entries) {
    if (!entry.workerId || !entry.date) continue;
    keys.add(`${entry.workerId}-${entry.date.slice(0, 7)}`);
  }
  return [...keys];
}

/**
 * (대상자, 월) 쌍 → `schedulesClient` 소스 키. 근무자 축과 같은 원리다 —
 * 대상자별 캐시를 **그 대상자 근무가 바뀔 때만** 무효화한다.
 */
export function clientMonthSourceKeys(
  entries: Iterable<{ clientId?: string | null; date?: string | null }>,
): string[] {
  const keys = new Set<string>();
  for (const entry of entries) {
    if (!entry.clientId || !entry.date) continue;
    keys.add(`${entry.clientId}-${entry.date.slice(0, 7)}`);
  }
  return [...keys];
}

/** 원본 쓰기와 같은 transaction/batch에 소스 버전 증가를 포함한다. */
export function queueReportSourceBumps(
  writer: Transaction | WriteBatch,
  db: Firestore,
  kind: ReportSourceKind,
  keys: Iterable<string>,
  now: string,
): void {
  const unique = [...new Set(keys)].filter((key) => key.length > 0);
  if (unique.length === 0) return;
  for (const key of unique) {
    (writer as WriteBatch).set(
      db.collection(REPORT_SOURCES).doc(sourceDocId(kind, key)),
      { version: FieldValue.increment(1), updatedAt: now },
      { merge: true },
    );
  }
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
  if (forceRefresh) return computePayrollSummary(db, year, month, true);
  return singleFlight(`payroll-${monthKey(year, month)}`, () => computePayrollSummary(db, year, month, false));
}

async function computePayrollSummary(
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
    if (
      cached?.summary &&
      cached.schemaVersion === PAYROLL_CACHE_SCHEMA_VERSION &&
      versionsMatch(versions, cached.sourceVersions)
    ) {
      return cached.summary as PayrollSummary;
    }
  }

  const { from, to } = getMonthRange(year, month);
  const [schedules, houseCoachShifts, holidaySet] = await Promise.all([
    // 급여 대상(돌봄코치·일용근로)만 — 나머지 서비스는 summarizePayroll이 어차피 버린다.
    fetchSchedulesOfServices(db, PAYROLL_SERVICES, from, to),
    fetchCoachShifts(db, from, to),
    fetchHolidaySet(db, year),
  ]);
  const summary = summarizePayroll({ schedules, houseCoachShifts, holidaySet, monthRange: { from, to } });
  await writeCache(db, cacheId, {
    scope: "payroll",
    year,
    month,
    summary,
    schemaVersion: PAYROLL_CACHE_SCHEMA_VERSION,
    sourceVersions: versions,
    computedAt: new Date().toISOString(),
  });
  return summary;
}

export async function getOrComputeSelfPaySummary(
  db: Firestore,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<SelfPaySummary> {
  if (forceRefresh) return computeSelfPaySummary(db, year, month, true);
  return singleFlight(`selfPay-${monthKey(year, month)}`, () => computeSelfPaySummary(db, year, month, false));
}

async function computeSelfPaySummary(
  db: Firestore,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<SelfPaySummary> {
  const mk = monthKey(year, month);
  const { from, to } = getMonthRange(year, month);
  const contextFrom = shiftDate(from, -1);
  const contextTo = shiftDate(to, 1);
  const scheduleSourceKeys = monthKeysFromDates([contextFrom, from, contextTo]);
  const holidaySourceKeys = yearKeysFromDates([contextFrom, from, contextTo]);
  const sourceIds = [
    ...scheduleSourceKeys.map((key) => sourceDocId("schedules", key)),
    ...holidaySourceKeys.map((key) => sourceDocId("holidays", key)),
    sourceDocId("clientNames", "all"),
  ];
  const versions = await readVersions(db, sourceIds);
  const cacheId = `selfPay-${mk}`;

  if (!forceRefresh) {
    const cached = (await db.collection(REPORT_CACHES).doc(cacheId).get()).data();
    if (
      cached?.summary &&
      cached.schemaVersion === SELF_PAY_CACHE_SCHEMA_VERSION &&
      versionsMatch(versions, cached.sourceVersions)
    ) {
      return cached.summary as SelfPaySummary;
    }
  }

  const [schedules, holidaySets] = await Promise.all([
    fetchSelfPaySchedules(db, contextFrom, contextTo),
    Promise.all(holidaySourceKeys.map((key) => fetchHolidaySet(db, Number(key)))),
  ]);
  const holidaySet = new Set(holidaySets.flatMap((set) => [...set]));
  // 개명 전 근무의 저장 이름이 남아 있어도 명세서에는 현재 대상자 이름을 표시한다.
  // 명세서에 나오는 대상자(자부담 근무의 대상자)만 읽는다 — 예전엔 clients 전체(비활성 포함)를 읽었다.
  const clientIds = [...new Set(schedules
    .filter((schedule) => schedule.service === SELF_PAY_SERVICE)
    .map((schedule) => schedule.clientId)
    .filter(Boolean))];
  const clientSnaps = clientIds.length > 0
    ? await db.getAll(...clientIds.map((id) => db.collection("clients").doc(id)))
    : [];
  const names = new Map<string, string>();
  clientSnaps.forEach((doc) => {
    const name = doc.data()?.name;
    if (typeof name === "string") names.set(doc.id, name);
  });
  const summary = summarizeSelfPay({
    schedules: withCurrentClientNames(schedules, names), holidaySet, outputRange: { from, to },
  });
  await writeCache(db, cacheId, {
    scope: "selfPay",
    year,
    month,
    summary,
    schemaVersion: SELF_PAY_CACHE_SCHEMA_VERSION,
    sourceVersions: versions,
    computedAt: new Date().toISOString(),
  });
  return summary;
}

/**
 * 지원인력 본인의 월 근무 — **서버 집계 캐시**로 돌려준다.
 *
 * 목표 규모(175명)에서 지원인력은 150명, 전체의 86%다. 달력 진입마다 본인 월 근무를
 * 낱개로 읽으면(1인 ≈40건) 이 계층 하나가 하루 만 건대를 먹는다. 캐시가 맞으면
 * 버전 3건 + 캐시 1건 = **4건**으로 끝난다.
 *
 * 게이트는 (본인, 전월·당월·익월) 세 개다. 달력이 자정 넘김 근무 때문에 월 앞뒤 1일을
 * 함께 보여주므로 이웃 달 변경도 이 응답을 낡게 만든다. 반대로 **다른 사람의 근무는
 * 아무리 저장돼도 이 캐시를 깨지 않는다** — 관리자가 종일 근무를 입력하는 중에도 히트한다.
 *
 * 반환 범위는 `subscribeSchedulesByMonthForUser`(worker 분기)와 같다.
 * 대상자 스코프는 **일부러 걸지 않는다** — 담당 배정은 캐시 소스가 아니라서 여기 섞으면
 * 배정만 바뀌었을 때 캐시가 조용히 낡는다. 호출부(라우트)가 응답 시점에 필터한다.
 */
export async function getOrComputeWorkerMonthSchedules(
  db: Firestore,
  workerId: string,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<Schedule[]> {
  const { from, to } = getMonthRange(year, month);
  const contextFrom = shiftDate(from, -1);
  const contextTo = shiftDate(to, 1);
  const sourceIds = monthKeysFromDates([contextFrom, from, contextTo])
    .map((key) => sourceDocId("schedulesWorker", `${workerId}-${key}`));
  const versions = await readVersions(db, sourceIds);
  const cacheId = `workerMonth-${workerId}-${monthKey(year, month)}`;

  if (!forceRefresh) {
    const cached = (await db.collection(REPORT_CACHES).doc(cacheId).get()).data();
    if (
      Array.isArray(cached?.schedules) &&
      cached.schemaVersion === WORKER_MONTH_CACHE_SCHEMA_VERSION &&
      versionsMatch(versions, cached.sourceVersions)
    ) {
      return cached.schedules as Schedule[];
    }
  }

  const snap = await db.collection("schedules")
    .where("workerId", "==", workerId)
    .where("date", ">=", contextFrom)
    .where("date", "<=", contextTo)
    .get();
  const schedules = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Schedule));
  await writeCache(db, cacheId, {
    scope: "workerMonth",
    workerId,
    year,
    month,
    schedules,
    schemaVersion: WORKER_MONTH_CACHE_SCHEMA_VERSION,
    sourceVersions: versions,
    computedAt: new Date().toISOString(),
  });
  return schedules;
}

/**
 * 대상자 1명의 월 근무 — **서버 집계 캐시**로 돌려준다.
 *
 * 사회복지사·관리자가 대상자 여러 명의 한 달을 펼치는 조회가 남은 최대 비용이었다.
 * 담당 15명이면 낱개로 ≈900건인데, 캐시가 맞으면 대상자당 **버전 3 + 캐시 1 = 4건**이다.
 *
 * 게이트를 **대상자별**로 두는 것이 핵심이다. 조직 단위 `schedules` 버전이면 누가 어디서
 * 1건만 저장해도 열어 둔 대상자 캐시가 전부 식는다(3·4단계와 같은 이유).
 * 전월·당월·익월 세 축인 것은 달력이 자정 넘김 때문에 월 앞뒤 1일을 함께 보여주기 때문이다.
 *
 * 반환 범위는 `subscribeSchedulesForClients`와 같다. 권한 필터는 걸지 않는다 —
 * 담당 배정은 캐시 소스가 아니므로 호출부(라우트)가 응답 시점에 인가한다.
 */
export async function getOrComputeClientMonthSchedules(
  db: Firestore,
  clientId: string,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<Schedule[]> {
  const { from, to } = getMonthRange(year, month);
  const contextFrom = shiftDate(from, -1);
  const contextTo = shiftDate(to, 1);
  const sourceIds = monthKeysFromDates([contextFrom, from, contextTo])
    .map((key) => sourceDocId("schedulesClient", `${clientId}-${key}`));
  const versions = await readVersions(db, sourceIds);
  const cacheId = `clientMonth-${clientId}-${monthKey(year, month)}`;

  if (!forceRefresh) {
    const cached = (await db.collection(REPORT_CACHES).doc(cacheId).get()).data();
    if (
      Array.isArray(cached?.schedules) &&
      cached.schemaVersion === CLIENT_MONTH_CACHE_SCHEMA_VERSION &&
      versionsMatch(versions, cached.sourceVersions)
    ) {
      return cached.schedules as Schedule[];
    }
  }

  const snap = await db.collection("schedules")
    .where("clientId", "==", clientId)
    .where("date", ">=", contextFrom)
    .where("date", "<=", contextTo)
    .get();
  const schedules = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Schedule));
  await writeCache(db, cacheId, {
    scope: "clientMonth",
    clientId,
    year,
    month,
    schedules,
    schemaVersion: CLIENT_MONTH_CACHE_SCHEMA_VERSION,
    sourceVersions: versions,
    computedAt: new Date().toISOString(),
  });
  return schedules;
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
 * (공휴일 수정은 드물고, 그때는 13개월이 함께 재계산되는 게 맞다).
 */
function monthlyUsageSourceIds(
  year: number,
  target: { year: number; month: number },
  windowStart: string,
): string[] {
  return [
    ...monthlyUsageSourceMonthKeys(target.year, target.month, windowStart)
      .map((key) => sourceDocId("schedules", key)),
    sourceDocId("holidays", String(year - 1)),
    sourceDocId("holidays", String(year)),
  ];
}

/**
 * 한 달분 요약을 계산한다.
 *
 * 자정 넘김 근무는 시작일 다음 달로도 시간이 나뉘므로, 이 달에 귀속되는 근무는
 * "이 달에 시작한 것" + "전월 말일에 시작한 것"뿐이다 → 앞으로 1일만 더 읽으면 충분하다.
 * 단 창의 첫 달은 `windowStart` 이전으로 넘어가지 않게 잘라, 연 단위로 한 번에 계산했던
 * 기존 결과와 **문서 집합이 정확히 같아지도록** 맞춘다(이 변경으로 숫자가 달라지지 않는다).
 */
async function computeMonthlyUsageForMonth(
  db: Firestore,
  target: { key: string; year: number; month: number },
  windowStart: string,
  holidaySet: Set<string>,
): Promise<MonthlyUsageEntry[]> {
  const { from, to } = monthlyUsageFetchRange(target.year, target.month, windowStart);
  const schedules = await fetchSchedules(db, from, to);
  // 전월 말일에 시작한 근무는 그 달 몫도 만들어내므로 이 달 항목만 남긴다.
  return summarizeMonthlyUsage(schedules, holidaySet).filter((entry) => entry.month === target.key);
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

  const sourceIds = [...new Set(months.flatMap((entry) => monthlyUsageSourceIds(year, entry, windowStart)))];
  const versions = await readVersions(db, sourceIds);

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
    const monthVersions = Object.fromEntries(
      monthlyUsageSourceIds(year, target, windowStart).map((id) => [id, versions[id] ?? 0]),
    );
    const cached = cachedById.get(cacheId);
    if (
      Array.isArray(cached?.entries) &&
      cached.schemaVersion === MONTHLY_USAGE_CACHE_SCHEMA_VERSION &&
      versionsMatch(monthVersions, cached.sourceVersions)
    ) {
      return cached.entries as MonthlyUsageEntry[];
    }

    const entries = await computeMonthlyUsageForMonth(db, target, windowStart, await loadHolidaySet());
    await writeCache(db, cacheId, {
      scope: "monthlyUsage",
      year: target.year,
      month: target.month,
      entries,
      schemaVersion: MONTHLY_USAGE_CACHE_SCHEMA_VERSION,
      sourceVersions: monthVersions,
      computedAt: new Date().toISOString(),
    });
    return entries;
  }));

  return perMonth.flat();
}
