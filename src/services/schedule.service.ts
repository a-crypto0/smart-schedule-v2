// src/services/schedule.service.ts
// 근무 **실시간 구독**과 **변경(저장·삭제)** 계층. 일회성 검증 조회는
// `schedule-queries.service.ts`에 있다(성격도 읽기 예산 전략도 다르다).
import {
  collection,
  query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { isWorkerOnlyUser, readsOwnSchedulesOnly } from "@/domain/access/roles";
import { sortSchedules } from "@/domain/schedule/scheduleOrder";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import { orderForChunkedSave } from "@/domain/schedule/bulkSaveOrder";
import type { ChunkCostItem } from "@/domain/schedule/chunkedSaveCost";
import { MAX_WORKERS_PER_REQUEST } from "@/domain/shared/batchLimits";
import type { AppUser, Schedule, ScheduleWriteInput, WorkerAxisShift, WorkerMonthSummary } from "@/types";
import { apiJson, apiSend, getRequiredIdToken, sendBatched } from "./api-client";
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
  fetchSaveClientSchedules,
  fetchSchedulesForMutationScope,
  type ScheduleMutationScope,
} from "./schedule-queries.service";
import {
  validateScheduleSaveOnServer,
  type ScheduleSaveInput,
  type ScheduleSaveValidation,
} from "@/domain/schedule/scheduleSaveValidation";
import { subscribeInChunks } from "./firestore-chunks";

// 고른 대상자 월 근무(신호 + 브라우저 캐시)는 별도 모듈이다. 기존 호출부·테스트를 위해 다시 내보낸다.
export { subscribeClientMonthSchedules };

function subscribeSchedulesForWorker(
  startDate: string,
  endDate: string,
  workerId: string,
  clientIds: string[],
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  return subscribeInChunks({
    label: "schedules.byWorker",
    values: clientIds,
    // rules의 worker 분기는 `workerId == uid`일 때만 연다 — 이 축이 빠지면 쿼리 전체가 거부된다(A6-004).
    chunkQuery: (ids) => query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("workerId", "==", workerId),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
      orderBy("startTime"),
    ),
    toRow: (d) => ({ id: d.id, ...d.data() } as Schedule),
    arrange: sortSchedules,
    onRows: cb,
    onError: (err) => {
      notifySubscriptionError("subscribeSchedules", err);
      onError?.(err);
    },
  });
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
      const body = await apiJson<{ schedules?: Schedule[] }>(`/api/schedules/mine?year=${year}&month=${month}`, {
        statusError: (status) => `my-schedules-${status}`,
      });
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

/**
 * 달력 월 근무 구독. 대상자 스코프는 `getCalendarClientScope`가 만든 **배열만** 받는다 — 예전의 `null`(무스코프)
 * 분기는 센터 전체 월 근무(≈6,000건)를 구독했고, 호출부가 null을 넘기지 않는다는 약속 하나에 읽기 예산 규칙 1이
 * 걸려 있었다. 이제 null을 넘기면 컴파일 오류다(A4-013).
 */
export function subscribeSchedulesByMonthForUser(
  year: number,
  month: number,
  user: AppUser | null,
  clientScope: string[],
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  // 지원인력 본인 달력은 서버 집계 캐시로 받는다(≈40건 → ≈6건). 편집 권한이 없어
  // 실시간이 필요 없고, 화면 복귀 때 10분이 지났으면 다시 받는다.
  if (isWorkerOnlyUser(user)) return subscribeMyMonthSchedules(user.uid, year, month, cb);
  // 고른 대상자는 캐시 + 신호로 받는다(≈900건 → ≈45건).
  return subscribeClientMonthSchedules(year, month, clientScope, user, cb);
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

function subscribeSchedulesByDateRange(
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
  return listenMetered("schedules.dateRange", q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
  }, (err) => {
    notifySubscriptionError("subscribeSchedulesByDateRange", err);
    onError?.(err);
  });
}

