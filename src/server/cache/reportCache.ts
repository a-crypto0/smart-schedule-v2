// src/server/cache/reportCache.ts
// 급여/자부담 집계 서버 캐시.
// 패널이 월 전체 schedules(최대 수천 건)를 매번 직접 구독하던 것을, 서버가 한 번
// 계산해 `reportCaches` 문서에 담아두고 패널은 요약 1건만 받도록 바꾼다.
// 무효화는 `reportSources/{kind}-{key}` 버전 카운터로 하며 원본 쓰기와 원자적으로 증가한다.
// 버전이 그대로면(=해당 월/연 소스가 안 바뀜) 재계산 없이 캐시를 돌려준다 → 연말 다개월
// 조회·다수 admin 동시 조회의 읽기를 대폭 줄인다. 시급 적용/CSV는 그대로 클라이언트에서 한다.
// 현황 이월용 월별 사용량 캐시는 `monthlyUsageCache.ts`에 있다(바뀐 대상자만 다시 계산한다).
import { FieldValue, type Firestore, type MergeSetWriter } from "@/server/firebase/firestore";
import { getMonthRange, shiftDate } from "@/domain/shared/dateHelpers";
import { summarizePayroll, type PayrollSummary } from "@/domain/payroll/payroll";
import { summarizeSelfPay, type SelfPaySummary } from "@/domain/payroll/selfPay";
import { withCurrentClientNames } from "@/domain/client/clientName";
import { buildPersonNameMap, withCurrentCoachNames, withCurrentWorkerNames } from "@/domain/shared/personName";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  isCompleteWorkerDirectory,
  workerDirectoryToWorkers,
} from "@/domain/access/workerDirectory";
import { isSelfPayService, PAYROLL_SERVICES } from "@/domain/service/serviceRegistry";
import {
  fetchSchedulesOfServices,
  fetchSelfPaySchedules,
} from "@/server/cache/reportSourceQueries";
import {
  REPORT_CACHES,
  REPORT_SOURCES,
  fetchHolidaySet,
  monthKey,
  readVersions,
  sourceDocId,
  versionsMatch,
  writeCache,
  type ReportSourceKind,
} from "@/server/cache/reportCacheStore";
import { singleFlight } from "@/server/cache/singleFlight";
import type { ClientMonthCacheDoc } from "@/server/cache/reportCacheDocs";
import type { HouseCoachShift, Schedule } from "@/types";

export type { ReportSourceKind } from "@/server/cache/reportCacheStore";

// summary 구조가 바뀌면 올린다 — 소스 버전이 그대로여도 구 스키마 캐시를 무효화한다.
// v2: 주거코치 격일제 개편(연장가산·dayType 마커·coachWork·monthHolidayDates 추가).
// v3: 주거코치 기록의 서비스 칸을 '주거코치 근무'로(`HOUSE_COACH_SHIFT_LABEL` — 설계 D5-06).
// v4: 인력·코치를 현재 이름으로(`workerNames` 게이트 — 설계 D3-04).
const PAYROLL_CACHE_SCHEMA_VERSION = 4;
// v2: 월경계 자정 분할 가산 캡 계산에 전월 말일·익월 첫날 형제 근무를 포함한다.
// v3: 명세서를 현재 대상자 이름으로 계산한다(개명 반영 — `clientNames` 게이트 추가, 2026-09).
// v4: 인력도 현재 이름으로(`workerNames` 게이트 — 설계 D3-04).
const SELF_PAY_CACHE_SCHEMA_VERSION = 4;
// 지원인력 본인 월 근무 캐시.
const WORKER_MONTH_CACHE_SCHEMA_VERSION = 1;
// 대상자 1명의 월 근무 캐시(사회복지사·관리자 달력). 저장·삭제 트랜잭션의 write-through(`server/schedules/clientMonthWriteThrough.ts`)도
// 같은 값으로 찍는다 — 올리면 두 쪽이 함께 바뀐다.
export const CLIENT_MONTH_CACHE_SCHEMA_VERSION = 1;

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
  writer: MergeSetWriter,
  db: Firestore,
  kind: ReportSourceKind,
  keys: Iterable<string>,
  now: string,
): void {
  const unique = [...new Set(keys)].filter((key) => key.length > 0);
  if (unique.length === 0) return;
  for (const key of unique) {
    writer.set(
      db.collection(REPORT_SOURCES).doc(sourceDocId(kind, key)),
      { version: FieldValue.increment(1), updatedAt: now },
      { merge: true },
    );
  }
}

