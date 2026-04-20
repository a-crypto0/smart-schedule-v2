// src/services/pattern.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Pattern } from "@/types";

export function subscribePatterns(cb: (patterns: Pattern[]) => void): Unsubscribe {
  return onSnapshot(collection(db, COLLECTIONS.PATTERNS), (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern)));
  });
}

export function subscribeActivePatterns(cb: (patterns: Pattern[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.PATTERNS), where("isActive", "==", true));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern)));
  });
}

export async function savePattern(
  data: Omit<Pattern, "id" | "createdAt">,
  id?: string
): Promise<void> {
  if (id) {
    await updateDoc(doc(db, COLLECTIONS.PATTERNS, id), { ...data });
  } else {
    await addDoc(collection(db, COLLECTIONS.PATTERNS), {
      ...data,
      createdAt: new Date().toISOString(),
    });
  }
}

export async function togglePatternActive(id: string, isActive: boolean): Promise<void> {
  await updateDoc(doc(db, COLLECTIONS.PATTERNS, id), { isActive });
}

export async function deletePattern(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.PATTERNS, id));
}
