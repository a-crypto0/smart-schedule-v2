// src/services/todo.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc, writeBatch,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Todo } from "@/types";

export function subscribeTodosByMonth(
  year: number,
  month: number,
  cb: (todos: Todo[]) => void
): Unsubscribe {
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to = `${year}-${String(month).padStart(2, "0")}-31`;
  const q = query(
    collection(db, COLLECTIONS.TODOS),
    where("date", ">=", from),
    where("date", "<=", to),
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
