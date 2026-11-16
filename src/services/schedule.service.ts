// src/services/schedule.service.ts
// 근무 **실시간 구독**과 **변경(저장·삭제)** 계층. 일회성 검증 조회는
// `schedule-queries.service.ts`에 있다(성격도 읽기 예산 전략도 다르다).
import {
  collection,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { hasRole, isCenterViewer, readsOwnSchedulesOnly } from "@/domain/access/roles";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import { MAX_WORKERS_PER_REQUEST } from "@/domain/shared/batchLimits";
import type { AppUser, Schedule, ScheduleWriteInput, WorkerAxisShift, WorkerMonthSummary } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { invalidateHistoricalScheduleCache } from "@/utils/scheduleHistoryCache";
import {
  canReadScheduleVersions,
  subscribeClientMonthSchedules,
  subscribeClientRangeSchedules,
  subscribeSchedulesForClients,
} from "./client-month-schedules.service";
import {
  fetchCareCoachAnnualSchedules,
  fetchSchedulesForMutationScope,
  nextDate,
  previousDate,
  sortSchedules,
  type ScheduleMutationScope,
} from "./schedule-queries.service";

// 고른 대상자 월 근무(신호 + 브라우저 캐시)는 별도 모듈이다. 기존 호출부·테스트를 위해 다시 내보낸다.
export { subscribeClientMonthSchedules };

/** 본인 근무만 볼 수 있는 순수 지원인력인지 (겸직으로 상급 뷰어 권한이 있으면 false) */
function isWorkerScoped(user: AppUser): boolean {
  return hasRole(user, "worker") && !isCenterViewer(user);
}




function subscribeSchedulesForWorker(
  startDate: string,
  endDate: string,
  workerId: string,
  clientIds: string[],
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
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
    }, (err) => {
      notifySubscriptionError("subscribeSchedules", err);
      onError?.(err);
    });
  });
  return () => unsubs.forEach((unsub) => unsub());
}

/**
 * 지원인력 본인 달력을 다시 받는 최소 간격. 지원인력은 신호를 읽을 수 없어(대상자 명단 열거 차단)
 * 시간으로만 새로 고친다 — 같은 달 재구독(화면 이동·스코프 키 변경)과 화면 복귀가 이 안이면 서버에 묻지 않는다.
 */
export const MY_MONTH_REFRESH_MS = 10 * 60 * 1000;

/** 이 탭에서 받은 본인 월 근무 — `{uid}:{YYYY-MM}`. 하드 내비게이션(로그아웃)으로 비워진다. */
const myMonthCache = new Map<string, { at: number; schedules: Schedule[] }>();

/**
 * 지원인력 본인 월 근무 — **서버 집계 캐시**에서 받는다(실시간 구독이 아니다).
 *
 * 지원인력은 목표 규모(175명)의 86%이고 근무를 편집하지 않는다. 낱개 구독(1인 ≈40건)을
 * 캐시 조회(≈6건)로 바꾸면 이 계층의 읽기가 한 자릿수로 내려간다. 캐시는 **본인 근무가
 * 바뀔 때만** 식으므로 관리자가 다른 사람 근무를 입력하는 중에도 히트한다.
 *
 * 실시간 대신 **화면이 다시 보일 때 10분이 지났으면** 다시 받는다. 예전에는 모바일 앱 전환마다
 * (`visibilitychange` + `focus`로 2번) 그리고 달력 진입 때 스코프 키가 바뀌며 한 번 더 받았다.
 *
 * `onError`는 받기가 실패했을 때 — 실패하면 `cb`가 불리지 않으므로, 받을 때까지 '불러오는 중'을 보이는 화면은
 * 이것으로 로딩을 풀고 안내한다(오류 콜백이 토스트만 띄우면 화면이 로딩에서 끝나지 않는다, A6-004).
 */