/** 저장한 근무의 문서 id — 고치면 받은 id, 새 근무면 서버가 만든 id(응답에 없으면 undefined — 예전 서버). */
export async function saveSchedule(
  data: Omit<ScheduleWriteInput, "id">,
  id?: string
): Promise<string | undefined> {
  if (id) {
    await saveSchedulesBatch([{ ...data, id }]);
    return id;
  }
  const [createdId] = await saveSchedulesBatch([data]);
  return createdId;
}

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
/**
 * 서버 사전 판정(POST /api/schedules/check) — 사회복지사의 실제 근무표만 붙는다(3-4 3-b · 계획 5.3 · B4 P03).
 * rules가 근무자 축 조회를 거부해서 화면 판정에는 볼 수 있는 대상자 **전원**의 앞뒤 하루가 필요했다(담당 15~40명이면 저장 1건에 ≈43~185읽기).
 * 이것이 있으면 근무 창·끌기는 판정을 서버에 맡기고(같은 읽기·같은 판정 — 저장과 같은 코드, 화면은 같은 문구) 화면은 근무 창에서 2인 동시
 * 지원 표시를 붙이거나 뗄 때만 저장할 대상자의 그날을 읽는다. ⚠️ 최종 판정은 지금처럼 저장 트랜잭션이다 — 사전 판정이 실패하면 막지 않고 판정 없이 보낸다.
 */
export interface ScheduleServerCheck {
  /** 저장할 대상자의 그날 ±1일(대상자 축 1건) — 2인 짝 찾기·표시 풀기 안내용(근무 창이 표시를 붙이거나 뗄 때만). 끌기는 부르지 않는다 */
  fetchClientSchedules: (date: string, clientId: string) => Promise<Schedule[]>;
  /** 판정 — `request.schedules`는 위 조회 결과(끌기는 빈 목록). 연간 누계는 서버가 읽는다 */
  validate: (request: ScheduleSaveInput) => Promise<ScheduleSaveValidation>;
}

/** 사전 판정 요청 — 실패는 그대로 던진다(`validateScheduleSaveOnServer`가 받아 판정 없이 보낸다). */
function postScheduleCheck(items: ScheduleWriteInput[]): Promise<unknown> {
  return apiJson("/api/schedules/check", { method: "POST", json: { items }, fallback: "Failed to check schedules" });
}

/**
 * 근무 편집기가 소비하는 쓰기/검증 조회 인터페이스. 기본은 실제 서버 경로(createLiveScheduleEditorApi)이며,
 * 시나리오 모드에서는 스냅샷 기반 구현으로 주입 교체한다(ScheduleModal·useCalendarDrag 공용).
 */
export interface ScheduleEditorApi {
  /**
   * 쓰기 대상 — 시나리오 스냅샷이면 "scenario"(`useScenarioEditor`만 붙인다). 없으면 실제 근무(서버)다.
   * 근무 창·끌기는 "scenario"일 때만 배정할 수 없는 인력을 막지 않고 경고한다(사용자 결정 2026-11-18) — 반영 때 서버가 막는다.
   */
  target?: "scenario";
  /** 실제 경로는 저장한 근무의 id를 돌려준다(끌기 복사 되돌리기 — 설계 D9-02). 시나리오는 돌려주지 않는다 */
  saveSchedule: (data: ScheduleEditorSaveInput, id?: string) => Promise<string | void>;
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
  /**
   * 서버 사전 판정 — 있으면 근무 창·끌기는 위 두 조회 대신 이것을 쓴다. 사회복지사의 실제 근무표만 있다(`createLiveScheduleEditorApi`가
   * 검증 스코프가 있을 때 붙인다). 관리자는 축 조회가 더 싸고(≈6읽기 vs ≈20) 시나리오는 스냅샷으로 판정하므로 없다.
   */
  serverCheck?: ScheduleServerCheck;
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
    saveSchedules: async (items) => { await saveSchedulesBatch(items.map(({ data, id }) => ({ ...data, ...(id && { id }) }))); },
    deleteSchedule: (id) => deleteSchedule(id),
    fetchSchedulesForMutationScope: (scope) => fetchSchedulesForMutationScope(scope, user, clientScope),
    fetchCareCoachAnnualSchedules: (year, clientId) => fetchCareCoachAnnualSchedules(year, clientId),
    // 스코프가 있는 사용자(사회복지사) — rules 때문에 화면 판정은 볼 수 있는 대상자 전원을 읽어야 했다. 판정은 서버에 맡긴다.
    ...(clientScope !== null && {
      serverCheck: {
        fetchClientSchedules: (date, clientId) => fetchSaveClientSchedules(date, clientId, clientScope),
        validate: (request) => validateScheduleSaveOnServer(request, postScheduleCheck),
      },
    }),
  };
}

