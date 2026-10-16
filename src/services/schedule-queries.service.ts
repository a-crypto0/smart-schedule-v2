// src/services/schedule-queries.service.ts
// 근무 **일회성 조회** 계층 — 저장 전 검증(겹침·한도)과 날짜 범위 조회.
//
// 실시간 구독(schedule.service.ts)과 분리한 이유는 성격이 다르기 때문이다. 이쪽은
// "지금 이 순간의 판정 근거"를 한 번 읽고 끝내고, 저쪽은 화면에 계속 그릴 데이터를 받는다.
// 읽기 예산에서도 갈린다 — 여기는 **관여하는 축만** 좁혀 읽는 것이 핵심이고,
// 구독 쪽은 **고른 대상자만** 캐시로 받는 것이 핵심이다.
import {
  collection, getDocs, getDocsFromServer, query, where, orderBy,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { hasRole, isCenterViewer } from "@/domain/access/roles";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { AppUser, Schedule } from "@/types";

/** 본인 근무만 볼 수 있는 순수 지원인력인지 (겸직으로 상급 뷰어 권한이 있으면 false) */
function isWorkerScoped(user: AppUser): boolean {
  return hasRole(user, "worker") && !isCenterViewer(user);
}

export function sortSchedules(schedules: Schedule[]): Schedule[] {
  return [...schedules].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
  });
}

export function previousDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day - 1));
  return value.toISOString().slice(0, 10);
}

export function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + 1));
  return value.toISOString().slice(0, 10);
}

/**
 *
 * 스코프 없이 날짜 범위만 걸면 firestore.rules가 담당 밖 문서 때문에 **쿼리 전체를 거부**해
 * 사회복지사·지원인력은 근무 저장 자체가 막힌다(admin·coach는 scope=null이라 종전과 동일).
 */
export async function fetchSchedulesForMutationDate(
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
  if (values.length === 0) return [];
  const pages = await Promise.all(chunkForInQuery(values).map(async (ids) => {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where(field, "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
  }));
  return pages.flat();
}

/**
 * 저장·드래그·추천 전 겹침·한도 검증 조회 — **관여하는 축만** 읽는다.
 *
 * admin·coach는 `clientScope`가 null(무스코프)이라 예전에는 3일치 **센터 전체**를 읽었다
 * (월 6,000건 기준 ≈600건 × 저장 1회). 겹침과 일일 한도는 전부 "같은 근무자" 또는
 * "같은 대상자" 안에서만 성립하므로(`checkWorkerOverlap`·`checkClientOverlap`·
 * `matchesDailyLimitScope`) 두 축만 읽으면 판정 결과가 같다. 서버 트랜잭션이 이미 같은
 * 방식으로 좁혀 읽는다(`readScopedSchedules`) — 그 쿼리를 미러링한 것이다.
 *
 * ⚠️ 스코프가 있는 사용자(staff·worker)는 종전 경로를 그대로 쓴다. rules는 필터가 아니라
 * **거부기**라, staff가 `workerId in […]`로 조회하면 담당 밖 대상자 문서가 섞여 쿼리
 * 전체가 permission-denied가 된다(담당 대상자 밖의 근무자 축은 서버가 최종 차단한다 —
 * CLAUDE.md 남은 과제 #2). 그쪽은 이미 담당 범위로 좁혀져 있어 읽기량도 작다.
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
 * 일괄 작업(패턴 적용·이달 복사·CSV 가져오기)이 관여하는 축. 무스코프 사용자(admin·coach)의
 * 조회를 좁히는 데만 쓴다 — 비워두면 종전처럼 범위 전체를 읽는다.
 */
export interface ScheduleAxisScope {
  clientIds?: string[];
  workerIds?: string[];
  /**
   * 이 사용자가 볼 수 있는 활성 대상자 수. 주면 축이 넓을 때 날짜 범위 1회 조회로 바꾼다
   * (`prefersWholeRange`). 모르면 생략한다 — 축 조회 그대로다.
   */
  totalClients?: number;
}

/**
 * 대상자 축이 활성 대상자의 이 비율 이상이면 축 조회보다 범위 1회 조회가 싸다.
 *
 * 축 조회는 대상자 축 + 근무자 축을 따로 읽어 **같은 근무가 두 번 과금**된다. 대상자 절반을 덮으면
 * 그들의 근무자 축이 나머지 대상자 근무까지 끌어와 합계가 월 전체를 넘는다(관리자 패턴 적용이
 * 월 ≈6,200건을 두 번 — ≈12,000건 — 읽던 경로). 범위 전체는 두 축의 상위 집합이라 판정은 같다.
 */
export const WIDE_AXIS_CLIENT_RATIO = 0.4;

export function prefersWholeRange(axes: ScheduleAxisScope | undefined): boolean {
  const total = axes?.totalClients ?? 0;
  const clients = new Set((axes?.clientIds ?? []).filter(Boolean)).size;
  return total > 0 && clients >= total * WIDE_AXIS_CLIENT_RATIO;
}

/**
 * 날짜 범위 **충돌 검사**용 조회. 인자 범위 양옆 1일을 자동으로 넓힌다(자정 넘김 근무).
 *
 * admin·coach는 `clientScope`가 null이라 범위 전체를 센터 단위로 읽는다 — 월 단위면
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
 * 소비처가 `clientId` + `service === "돌봄코치"`로만 합산하므로(`domain/client/carryover.ts`),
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
    where("service", "==", "돌봄코치"),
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

/** 날짜 범위 일회성 조회 — 이월 계산용 */
export async function fetchSchedulesByDateRange(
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
  if (isWorkerScoped(user)) {
    if (!clientScope || clientScope.length === 0) return [];
    const pages = await Promise.all(chunkForInQuery(clientScope).map(async (ids) => {
      const q = query(
        collection(db, COLLECTIONS.SCHEDULES),
        where("workerId", "==", user.uid),
        where("clientId", "in", ids),
        where("date", ">=", startDate),
        where("date", "<=", endDate),
        orderBy("date"),
      );
      const snap = await read(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
    }));
    return sortSchedules(pages.flat());
  }
  if (clientScope !== null) {
    const pages = await Promise.all(chunkForInQuery(clientScope).map(async (ids) => {
      if (ids.length === 0) return [];
      const q = query(
        collection(db, COLLECTIONS.SCHEDULES),
        where("clientId", "in", ids),
        where("date", ">=", startDate),
        where("date", "<=", endDate),
        orderBy("date"),
      );
      const snap = await read(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
    }));
    return sortSchedules(pages.flat());
  }
  if (!serverOnly) return fetchSchedulesByDateRange(startDate, endDate);
  const q = query(collection(db, COLLECTIONS.SCHEDULES), where("date", ">=", startDate), where("date", "<=", endDate), orderBy("date"));
  const snap = await getDocsFromServer(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
}