export function subscribeMyMonthSchedules(
  uid: string,
  year: number,
  month: number,
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const key = `${uid}:${year}-${String(month).padStart(2, "0")}`;
  let cancelled = false;
  let inFlight = false;

  const load = async () => {
    if (cancelled || inFlight) return;
    const cached = myMonthCache.get(key);
    if (cached && Date.now() - cached.at < MY_MONTH_REFRESH_MS) {
      cb(cached.schedules);
      return;
    }
    inFlight = true;
    try {
      const token = await getRequiredIdToken();
      const response = await fetch(`/api/schedules/mine?year=${year}&month=${month}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`my-schedules-${response.status}`);
      const body = await response.json();
      const schedules = sortSchedules(body.schedules ?? []);
      myMonthCache.set(key, { at: Date.now(), schedules });
      if (!cancelled) cb(schedules);
    } catch (error) {
      // 조용히 비우면 "근무가 없는 것"처럼 보인다 — 기존 구독 실패와 같은 방식으로 알린다.
      notifySubscriptionError("subscribeMyMonthSchedules", error);
      if (!cancelled) onError?.(error);
    } finally {
      inFlight = false;
    }
  };

  const onVisible = () => {
    if (document.visibilityState === "visible") void load();
  };
  document.addEventListener("visibilitychange", onVisible);
  void load();

  return () => {
    cancelled = true;
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** 테스트 전용 — 탭 메모리 캐시를 비운다. */
export function resetMyMonthCacheForTest(): void {
  myMonthCache.clear();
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
  // 실시간이 필요 없고, 화면 복귀 때 10분이 지났으면 다시 받는다.
  if (isWorkerScoped(user)) return subscribeMyMonthSchedules(user.uid, year, month, cb);
  // 고른 대상자는 캐시 + 신호로 받는다(≈900건 → ≈45건). 무스코프는 이제 나오지 않는다.
  if (clientScope !== null) return subscribeClientMonthSchedules(year, month, clientScope, user, cb);
  return subscribeSchedulesByDateRange(fromWithOvernight, toWithOvernight, cb);
}

/**
 * 홈(오늘~7일) 근무 구독. `onError`는 구독이 거부·실패했을 때 — 화면이 로딩을 풀고 안내하게 한다
 * (오류 콜백이 토스트만 띄우면 홈이 스켈레톤에서 끝나지 않는다, A6-004).
 */
export function subscribeSchedulesByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  // ⚠️ 축은 화면 모드(`isWorkerOnlyUser`)가 아니라 rules가 허락하는 읽기로 고른다. 주거코치+지원인력
  // 겸직은 화면상 '상급 뷰어'지만 schedules는 worker 분기(`workerId == uid`)로만 읽을 수 있다 —
  // 아래 `clientId in …` 구독으로 떨어지면 담당 대상자에 남의 근무가 한 건만 있어도 쿼리 전체가 거부됐다.
  if (readsOwnSchedulesOnly(user)) {
    return subscribeSchedulesForWorker(startDate, endDate, user.uid, clientScope ?? [], cb, onError);
  }
  // 사회복지사 홈(오늘~7일)은 달력과 같은 대상자-월 캐시로 받는다 — 원본 8일치(≈240건)를 매 진입마다
  // 읽던 것을, 신호가 같으면 0건으로. 홈과 달력이 같은 캐시 항목을 본다.
  if (clientScope !== null && canReadScheduleVersions(user)) {
    return subscribeClientRangeSchedules(startDate, endDate, clientScope, user, cb, onError);
  }
  if (clientScope !== null) return subscribeSchedulesForClients(startDate, endDate, clientScope, cb, onError);
  return subscribeSchedulesByDateRange(startDate, endDate, cb, onError);
}

export function subscribeSchedulesByDateRange(
  startDate: string,
  endDate: string,
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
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
  }, (err) => {
    notifySubscriptionError("subscribeSchedulesByDateRange", err);
    onError?.(err);
  });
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
  /**
   * 여러 건을 **한 번에**(실제 경로는 한 트랜잭션) 저장한다 — 2인 동시 지원의 짝 표시처럼
   * 따로 저장하면 앞 건이 뒤 건 없이 거부되는 묶음용. 서버는 순서대로 검사하므로 순서가 의미 있다.
   */
  saveSchedules: (items: Array<{ data: ScheduleEditorSaveInput; id?: string }>) => Promise<void>;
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
    saveSchedules: (items) => saveSchedulesBatch(items.map(({ data, id }) => ({ ...data, ...(id && { id }) }))),
    deleteSchedule: (id) => deleteSchedule(id),
    fetchSchedulesForMutationScope: (scope) => fetchSchedulesForMutationScope(scope, user, clientScope),
    fetchCareCoachAnnualSchedules: (year, clientId) => fetchCareCoachAnnualSchedules(year, clientId),
  };
}

// 서버(/api/schedules validateInput)와 같은 쓰기 계약(ScheduleWriteInput)을 공유한다.
// 초과 필드(clientName·hours 등)는 서버가 무시하고 재산출한다.
/** 응답의 영향 월 목록. 필드가 없는 예전 응답은 빈 배열 → 호출부가 전량 무효화로 폴백한다. */
function readAffectedMonths(body: unknown): string[] {
  const months = (body as { affectedMonths?: unknown } | null)?.affectedMonths;
  return Array.isArray(months) ? months.filter((month): month is string => typeof month === "string") : [];
}

/**
 * 청크 하나가 끝날 때마다 알린다.
 * ⚠️ 청크는 각각 **독립 트랜잭션**이라, 중간에 실패하면 앞선 청크는 이미 반영돼 있다.
 * 호출부가 "몇 건까지 됐는지"를 사용자에게 말할 수 있어야 부분 실패가 미궁이 되지 않는다.
 */
export type BatchProgress = (done: number, total: number) => void;

export async function saveSchedulesBatch(
  items: ScheduleWriteInput[],
  onProgress?: BatchProgress,
): Promise<void> {
  const token = await getRequiredIdToken();
  const affectedMonths = new Set<string>();
  for (let i = 0; i < items.length; i += MAX_SCHEDULE_BATCH_SIZE) {
    const response = await fetch("/api/schedules", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + MAX_SCHEDULE_BATCH_SIZE) }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error((body as { error?: string } | null)?.error || "Failed to save schedules");
    }
    readAffectedMonths(body).forEach((month) => affectedMonths.add(month));
    onProgress?.(Math.min(i + MAX_SCHEDULE_BATCH_SIZE, items.length), items.length);
  }
  // 청크마다 지우지 않고 한 번만 — 소비처가 같은 응답을 여러 번 다시 받지 않게 한다.
  invalidateHistoricalScheduleCache([...affectedMonths]);
}

export async function deleteSchedule(id: string): Promise<void> {
  await deleteSchedulesBatch([id]);
}

export async function deleteSchedulesBatch(
  ids: string[],
  onProgress?: BatchProgress,
): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  const affectedMonths = new Set<string>();
  for (let i = 0; i < ids.length; i += MAX_SCHEDULE_BATCH_SIZE) {
    const response = await fetch("/api/schedules", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + MAX_SCHEDULE_BATCH_SIZE) }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error((body as { error?: string } | null)?.error || "Failed to delete schedules");
    }
    readAffectedMonths(body).forEach((month) => affectedMonths.add(month));
    onProgress?.(Math.min(i + MAX_SCHEDULE_BATCH_SIZE, ids.length), ids.length);
  }
  invalidateHistoricalScheduleCache([...affectedMonths]);
}

/**
 * 고른 지원인력의 월 근무를 **인력 축**으로 받는다 — 겹침·주 52시간 판정용.
 *
 * 달력의 대상자 축 조회(`subscribeClientMonthSchedules`)로는 담당 밖 대상자에 배정된
 * 같은 인력의 근무가 보이지 않아, 사회복지사 화면에서 겹침·주 52시간이 조용히 틀렸다.
 * ⚠️ 응답에는 대상자 식별자가 **없다**(서버가 뺀다). 화면에 "누구와의 근무인지"를 그릴 수
 * 없고, 그릴 필요도 없다 — 이 조회의 용도는 "이 시간이 비어 있는가"뿐이다.
 */
export async function fetchSchedulesByWorkers(
  workerIds: string[],
  year: number,
  month: number,
): Promise<WorkerAxisShift[]> {
  if (workerIds.length === 0) return [];
  const token = await getRequiredIdToken();
  const shifts: WorkerAxisShift[] = [];
  for (let i = 0; i < workerIds.length; i += MAX_WORKERS_PER_REQUEST) {
    const params = new URLSearchParams({
      year: String(year),
      month: String(month),
      workerIds: workerIds.slice(i, i + MAX_WORKERS_PER_REQUEST).join(","),
    });
    const response = await fetch(`/api/schedules/by-workers?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error("인력 근무 조회에 실패했습니다.");
    const body = await response.json();
    shifts.push(...((body.shifts ?? []) as WorkerAxisShift[]));
  }
  return shifts;
}

/**
 * 지원인력 1명·1달의 대상자별 현황(실근무·가산·장기요양 금액).
 * ⚠️ 담당·팀 밖 대상자는 서버가 이름·id를 빼고 "다른 팀 대상자 A"로 보낸다.
 */
export async function fetchWorkerMonthSummary(
  workerId: string,
  year: number,
  month: number,
): Promise<WorkerMonthSummary> {
  const token = await getRequiredIdToken();
  const params = new URLSearchParams({ workerId, year: String(year), month: String(month) });
  const response = await fetch(`/api/schedules/worker-summary?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("대상자별 현황 조회에 실패했습니다.");
  return (await response.json()) as WorkerMonthSummary;
}
