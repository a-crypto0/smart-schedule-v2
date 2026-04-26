// src/services/pattern.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, Unsubscribe, and,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Pattern, UserRole } from "@/types";

export function subscribePatterns(
  cb: (patterns: Pattern[]) => void,
  options?: { role?: UserRole; assignedClients?: string[] }
): Unsubscribe {
  // admin이거나 옵션이 없으면 모든 패턴 반환
  if (!options || options.role === "admin") {
    return onSnapshot(
      collection(db, COLLECTIONS.PATTERNS),
      (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern))); },
      (err) => console.error("subscribePatterns:", err)
    );
  }

  // staff인 경우 assignedClients의 패턴만 반환
  if (options.role === "staff" && options.assignedClients && options.assignedClients.length > 0) {
    return onSnapshot(
      query(
        collection(db, COLLECTIONS.PATTERNS),
        where("clientId", "in", options.assignedClients)
      ),
      (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern))); },
      (err) => console.error("subscribePatterns:", err)
    );
  }

  // 그 외의 경우 빈 배열 반환
  cb([]);
  return () => {};
}

export function subscribeActivePatterns(cb: (patterns: Pattern[]) => void): Unsubscribe {
  const q = query(collection(db, COLLECTIONS.PATTERNS), where("isActive", "==", true));
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern))); },
    (err) => console.error("subscribeActivePatterns:", err)
  );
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