/** 응답의 영향 월 목록. 필드가 없는 예전 응답은 빈 배열 → 호출부가 전량 무효화로 폴백한다. */
function readAffectedMonths(body: unknown): string[] {
  const months = (body as { affectedMonths?: unknown } | null)?.affectedMonths;
  return Array.isArray(months) ? months.filter((month): month is string => typeof month === "string") : [];
}

/**
 * 청크에서 **새로 만든** 근무의 id — 응답 `ids`는 보낸 항목 순서다(고친 근무는 받은 id 그대로라 뺀다). 응답에 없거나 길이가
 * 다르면(예전 서버) 빈 목록 — 화면은 모르는 것을 지우지 않는다(설계 D9-02 '저장된 id만').
 */
function readCreatedIds(body: unknown, chunk: readonly ScheduleWriteInput[]): string[] {
  const ids = (body as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(ids) || ids.length !== chunk.length || !ids.every((id) => typeof id === "string")) return [];
  return chunk.flatMap((item, index) => (item.id ? [] : [ids[index] as string]));
}

/**
 * 청크 하나가 끝날 때마다 알린다 — 지금까지 저장된 건수와 **그 근무들**(보낸 순서 그대로).
 * ⚠️ 청크는 각각 **독립 트랜잭션**이라, 중간에 실패하면 앞선 청크는 이미 반영돼 있다.
 * 호출부가 "몇 건까지 됐는지"를 사용자에게 말할 수 있어야 부분 실패가 미궁이 되지 않는다. 150건 넘는 새 근무는 보내는 순서를
 * 바꾸므로(`orderForChunkedSave`) 저장된 것이 넘긴 목록의 앞부분이 아닐 수 있다 — 무엇이 들어갔는지는 `saved`로 안다.
 */
type BatchProgress = (done: number, total: number, saved: readonly ScheduleWriteInput[], createdIds: readonly string[]) => void;

