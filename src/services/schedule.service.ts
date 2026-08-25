// src/services/schedule.service.ts
import {
  collection,
  onSnapshot, getDocs, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { hasRole, isCenterViewer } from "@/domain/access/roles";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { AppUser, Schedule, ScheduleWriteInput } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { invalidateHistoricalScheduleCache } from "@/utils/scheduleHistoryCache";

/** 본인 근무만 볼 수 있는 순수 지원인력인지 (겸직으로 상급 뷰어 권한이 있으면 false) */
function isWorkerScoped(user: AppUser): boolean {
  return hasRole(user, "worker") && !isCenterViewer(user);
}



function sortSchedules(schedules: Schedule[]): Schedule[] {
  return [...schedules].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
  });
}

function previousDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day - 1));
  return value.toISOString().slice(0, 10);
}

function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + 1));
  return value.toISOString().slice(0, 10);
}

/**
 * 저장 전 겹침·한도 검증에 쓰는 조회. `clientScope`는 `getValidationClientScope` 결과를 그대로 넘긴다.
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
  if (clientIds.length === 0 && workerIds.length === 0) {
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

function subscribeSchedulesForClients(
  startDate: string,
  endDate: string,
  clientIds: string[],
  cb: (schedules: Schedule[]) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Schedule[]>();
  const unsubs = chunkForInQuery(clientIds).map((ids, index) => {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
      orderBy("startTime"),
    );
    return onSnapshot(q, (snap) => {
      state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
      cb(sortSchedules([...state.values()].flat()));
    }, (err) => notifySubscriptionError("subscribeSchedules", err));
  });
  return () => unsubs.forEach((unsub) => unsub());
}

function subscribeSchedulesForWorker(
  startDate: string,
  endDate: string,
  workerId: string,
  clientIds: string[],
  cb: (schedules: Schedule[]) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Schedule[]>();
  const unsubs = chunkForInQuery(clientIds).map((ids, index) => {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("workerId", "==", workerId),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
      orderBy("startTime"),
    );
    return onSnapshot(q, (snap) => {
      state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
      cb(sortSchedules([...state.values()].flat()));
    }, (err) => notifySubscriptionError("subscribeSchedules", err));
  });
  return () => unsubs.forEach((unsub) => unsub());
}

/** 화면이 다시 보일 때 재요청하는 이벤트 — 탭 복귀·포커스. */
const REFETCH_EVENTS = ["visibilitychange", "focus"] as const;

/**
 * 지원인력 본인 월 근무 — **서버 집계 캐시**에서 받는다(실시간 구독이 아니다).
 *
 * 지원인력은 목표 규모(175명)의 86%이고 근무를 편집하지 않는다. 낱개 구독(1인 ≈40건)을
 * 캐시 조회(≈6건)로 바꾸면 이 계층의 읽기가 한 자릿수로 내려간다. 캐시는 **본인 근무가
 * 바뀔 때만** 식으므로 관리자가 다른 사람 근무를 입력하는 중에도 히트한다.
 *
 * 실시간을 잃는 대신 화면이 다시 보일 때(탭 복귀·포커스)와 근무 변경 이벤트에 재요청한다.
 * 본인 근무는 자주 바뀌지 않고, 바뀌었다면 다음에 앱을 볼 때 최신이 뜬다.
 */
