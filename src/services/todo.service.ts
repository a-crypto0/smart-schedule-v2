// src/services/todo.service.ts
import {
  collection,
  query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
// 주거코치는 할일을 보지 않는다(센터 공통 포함) — 근무표 열람 전용 역할이다.
import { hasAnyRole, isCoachOnlyUser, readsAsWorkerOnly } from "@/domain/access/roles";
import type { AppUser, Todo } from "@/types";
import { apiSend, sendBatched } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { subscribeInChunks } from "./firestore-chunks";

function sortTodos(todos: Todo[]): Todo[] {
  return [...todos].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return (a.startTime ?? "").localeCompare(b.startTime ?? "");
  });
}

/**
 * 달력 월 할 일 구독. 대상자 스코프는 `getCalendarClientScope`가 만든 **배열만** 받는다 — 예전의 `null`(무스코프)
 * 분기는 센터 전체 월 할 일을 구독했다. 근무 월 구독과 같은 이유로 null을 타입에서 뺐다(A4-013).
 */
export function subscribeTodosByMonthForUser(
  year: number,
  month: number,
  user: AppUser | null,
  clientScope: string[],
  cb: (todos: Todo[]) => void
): Unsubscribe {
  if (!user || isCoachOnlyUser(user)) {
    cb([]);
    return () => {};
  }
  const { from, to } = getMonthRange(year, month);
  return subscribeTodosForClients(from, to, clientScope, cb, canReadCenterWideTodos(user), undefined, readsAsWorkerOnly(user));
}

/** 홈(오늘) 할일 구독. `onError`는 구독이 거부·실패했을 때 — 화면이 로딩을 풀고 안내하게 한다. */
export function subscribeTodosByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (todos: Todo[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  if (!user || isCoachOnlyUser(user)) {
    cb([]);
    return () => {};
  }
  if (clientScope !== null) {
    return subscribeTodosForClients(startDate, endDate, clientScope, cb, canReadCenterWideTodos(user), onError, readsAsWorkerOnly(user));
  }
  return subscribeTodosByDateRange(startDate, endDate, cb, onError);
}

function canReadCenterWideTodos(user: AppUser): boolean {
  return hasAnyRole(user, ["admin", "staff"]); // 센터 공통(clientId=null) 할일 조회
}

/**
 * @param workerVisibleOnly 지원인력(관리자·사회복지사를 겸하지 않은)이면 참 — `visibleToWorkers == true`인 할 일만
 *   묻는다(B5-013). rules의 worker 분기가 그 값을 보므로 조건 없이 물으면 담당 대상자에 사회복지사 전용 할 일이
 *   한 건만 있어도 **쿼리 전체가 거부된다**(rules는 필터가 아니라 거부기다). 복합 인덱스
 *   `todos (clientId, visibleToWorkers, date)`가 필요하다.
 */
function subscribeTodosForClients(
  startDate: string,
  endDate: string,
  clientIds: string[],
  cb: (todos: Todo[]) => void,
  includeCenterWideTodos = false,
  onError?: (error: unknown) => void,
  workerVisibleOnly = false,
): Unsubscribe {
  // 대상자가 없고 센터 공통도 못 읽으면 걸 쿼리가 없다 — 리스너 없이 빈 목록(subscribeInChunks).
  return subscribeInChunks({
    label: "todos.byClients",
    values: clientIds,
    chunkQuery: (ids) => query(
      collection(db, COLLECTIONS.TODOS),
      where("clientId", "in", ids),
      ...(workerVisibleOnly ? [where("visibleToWorkers", "==", true)] : []),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date")
    ),
    extraQueries: includeCenterWideTodos
      ? [query(
          collection(db, COLLECTIONS.TODOS),
          where("clientId", "==", null),
          where("date", ">=", startDate),
          where("date", "<=", endDate),
          orderBy("date")
        )]
      : [],
    toRow: (d) => ({ id: d.id, ...d.data() } as Todo),
    arrange: sortTodos,
    onRows: cb,
    onError: (err) => {
      notifySubscriptionError("subscribeTodos", err);
      onError?.(err);
    },
  });
}

function subscribeTodosByDateRange(
  startDate: string,
  endDate: string,
  cb: (todos: Todo[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.TODOS),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date")
  );
  return listenMetered("todos.dateRange", q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
  }, (err) => {
    notifySubscriptionError("subscribeTodosByDateRange", err);
    onError?.(err);
  });
}

/** `ifCurrent` — 실행 취소의 전제(`todoContentKey` — 그 사이 누가 고쳤으면 409 `todo-changed-since-edit`, `domain/schedule/undoPrecondition.ts`). */
export async function saveTodo(
  data: Omit<Todo, "id" | "createdAt" | "updatedAt"> & { ifCurrent?: string },
  id?: string
): Promise<void> {
  await saveTodosBatch([{ ...data, ...(id && { id }) }]);
}

export async function saveTodosBatch(
  items: Array<Omit<Todo, "id" | "createdAt" | "updatedAt"> & { id?: string; ifCurrent?: string }>,
): Promise<void> {
  await apiSend("/api/todos", { method: "POST", json: { items }, fallback: "Failed to save todos" });
}

export async function deleteTodo(id: string): Promise<void> {
  await deleteTodosBatch([id]);
}

/** `onProgress`는 청크가 지워질 때마다 지운 건수(앞에서부터)를 준다 — 중간에 실패하면 그때까지가 지워진 것이다. */
export async function deleteTodosBatch(
  ids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  if (ids.length === 0) return;
  await sendBatched("/api/todos", ids, {
    method: "DELETE",
    key: "ids",
    fallback: "Failed to delete todos",
    onChunk: (_response, _chunk, sent) => onProgress?.(sent, ids.length),
  });
}

export async function toggleTodoDone(id: string, isDone: boolean): Promise<void> {
  await apiSend(`/api/todos/${id}/done`, { method: "PATCH", json: { isDone }, fallback: "Failed to update todo" });
}