/**
 * 명세서의 현재 인력·코치 이름 — 인력 디렉터리 1건(캐시 미스마다 +1읽기, 설계 D3-04). 사용 중지·역할을 잃은 사람은 디렉터리에 없어
 * 근무에 저장된 사본이 이름이다. 디렉터리가 조각이면(`complete` 없음) 아무도 바꾸지 않는다 — 사람마다 이름 출처가 갈리지 않게.
 * 개명·사용 중지·역할 변경·디렉터리 재생성이 `workerNames` 게이트를 같은 쓰기에서 올린다(`src/server/directory/workerDirectory.ts`).
 */
async function readCurrentPersonNames(db: Firestore): Promise<Map<string, string>> {
  const data = (await db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID).get()).data();
  return isCompleteWorkerDirectory(data) ? buildPersonNameMap(workerDirectoryToWorkers(data)) : new Map();
}

async function fetchCoachShifts(db: Firestore, from: string, to: string): Promise<HouseCoachShift[]> {
  const snap = await db.collection("houseCoachShifts").where("date", ">=", from).where("date", "<=", to).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as HouseCoachShift));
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
    sourceDocId("workerNames", "all"),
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
  const [schedules, houseCoachShifts, holidaySet, personNames] = await Promise.all([
    // 급여 대상(돌봄코치·일용근로)만 — 나머지 서비스는 summarizePayroll이 어차피 버린다.
    fetchSchedulesOfServices(db, PAYROLL_SERVICES, from, to),
    fetchCoachShifts(db, from, to),
    fetchHolidaySet(db, year),
    readCurrentPersonNames(db),
  ]);
  const summary = summarizePayroll({
    schedules: withCurrentWorkerNames(schedules, personNames),
    houseCoachShifts: withCurrentCoachNames(houseCoachShifts, personNames),
    holidaySet,
    monthRange: { from, to },
  });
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
    sourceDocId("workerNames", "all"),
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

  const [schedules, holidaySets, personNames] = await Promise.all([
    fetchSelfPaySchedules(db, contextFrom, contextTo),
    Promise.all(holidaySourceKeys.map((key) => fetchHolidaySet(db, Number(key)))),
    readCurrentPersonNames(db),
  ]);
  const holidaySet = new Set(holidaySets.flatMap((set) => [...set]));
  // 개명 전 근무의 저장 이름이 남아 있어도 명세서에는 현재 대상자 이름을 표시한다.
  // 명세서에 나오는 대상자(자부담 근무의 대상자)만 읽는다 — 예전엔 clients 전체(비활성 포함)를 읽었다.
  const clientIds = [...new Set(schedules
    .filter((schedule) => isSelfPayService(schedule.service))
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
    schedules: withCurrentWorkerNames(withCurrentClientNames(schedules, names), personNames), holidaySet, outputRange: { from, to },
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

/** 인력·대상자 월 캐시가 담는 날짜 — 그 달 ±1일(달력이 자정 넘김 때문에 월 앞뒤 1일을 함께 보여준다). */
export function monthContextRange(year: number, month: number): { from: string; to: string } {
  const { from, to } = getMonthRange(year, month);
  return { from: shiftDate(from, -1), to: shiftDate(to, 1) };
}

/** 인력·대상자 월 캐시의 게이트 — (그 사람, 전월·당월·익월). 달력이 월 앞뒤 1일을 함께 보여주기 때문이다. */
export function monthContextSourceIds(
  kind: "schedulesWorker" | "schedulesClient",
  id: string,
  year: number,
  month: number,
): string[] {
  const { from, to } = getMonthRange(year, month);
  return monthKeysFromDates([shiftDate(from, -1), from, shiftDate(to, 1)])
    .map((key) => sourceDocId(kind, `${id}-${key}`));
}

export function clientMonthCacheId(clientId: string, year: number, month: number): string {
  return `clientMonth-${clientId}-${monthKey(year, month)}`;
}

/**
 * 대상자-월 캐시 문서 — 빌더(`computeClientMonthSchedules`)와 저장 트랜잭션의 write-through가 **같은 모양**으로 쓴다.
 * `schedules`는 `schedules` 원본의 `{ id, ...data }`를 Firestore 조회 순서(날짜 → 문서 id)로 담는다. 열람 범위(주거코치 축소본 등)는
 * 읽을 때(by-clients) 정한다.
 */
export function clientMonthCachePayload(
  clientId: string,
  year: number,
  month: number,
  schedules: Schedule[],
  sourceVersions: Record<string, number>,
  computedAt: string,
): ClientMonthCacheDoc {
  return {
    scope: "clientMonth",
    clientId,
    year,
    month,
    schedules,
    schemaVersion: CLIENT_MONTH_CACHE_SCHEMA_VERSION,
    sourceVersions,
    computedAt,
  };
}

/**
 * 같은 캐시 문서의 동시 계산을 합치는 키 — 캐시 id에 **요청이 읽은 소스 버전**을 붙인다.
 *
 * 캐시 id만으로 합치면, 저장 직후 신호를 받고 보낸 요청이 그 저장 **전에** 버전을 읽고 조회를 띄운 계산에 얹혀
 * 저장 전 근무를 받는다. 브라우저는 요청 직전의 신호 도장으로 결과를 남기므로(`client-month-schedules.service.ts`
 * — "서버 결과는 도장보다 새로울 수는 있어도 낡지는 않다"를 전제한다) 새로 저장한 근무가 다음 변경이나 24시간
 * 만료까지 안 보인다. 버전을 키에 넣으면 같은 버전을 읽은 요청끼리만 합쳐지고, 그 계산의 조회는 그 버전을 읽은
 * **뒤에** 나갔으므로 얹힌 요청이 아는 저장을 놓치지 않는다. 대가는 얹히는 요청도 버전 3건을 스스로 읽는 것이다
 * (근무 조회·캐시 읽기·캐시 쓰기는 여전히 1회).
 */
function versionedFlightKey(cacheId: string, versions: Record<string, number>): string {
  const stamp = Object.keys(versions).sort().map((id) => `${id}=${versions[id]}`).join(",");
  return `${cacheId}@${stamp}`;
}

/**
 * 지원인력 본인의 월 근무 — **서버 집계 캐시**로 돌려준다. 캐시가 맞으면 게이트 버전과 캐시 문서만 읽는다
 * (규모별 건수는 `scripts/lib/readBudgetModel.ts`).
 *
 * 게이트는 (본인, 전월·당월·익월) 세 개다. 달력이 자정 넘김 근무 때문에 월 앞뒤 1일을
 * 함께 보여주므로 이웃 달 변경도 이 응답을 낡게 만든다. 반대로 **다른 사람의 근무는
 * 아무리 저장돼도 이 캐시를 깨지 않는다** — 관리자가 종일 근무를 입력하는 중에도 히트한다.
 *
 * 반환 범위는 본인 근무 전부(그 달 ±1일)다. 대상자 스코프는 **일부러 걸지 않는다** — 담당 배정은 캐시 소스가 아니라서 여기 섞으면
 * 배정만 바뀌었을 때 캐시가 조용히 낡는다. 호출부(라우트)가 응답 시점에 필터한다.
 *
 * 같은 캐시 문서(인력·월)를 **같은 소스 버전으로** 동시에 찾는 요청은 인스턴스 안에서 하나로 합친다(`singleFlight`)
 * — by-workers·worker-summary·mine이 같은 문서를 쓰고, 저장 직후에는 여러 화면이 같은 인력을 함께 다시 받는다.
 * 합치지 않으면 미스마다 캐시 1 + 근무 조회 + 캐시 쓰기가 요청 수만큼 나갔다(B4 P10). 버전을 키에 넣는 이유는
 * `versionedFlightKey`. 돌려준 배열은 호출부끼리 공유되므로 고치지 말고 새 배열로 거른다(지금 호출부는 모두
 * `filter`·`map`이다).
 */
export async function getOrComputeWorkerMonthSchedules(
  db: Firestore,
  workerId: string,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<Schedule[]> {
  const cacheId = `workerMonth-${workerId}-${monthKey(year, month)}`;
  // 버전은 합치기 **전에** 요청마다 읽는다 — 키에 넣어 같은 버전을 본 요청끼리만 합친다(`versionedFlightKey`).
  const versions = await readVersions(db, monthContextSourceIds("schedulesWorker", workerId, year, month));
  if (forceRefresh) return computeWorkerMonthSchedules(db, workerId, year, month, versions, true);
  return singleFlight(
    versionedFlightKey(cacheId, versions),
    () => computeWorkerMonthSchedules(db, workerId, year, month, versions, false),
  );
}

async function computeWorkerMonthSchedules(
  db: Firestore,
  workerId: string,
  year: number,
  month: number,
  versions: Record<string, number>,
  forceRefresh: boolean,
): Promise<Schedule[]> {
  const { from, to } = getMonthRange(year, month);
  const contextFrom = shiftDate(from, -1);
  const contextTo = shiftDate(to, 1);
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
 * 대상자 1명의 월 근무 — **서버 집계 캐시**로 돌려준다. 캐시가 맞으면 대상자마다 게이트 버전과 캐시 문서만 읽는다
 * (규모별 건수는 `scripts/lib/readBudgetModel.ts`).
 *
 * 게이트를 **대상자별**로 두는 것이 핵심이다. 조직 단위 `schedules` 버전이면 누가 어디서
 * 1건만 저장해도 열어 둔 대상자 캐시가 전부 식는다(3·4단계와 같은 이유).
 * 전월·당월·익월 세 축인 것은 달력이 자정 넘김 때문에 월 앞뒤 1일을 함께 보여주기 때문이다.
 *
 * 반환 범위는 `subscribeSchedulesForClients`와 같다. 권한 필터는 걸지 않는다 —
 * 담당 배정은 캐시 소스가 아니므로 호출부(라우트)가 응답 시점에 인가한다.
 *
 * 같은 캐시 문서(대상자·월)를 같은 소스 버전으로 동시에 찾는 요청은 하나로 합친다 — 저장 직후 신호를 받은
 * 화면들(같은 대상자를 펼친 사회복지사·관리자)이 함께 미스하면 같은 조회가 인원수만큼 나갔다(B4 P10).
 * 인력 축과 같은 이유이고, 버전을 키에 넣어 저장 전 계산에 얹히지 않게 하는 것도 같다(`versionedFlightKey`).
 */
export async function getOrComputeClientMonthSchedules(
  db: Firestore,
  clientId: string,
  year: number,
  month: number,
  forceRefresh: boolean,
): Promise<Schedule[]> {
  const cacheId = clientMonthCacheId(clientId, year, month);
  // 인력 축과 같다 — 버전을 먼저 읽고 키에 넣는다(`versionedFlightKey`).
  const versions = await readVersions(db, monthContextSourceIds("schedulesClient", clientId, year, month));
  if (forceRefresh) return computeClientMonthSchedules(db, clientId, year, month, versions, true);
  return singleFlight(
    versionedFlightKey(cacheId, versions),
    () => computeClientMonthSchedules(db, clientId, year, month, versions, false),
  );
}

async function computeClientMonthSchedules(
  db: Firestore,
  clientId: string,
  year: number,
  month: number,
  versions: Record<string, number>,
  forceRefresh: boolean,
): Promise<Schedule[]> {
  const { from: contextFrom, to: contextTo } = monthContextRange(year, month);
  const cacheId = clientMonthCacheId(clientId, year, month);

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
  await writeCache(db, cacheId, clientMonthCachePayload(clientId, year, month, schedules, versions, new Date().toISOString()));
  return schedules;
}