// 서버(/api/schedules validateInput)와 같은 쓰기 계약(ScheduleWriteInput)을 공유한다. 일괄 패널(지난달 복사·패턴·CSV)·끌기는
// 계약 필드만 만든다(`domain/schedule/scheduleWriteInput`, A5-053). 근무 창이 시나리오용으로 더 싣는 비정규화 필드
// (clientName·hours 등 — ScheduleEditorSaveInput)는 서버가 무시하고 재산출한다.
// 150건 넘는 새 근무 묶음은 대상자 묶음별로 모아 보낼 수 있다(`orderForChunkedSave` — 판정에 영향을 주는 두 근무의 앞뒤는 그대로라 서버 판정이
// 같다). 청크마다 대상자가 몇 명뿐이라 게이트·신호·달력 재요청이 대상자마다 한 번이지만, 청크가 한 달을 잡아 근무자 축은 인력의 한 달을 읽는다 —
// 두 순서의 청크별 서버 읽기를 셈해 늘지 않을 때만 묶음순이다(쓰기 상한에 걸리는 순서는 고르지 않는다, B4-001). `existing`은 화면이 검증 조회로
// 든 기존 근무 — 셈에 넣는다(없으면 일괄 안의 근무끼리만 센다).
// 돌려주는 값과 진행 알림의 `createdIds`는 새로 만든 근무의 id(보낸 순서) — '방금 만든 N건 지우기'가 쓴다(설계 D9-02).
export async function saveSchedulesBatch(
  items: ScheduleWriteInput[],
  onProgress?: BatchProgress,
  existing: readonly ChunkCostItem[] = [],
): Promise<string[]> {
  const ordered = orderForChunkedSave(items, existing);
  const affectedMonths = new Set<string>();
  const createdIds: string[] = [];
  await sendBatched("/api/schedules", ordered, {
    method: "POST",
    key: "items",
    size: MAX_SCHEDULE_BATCH_SIZE,
    fallback: "Failed to save schedules",
    onChunk: async (response, chunk, sent) => {
      const body = await response.json().catch(() => null);
      readAffectedMonths(body).forEach((month) => affectedMonths.add(month));
      createdIds.push(...readCreatedIds(body, chunk));
      onProgress?.(sent, ordered.length, ordered.slice(0, sent), [...createdIds]);
    },
  });
  // 청크마다 지우지 않고 한 번만 — 소비처가 같은 응답을 여러 번 다시 받지 않게 한다.
  invalidateHistoricalScheduleCache([...affectedMonths]);
  return createdIds;
}

async function deleteSchedule(id: string): Promise<void> {
  await deleteSchedulesBatch([id]);
}

export async function deleteSchedulesBatch(
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  if (ids.length === 0) return;
  const affectedMonths = new Set<string>();
  let deletedAny = false;
  try {
    await sendBatched("/api/schedules", ids, {
      method: "DELETE",
      key: "ids",
      size: MAX_SCHEDULE_BATCH_SIZE,
      fallback: "Failed to delete schedules",
      onChunk: async (response, _chunk, sent) => {
        deletedAny = true;
        readAffectedMonths(await response.json().catch(() => null)).forEach((month) => affectedMonths.add(month));
        onProgress?.(sent, ids.length);
      },
    });
  } finally {
    // 뒤 청크가 실패해도 앞 청크는 지워졌다 — 그 달의 이력 캐시는 지운다(E68). 하나도 못 지웠으면 그대로 둔다.
    if (deletedAny) invalidateHistoricalScheduleCache([...affectedMonths]);
  }
}

/**
 * 실행 취소로 끌기 복사한 근무를 지운다 — 한 요청이고, 그 사이 누가 고쳤으면 서버가 409 `schedule-changed-since-edit`로 거부한다
 * (본문 `ifCurrent` — 근무 id → `scheduleContentKey`, `domain/schedule/undoPrecondition.ts`). 그래도 지우면 `deleteSchedulesBatch`.
 */
export async function deleteSchedulesIfUnchanged(ifCurrent: Record<string, string>): Promise<void> {
  const ids = Object.keys(ifCurrent);
  if (ids.length === 0) return;
  const response = await apiSend("/api/schedules", {
    method: "DELETE", json: { ids, ifCurrent }, fallback: "Failed to delete schedules",
  });
  invalidateHistoricalScheduleCache(readAffectedMonths(await response.json().catch(() => null)));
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
    const body = await apiJson<{ shifts?: WorkerAxisShift[] }>(`/api/schedules/by-workers?${params}`, {
      token,
      statusError: () => "인력 근무 조회에 실패했습니다.",
    });
    shifts.push(...(body.shifts ?? []));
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
  const params = new URLSearchParams({ workerId, year: String(year), month: String(month) });
  return apiJson<WorkerMonthSummary>(`/api/schedules/worker-summary?${params}`, {
    statusError: () => "대상자별 현황 조회에 실패했습니다.",
  });
}
