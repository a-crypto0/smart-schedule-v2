// src/services/todo.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc, writeBatch,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/utils/dateHelpers";
import type { AppUser, Client, Todo } from "@/types";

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
  clients: Client[],
  cb: (todos: Todo[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  const { from, to } = getMonthRange(year, month);
  if (user.role === "worker") return subscribeTodosForWorker(from, to, clients, cb);
  return subscribeTodosByMonth(year, month, cb);
}

export function subscribeTodosByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clients: Client[],
  cb: (todos: Todo[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  if (user.role === "worker") return subscribeTodosForWorker(startDate, endDate, clients, cb);
  return subscribeTodosByDateRange(startDate, endDate, cb);
}

function subscribeTodosForWorker(
  startDate: string,
  endDate: string,
  clients: Client[],
  cb: (todos: Todo[]) => void,
): Unsubscribe {
  const clientIds = clients.map((c) => c.id);
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Todo[]>();
  const unsubs = chunk(clientIds, IN_QUERY_CHUNK_SIZE).map((ids, index) => {
    const q = query(
      collection(db, COLLECTIONS.TODOS),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date")
    );
    return onSnapshot(q, (snap) => {
      state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Todo)));
      cb(sortTodos([...state.values()].flat()));
    });
  });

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
