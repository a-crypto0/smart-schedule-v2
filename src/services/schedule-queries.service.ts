// src/services/schedule-queries.service.ts
// 근무 **일회성 조회** 계층 — 저장 전 검증(겹침·한도)과 날짜 범위 조회.
//
// 실시간 구독(schedule.service.ts)과 분리한 이유는 성격이 다르기 때문이다. 이쪽은
// "지금 이 순간의 판정 근거"를 한 번 읽고 끝내고, 저쪽은 화면에 계속 그릴 데이터를 받는다.
// 읽기 예산에서도 갈린다 — 여기는 **관여하는 축만** 좁혀 읽는 것이 핵심이고,
// 구독 쪽은 **고른 대상자만** 캐시로 받는 것이 핵심이다.
import {
  collection, getDocs, getDocsFromServer, query, where, orderBy, type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { getMonthRange, shiftDate } from "@/domain/shared/dateHelpers";
import { isWorkerOnlyUser } from "@/domain/access/roles";
import { sortSchedules } from "@/domain/schedule/scheduleOrder";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { prefersWholeRange } from "@/domain/schedule/bulkOperationCost";
import type { AppUser, Schedule } from "@/types";
import { getDocsInChunks } from "./firestore-chunks";
import { fetchClientMonths } from "./client-month-schedules.service";
import { ANNUAL_LIMIT_SERVICE } from "@/domain/service/serviceRegistry";

const toSchedule = (d: QueryDocumentSnapshot) => ({ id: d.id, ...d.data() } as Schedule);
const previousDate = (date: string) => shiftDate(date, -1);
const nextDate = (date: string) => shiftDate(date, 1);

/**
 * 스코프가 있는 사용자(staff·worker)의 검증 조회 — 그 날짜의 앞뒤 하루(D−1~D+1)를 읽을 수 있는 대상자로 좁혀 읽는다.
 *
 * 스코프 없이 날짜 범위만 걸면 firestore.rules가 담당 밖 문서 때문에 **쿼리 전체를 거부**해
 * 사회복지사·지원인력은 근무 저장 자체가 막힌다(admin은 scope=null이라 이 함수가 아니라 축 조회를 쓴다).
 */
async function fetchSchedulesForMutationDate(
  date: string,
  user: AppUser | null,
  clientScope: string[] | null,
): Promise<Schedule[]> {
  return fetchSchedulesByDateRangeForUser(previousDate(date), nextDate(date), user, clientScope);
}

/** 근무 검증 조회가 쓰는 축 — 겹침·일일 한도가 성립하는 두 축 그대로다. */
export interface ScheduleMutationScope {
  date: string;
  /** 대상자 겹침·대상자 축 일일 한도(기관 서비스)용 */
  clientId: string;
  /** 근무자 겹침·근무자 축 일일 한도용. 추천은 후보 인력 전원을 넘긴다. */
  workerIds: string[];
}

async function fetchSchedulesByAxis(
  field: "clientId" | "workerId",
  values: string[],
  startDate: string,
  endDate: string,
): Promise<Schedule[]> {
  return getDocsInChunks(values, (ids) => query(
    collection(db, COLLECTIONS.SCHEDULES),
    where(field, "in", ids),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date"),
  ), toSchedule);
}

/**
 * 저장·드래그·추천 전 겹침·한도 검증 조회 — **관여하는 축만** 읽는다.
 *
 * admin은 `clientScope`가 null(무스코프)이라 예전에는 3일치 **센터 전체**를 읽었다
 * (월 6,000건 기준 ≈600건 × 저장 1회). 겹침과 일일 한도는 전부 "같은 근무자" 또는
 * "같은 대상자" 안에서만 성립하므로(`checkWorkerOverlap`·`checkClientOverlap`·
 * `matchesDailyLimitScope`) 두 축만 읽으면 판정 결과가 같다. 서버 트랜잭션이 이미 같은
 * 방식으로 좁혀 읽는다(`readScopedSchedules`) — 그 쿼리를 미러링한 것이다.
 *
 * ⚠️ 스코프가 있는 사용자(staff·worker)는 종전 경로를 그대로 쓴다. rules는 필터가 아니라
 * **거부기**라, staff가 `workerId in […]`로 조회하면 담당 밖 대상자 문서가 섞여 쿼리
 * 전체가 permission-denied가 된다(담당 밖 대상자에 잡힌 같은 근무자의 근무는 저장 트랜잭션이 Admin SDK로
 * 근무자 축까지 읽어 최종 차단한다 — `readScopedSchedules`). 그쪽은 이미 담당 범위로 좁혀져 있어 읽기량도 작다.
 */
export async function fetchSchedulesForMutationScope(
  scope: ScheduleMutationScope,
  user: AppUser | null,
  clientScope: string[] | null,
): Promise<Schedule[]> {
  if (!user) return [];
  if (clientScope !== null) return fetchSchedulesForMutationDate(scope.date, user, clientScope);

  const from = previousDate(scope.date);
  const to = nextDate(scope.date);
  // 공백(미배정) 근무는 근무자 축 겹침 대상이 아니다 — 조회에서도 뺀다.
  const workerIds = [...new Set(scope.workerIds.filter((id) => !!id && !isVacantWorkerId(id)))];
  const [byClient, byWorker] = await Promise.all([
    fetchSchedulesByAxis("clientId", scope.clientId ? [scope.clientId] : [], from, to),
    fetchSchedulesByAxis("workerId", workerIds, from, to),
  ]);
  // 두 축이 같은 문서를 돌려줄 수 있다(그 대상자의 그 근무자 근무).
  const byId = new Map<string, Schedule>();
  for (const schedule of [...byClient, ...byWorker]) byId.set(schedule.id, schedule);
  return sortSchedules([...byId.values()]);
}

/**
 * 사회복지사 근무 창의 저장 전 조회 — **저장할 대상자의 그날 ±1일**만(대상자 축 1건, 3-4 3-b · 계획 5.3). 2인 동시 지원 표시를
 * 붙이거나 뗄 때만 부른다(`useScheduleSave`).
 *
 * 판정은 서버 사전 판정(`/api/schedules/check`)이 Admin SDK로 관여 축을 읽어 한다. 화면은 2인 동시 지원 짝 찾기와 "표시를 풀려면 짝을
 * 먼저" 안내에 같은 대상자의 근무만 있으면 된다 — 예전처럼 볼 수 있는 대상자 전원(`fetchSchedulesForMutationDate`)을 읽지 않는다.
 * 볼 수 없는 대상자(스코프 밖)는 쿼리하지 않는다 — rules가 쿼리 전체를 거부하고, 예전 넓은 조회에도 그 대상자는 없었다(짝 없음과 같다).
 */
export async function fetchSaveClientSchedules(
  date: string,
  clientId: string,
  clientScope: readonly string[],
): Promise<Schedule[]> {
  if (!clientId || !clientScope.includes(clientId)) return [];
  return sortSchedules(await fetchSchedulesByAxis("clientId", [clientId], previousDate(date), nextDate(date)));
}

/**
 * 일괄 작업(패턴 적용·이달 복사·CSV 가져오기)이 관여하는 축. 무스코프 사용자(admin)의
 * 조회를 좁히는 데만 쓴다 — 비워두면 종전처럼 범위 전체를 읽는다.
 */
interface ScheduleAxisScope {
  clientIds?: string[];
  workerIds?: string[];
  /**
   * 이 사용자가 볼 수 있는 활성 대상자 수. 주면 축이 넓을 때 날짜 범위 1회 조회로 바꾼다
   * (`prefersWholeRange`). 모르면 생략한다 — 축 조회 그대로다.
   */
  totalClients?: number;
}

// 축 대신 범위 1회로 읽는 판정(`WIDE_AXIS_CLIENT_RATIO`)은 일괄 작업 예상 건수(`bulkOperationCost`)와 같은 함수를 쓴다 —
// 따로 두면 안내하는 읽기와 실제 조회가 갈린다(B4-002).
export { prefersWholeRange };

/**
 * 날짜 범위 **충돌 검사**용 조회. 인자 범위 양옆 1일을 자동으로 넓힌다(자정 넘김 근무).
 *
 * admin은 `clientScope`가 null이라 범위 전체를 센터 단위로 읽는다 — 월 단위면
 * ≈6,000건이다. `axes`를 주면 그 대상자·근무자 축만 읽는다. 충돌(겹침·일일 한도)은
 * 같은 대상자 또는 같은 근무자 안에서만 성립하므로 두 축을 모두 넣으면 판정 결과가 같다.
 * 한쪽만 넣으면 그쪽 축만 보게 되므로 **호출부가 두 축을 모두 알 때만** 넘긴다.
 */
export async function fetchSchedulesForRangeValidation(
  from: string,
  to: string,
  user: AppUser | null,
  clientScope: string[] | null,
  axes?: ScheduleAxisScope,
): Promise<Schedule[]> {
  const startDate = previousDate(from);
  const endDate = nextDate(to);
  if (!user) return [];
  // 스코프가 있는 사용자(staff·worker)는 종전 경로 그대로 — rules 읽기 범위와 일치해야 한다.
  if (clientScope !== null) {
    return fetchSchedulesByDateRangeForUser(startDate, endDate, user, clientScope);
  }
  const clientIds = [...new Set((axes?.clientIds ?? []).filter(Boolean))];
  const workerIds = [...new Set((axes?.workerIds ?? []).filter((id) => !!id && !isVacantWorkerId(id)))];
  if ((clientIds.length === 0 && workerIds.length === 0) || prefersWholeRange(axes)) {
    return fetchSchedulesByDateRange(startDate, endDate);
  }
  const [byClient, byWorker] = await Promise.all([
    fetchSchedulesByAxis("clientId", clientIds, startDate, endDate),
    fetchSchedulesByAxis("workerId", workerIds, startDate, endDate),
  ]);
  const byId = new Map<string, Schedule>();
  for (const schedule of [...byClient, ...byWorker]) byId.set(schedule.id, schedule);
  return sortSchedules([...byId.values()]);
}

/**
 * 패턴 적용·이달 복사의 **충돌 검사**용 조회 — 대상 월 ±1일만 읽는다.
 *
 * 충돌(시간 겹침·일일 한도)은 같은 날짜 안에서만 성립하므로 1년치가 필요 없다.
 * 범위는 `subscribeSchedulesByMonthForUser`와 같다(자정 넘김 근무 때문에 앞뒤 1일 포함).
 */
export async function fetchSchedulesForMonthValidation(
  year: number,
  month: number,
  user: AppUser | null,
  clientScope: string[] | null,
  axes?: ScheduleAxisScope,
): Promise<Schedule[]> {
  const { from, to } = getMonthRange(year, month);
  return fetchSchedulesForRangeValidation(from, to, user, clientScope, axes);
}

/**
 * 돌봄코치 연간 한도 검증용 조회 — **대상자 1명 + 돌봄코치 서비스**로만 좁힌다.
 *
 * 서버 트랜잭션(`src/server/routes/schedules.ts`의 연간 한도 검사)과 같은 쿼리다.
 * 소비처가 `clientId` + 연간 한도 서비스(`hasAnnualLimit`)로만 합산하므로(`domain/schedule/careCoachLimit.ts`),
 * 예전처럼 센터 전체 1년치를 읽으면 결과의 1%도 쓰지 않고 버리게 된다.
 * 전년도 12/31을 범위에 넣는 이유는 연말 자정 넘김 근무의 1/1 이후 구간 때문이다.
 *
 * 복합 인덱스 `schedules (clientId, service, date)`는 이미 배포돼 있다(`firestore.indexes.json`).
 *
 * 호출부는 근무를 편집할 수 있는 사용자(admin·staff)뿐이다. 두 역할 모두
 * firestore.rules의 `schedules` 읽기 조건을 `clientId ==` 단일 대상자 쿼리로 통과한다
 * (staff는 담당·팀 대상자여야 하며, 호출 전에 담당 여부를 확인한다).
 */
export async function fetchCareCoachAnnualSchedules(
  year: number,
  clientId: string,
): Promise<Schedule[]> {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("clientId", "==", clientId),
    where("service", "==", ANNUAL_LIMIT_SERVICE),
    where("date", ">=", `${year - 1}-12-31`),
    where("date", "<=", `${year}-12-31`),
    orderBy("date"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
}

/**
 * 여러 대상자의 돌봄코치 연간 근무를 한 번에 모은다(패턴 적용·이달 복사의 일괄 검증용).
 * 대상자 수만큼 쿼리가 나가지만 각 쿼리가 수십 건이라 예전 무필터 1년치보다 훨씬 저렴하다.
 */
export async function fetchCareCoachAnnualSchedulesForClients(
  year: number,
  clientIds: string[],
): Promise<Schedule[]> {
  const unique = [...new Set(clientIds)];
  if (unique.length === 0) return [];
  const pages = await Promise.all(unique.map((clientId) => fetchCareCoachAnnualSchedules(year, clientId)));
  return sortSchedules(pages.flat());
}

/**
 * 고른 대상자의 **한 달** 근무를 대상자-월 서버 캐시(`/api/schedules/by-clients`)로 한 번 받는다 — 지난달 복사의 원본(3-4 3-a · B4-001).
 *
 * 원본 쿼리(`clientId in` × 그 달)는 대상자 수 × 월 근무를 그대로 읽어 30명이면 ≈1,000건이었다. 캐시는 대상자-월 게이트
 * (`reportSources/schedulesClient-*` — 근무 쓰기와 같은 트랜잭션에서 오른다)로 맞는지 보므로 달력이 보는 것과 같은 근무이고,
 * 맞으면 대상자당 4건(게이트 3 + 캐시 1)이다. 지난달은 대개 이미 누가 달력에서 본 달이라 맞는다 — 안 맞으면 그 대상자의 월 근무를
 * 읽고 캐시를 한 번 쓴다(원본 쿼리보다 4건 더). 응답은 그 달 ±1일이라 달 안의 근무만 남긴다.
 * 볼 수 없는 대상자는 서버가 뺀다(사회복지사는 담당 ∪ 팀 — rules·검증 스코프와 같은 술어, 관리자는 활성 대상자).
 * 판정 근거가 아니라 "무엇을 복사할지"의 원본이다 — 저장은 서버 트랜잭션이 다시 판정한다.
 */
export async function fetchClientMonthSchedulesOnce(
  year: number,
  month: number,
  clientIds: string[],
): Promise<Schedule[]> {
  const unique = [...new Set(clientIds.filter(Boolean))];
  if (unique.length === 0) return [];
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  const bodies = await fetchClientMonths(year, month, unique);
  return sortSchedules(bodies.flatMap((body) => body.schedules ?? []).filter((schedule) => schedule.date.startsWith(prefix)));
}

/** 날짜 범위 일회성 조회 — 이월 계산용 */
async function fetchSchedulesByDateRange(
  startDate: string,
  endDate: string,
): Promise<Schedule[]> {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
}

export async function fetchSchedulesByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clientScope: string[] | null,
  serverOnly = false,
): Promise<Schedule[]> {
  if (!user) return [];
  const read = serverOnly ? getDocsFromServer : getDocs;
  // 지원인력은 rules의 worker 분기(`workerId == uid`)로만 읽는다 — 그 축을 앞에 붙이고, 나머지는 대상자 축만(읽기 예산 규칙 2).
  const ownAxis = isWorkerOnlyUser(user) ? [where("workerId", "==", user.uid)] : null;
  if (ownAxis || clientScope !== null) {
    const pages = await getDocsInChunks(clientScope ?? [], (ids) => query(
      collection(db, COLLECTIONS.SCHEDULES),
      ...(ownAxis ?? []),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
    ), toSchedule, read);
    return sortSchedules(pages);
  }
  if (!serverOnly) return fetchSchedulesByDateRange(startDate, endDate);
  const q = query(collection(db, COLLECTIONS.SCHEDULES), where("date", ">=", startDate), where("date", "<=", endDate), orderBy("date"));
  const snap = await getDocsFromServer(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
}