export function subscribeMyMonthSchedules(
  year: number,
  month: number,
  cb: (schedules: Schedule[]) => void,
): Unsubscribe {
  let cancelled = false;
  let inFlight = false;

  const load = async () => {
    if (cancelled || inFlight) return;
    inFlight = true;
    try {
      const token = await getRequiredIdToken();
      const response = await fetch(`/api/schedules/mine?year=${year}&month=${month}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`my-schedules-${response.status}`);
      const body = await response.json();
      if (!cancelled) cb(sortSchedules(body.schedules ?? []));
    } catch (error) {
      // 조용히 비우면 "근무가 없는 것"처럼 보인다 — 기존 구독 실패와 같은 방식으로 알린다.
      notifySubscriptionError("subscribeMyMonthSchedules", error);
    } finally {
      inFlight = false;
    }
  };

  const onWake = () => {
    if (document.visibilityState === "visible") void load();
  };
  REFETCH_EVENTS.forEach((event) => window.addEventListener(event, onWake));
  void load();

  return () => {
    cancelled = true;
    REFETCH_EVENTS.forEach((event) => window.removeEventListener(event, onWake));
  };
}

export function subscribeSchedulesByMonthForUser(
  year: number,
  month: number,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  const { from, to } = getMonthRange(year, month);
  const fromWithOvernight = previousDate(from);
  const toWithOvernight = nextDate(to);
  // 지원인력 본인 달력은 서버 집계 캐시로 받는다(≈40건 → ≈6건). 편집 권한이 없어
  // 실시간이 필요 없고, 화면 복귀 때 재요청해 최신을 유지한다.
  if (isWorkerScoped(user)) return subscribeMyMonthSchedules(year, month, cb);
  if (clientScope !== null) return subscribeSchedulesForClients(fromWithOvernight, toWithOvernight, clientScope, cb);
  return subscribeSchedulesByDateRange(fromWithOvernight, toWithOvernight, cb);
}

export function subscribeSchedulesByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  if (isWorkerScoped(user)) {
    return subscribeSchedulesForWorker(startDate, endDate, user.uid, clientScope ?? [], cb);
  }
  if (clientScope !== null) return subscribeSchedulesForClients(startDate, endDate, clientScope, cb);
  return subscribeSchedulesByDateRange(startDate, endDate, cb);
}

export function subscribeSchedulesByDateRange(
  startDate: string,
  endDate: string,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date"),
    orderBy("startTime")
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
  }, (err) => notifySubscriptionError("subscribeSchedulesByDateRange", err));
}

export async function saveSchedule(
  data: Omit<ScheduleWriteInput, "id">,
  id?: string
): Promise<void> {
  await saveSchedulesBatch([{ ...data, ...(id && { id }) }]);
}

/**
 * 근무 편집기가 소비하는 쓰기/검증 조회 인터페이스. 기본은 실제 서버 경로(createLiveScheduleEditorApi)이며,
 * 시나리오 모드에서는 스냅샷 기반 구현으로 주입 교체한다(ScheduleModal·useCalendarDrag 공용).
 */
// 최소 쓰기 계약(ScheduleWriteInput) + 시나리오 편집기가 활용할 수 있는 선택적 비정규화 필드.
// 모달은 전부 채워 보내고 드래그는 최소 필드만 보낸다(서버 경로는 비정규화 필드를 무시하고 재산출).
export type ScheduleEditorSaveInput = Omit<ScheduleWriteInput, "id"> & {
  clientName?: string;
  workerName?: string;
  hours?: number;
  bonusHours?: number;
  hasWarning?: boolean;
  splitBonusAtMidnight?: boolean;
  createdBy?: string;
  updatedBy?: string;
};
export interface ScheduleEditorApi {
  saveSchedule: (data: ScheduleEditorSaveInput, id?: string) => Promise<void>;
  deleteSchedule: (id: string) => Promise<void>;
  /** 겹침·한도 미리보기 조회. 관여하는 대상자·근무자 축만 읽는다. */
  fetchSchedulesForMutationScope: (scope: ScheduleMutationScope) => Promise<Schedule[]>;
  /** 돌봄코치 연간 한도 검증 — 대상자 1명 분량만 돌려준다. */
  fetchCareCoachAnnualSchedules: (year: number, clientId: string) => Promise<Schedule[]>;
}
/**
 * 실제 서버 경로 구현. 검증 조회가 rules를 통과하려면 사용자·대상자 스코프가 필요하므로
 * 모듈 상수가 아니라 팩토리다. **호출부는 반드시 useMemo로 감싼다** — 매 렌더 새 객체가 되면
 * 드래그 핸들러(useCallback deps에 api 포함)가 매번 재생성된다.
 */
export function createLiveScheduleEditorApi(
  user: AppUser | null,
  clientScope: string[] | null,
): ScheduleEditorApi {
  return {
    saveSchedule: (data, id) => saveSchedule(data, id),
    deleteSchedule: (id) => deleteSchedule(id),
    fetchSchedulesForMutationScope: (scope) => fetchSchedulesForMutationScope(scope, user, clientScope),
    fetchCareCoachAnnualSchedules: (year, clientId) => fetchCareCoachAnnualSchedules(year, clientId),
  };
}

// 서버(/api/schedules validateInput)와 같은 쓰기 계약(ScheduleWriteInput)을 공유한다.
// 초과 필드(clientName·hours 등)는 서버가 무시하고 재산출한다.
export async function saveSchedulesBatch(items: ScheduleWriteInput[]): Promise<void> {
  const token = await getRequiredIdToken();
  for (let i = 0; i < items.length; i += MAX_SCHEDULE_BATCH_SIZE) {
    const response = await fetch("/api/schedules", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + MAX_SCHEDULE_BATCH_SIZE) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to save schedules");
    }
    invalidateHistoricalScheduleCache();
  }
}

export async function deleteSchedule(id: string): Promise<void> {
  await deleteSchedulesBatch([id]);
}

export async function deleteSchedulesBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += MAX_SCHEDULE_BATCH_SIZE) {
    const response = await fetch("/api/schedules", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + MAX_SCHEDULE_BATCH_SIZE) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete schedules");
    }
    invalidateHistoricalScheduleCache();
  }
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
): Promise<Schedule[]> {
  if (!user) return [];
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
      const snap = await getDocs(q);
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
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
    }));
    return sortSchedules(pages.flat());
  }
  return fetchSchedulesByDateRange(startDate, endDate);
}
