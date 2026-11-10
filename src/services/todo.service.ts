// src/services/todo.service.ts
import {
  collection,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
// 주거코치는 할일을 보지 않는다(센터 공통 포함) — 근무표 열람 전용 역할이다.
import { hasAnyRole, isCoachOnlyUser, readsAsWorkerOnly } from "@/domain/access/roles";
import type { AppUser, Todo } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

const IN_QUERY_CHUNK_SIZE = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function sortTodos(todos: Todo[]): Todo[] {
  return [...todos].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return (a.startTime ?? "").localeCompare(b.startTime ?? "");
  });
}

export function subscribeTodosByMonth(
  year: number,
  month: number,
  cb: (todos: Todo[]) => void
): Unsubscribe {
  const { from, to } = getMonthRange(year, month);
  return subscribeTodosByDateRange(from, to, cb);
}

export function subscribeTodosByMonthForUser(
  year: number,
  month: number,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (todos: Todo[]) => void
): Unsubscribe {
  if (!user || isCoachOnlyUser(user)) {
    cb([]);
    return () => {};
  }
  const { from, to } = getMonthRange(year, month);
  if (clientScope !== null) {
    return subscribeTodosForClients(from, to, clientScope, cb, canReadCenterWideTodos(user), undefined, readsAsWorkerOnly(user));
  }
  return subscribeTodosByMonth(year, month, cb);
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
  if (clientIds.length === 0 && !includeCenterWideTodos) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Todo[]>();
  const unsubs = chunk(clientIds, IN_QUERY_CHUNK_SIZE).map((ids, index) => {
    const q = query(
      collection(db, COLLECTIONS.TODOS),
      where("clientId", "in", ids),
      ...(workerVisibleOnly ? [where("visibleToWorkers", "==", true)] : []),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date")
    );
    return onSnapshot(q, (snap) => {
      state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
      cb(sortTodos([...state.values()].flat()));
    }, (err) => {
      notifySubscriptionError("subscribeTodos", err);
      onError?.(err);
    });
  });

  if (includeCenterWideTodos) {
    const q = query(
      collection(db, COLLECTIONS.TODOS),
      where("clientId", "==", null),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date")
    );
    unsubs.push(onSnapshot(q, (snap) => {
      state.set(-1, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
      cb(sortTodos([...state.values()].flat()));
    }, (err) => {
      notifySubscriptionError("subscribeTodos", err);
      onError?.(err);
    }));
  }

  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribeTodosByDateRange(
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
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
  }, (err) => {
    notifySubscriptionError("subscribeTodosByDateRange", err);
    onError?.(err);
  });
}

export async function saveTodo(
  data: Omit<Todo, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  await saveTodosBatch([{ ...data, ...(id && { id }) }]);
}

export async function saveTodosBatch(
  items: Array<Omit<Todo, "id" | "createdAt" | "updatedAt"> & { id?: string }>,
): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/todos", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to save todos");
  }
}

export async function deleteTodo(id: string): Promise<void> {
  await deleteTodosBatch([id]);
}

export async function deleteTodosBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/api/todos", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete todos");
    }
  }
}

export async function toggleTodoDone(id: string, isDone: boolean): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch(`/api/todos/${id}/done`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ isDone }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to update todo");
  }
}
