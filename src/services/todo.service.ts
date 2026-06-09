// src/services/todo.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc, writeBatch,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/utils/dateHelpers";
import type { AppUser, Todo } from "@/types";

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
  if (!user) {
    cb([]);
    return () => {};
  }
  const { from, to } = getMonthRange(year, month);
  // worker 외 역할(admin/staff/coach)은 센터 공통 할일(clientId=null)도 조회
  if (clientScope !== null) return subscribeTodosForClients(from, to, clientScope, cb, user.role !== "worker");
  return subscribeTodosByMonth(year, month, cb);
}

export function subscribeTodosByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (todos: Todo[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  if (clientScope !== null) return subscribeTodosForClients(startDate, endDate, clientScope, cb, user.role !== "worker");
  return subscribeTodosByDateRange(startDate, endDate, cb);
}

/**
 * 지정한 대상자들의 할일을 구독한다.
 * includeCenter=true이면 센터 공통 할일(clientId=null)도 함께 구독한다.
 * (clientId=null + date 범위 쿼리는 기존 todos (clientId, date) 복합 인덱스를 사용)
 */
function subscribeTodosForClients(
  startDate: string,
  endDate: string,
  clientIds: string[],
  cb: (todos: Todo[]) => void,
  includeCenter = false,
): Unsubscribe {
  if (clientIds.length === 0 && !includeCenter) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Todo[]>();
  const emit = () => cb(sortTodos([...state.values()].flat()));
  const unsubs: Unsubscribe[] = [];

  chunk(clientIds, IN_QUERY_CHUNK_SIZE).forEach((ids, index) => {
    const q = query(
      collection(db, COLLECTIONS.TODOS),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date")
    );
    unsubs.push(onSnapshot(q, (snap) => {
      state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
      emit();
    }));
  });

  if (includeCenter) {
    // 센터 공통 할일 (clientId === null) — 별도 슬롯(-1)에 저장
    const q = query(
      collection(db, COLLECTIONS.TODOS),
      where("clientId", "==", null),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date")
    );
    unsubs.push(onSnapshot(q, (snap) => {
      state.set(-1, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
      emit();
    }));
  }

  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribeTodosByDateRange(
  startDate: string,
  endDate: string,
  cb: (todos: Todo[]) => void
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.TODOS),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date")
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
  });
}

export async function saveTodo(
  data: Omit<Todo, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  const now = new Date().toISOString();
  if (id) {
    await updateDoc(doc(db, COLLECTIONS.TODOS, id), { ...data, updatedAt: now });
  } else {
    await addDoc(collection(db, COLLECTIONS.TODOS), {
      ...data,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export async function deleteTodo(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.TODOS, id));
}

export async function deleteTodosBatch(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 500) {
    const batch = writeBatch(db);
    ids.slice(i, i + 500).forEach((id) => batch.delete(doc(db, COLLECTIONS.TODOS, id)));
    await batch.commit();
  }
}

export async function toggleTodoDone(id: string, isDone: boolean): Promise<void> {
  await updateDoc(doc(db, COLLECTIONS.TODOS, id), {
    isDone,
    updatedAt: new Date().toISOString(),
  });
}
