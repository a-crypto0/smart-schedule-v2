// src/services/pattern.service.ts
import {
  collection,
  getCountFromServer,
  onSnapshot, query, where, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Pattern, UserRole } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

const IN_QUERY_CHUNK_SIZE = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function subscribePatternChunks(
  clientIds: string[],
  activeOnly: boolean,
  cb: (patterns: Pattern[]) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Pattern[]>();
  const unsubs = chunk(clientIds, IN_QUERY_CHUNK_SIZE).map((ids, index) => {
    const q = activeOnly
      ? query(
          collection(db, COLLECTIONS.PATTERNS),
          where("clientId", "in", ids),
          where("isActive", "==", true),
        )
      : query(collection(db, COLLECTIONS.PATTERNS), where("clientId", "in", ids));
    return onSnapshot(
      q,
      (snap) => {
        state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern)));
        cb([...state.values()].flat());
      },
      (err) => notifySubscriptionError("subscribePatterns", err),
    );
  });
  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribePatterns(
  cb: (patterns: Pattern[]) => void,
  options?: { role?: UserRole; assignedClients?: string[] }
): Unsubscribe {
  // admin이거나 옵션이 없으면 모든 패턴 반환
  if (!options || options.role === "admin") {
    return onSnapshot(
      collection(db, COLLECTIONS.PATTERNS),
      (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern))); },
      (err) => notifySubscriptionError("subscribePatterns", err)
    );
  }

  // staff인 경우 assignedClients의 패턴만 반환
  if (options.role === "staff" && options.assignedClients) {
    return subscribePatternChunks(options.assignedClients, false, cb);
  }

  // 그 외의 경우 빈 배열 반환
  cb([]);
  return () => {};
}

export function subscribeActivePatterns(
  cb: (patterns: Pattern[]) => void,
  options?: { role?: UserRole; assignedClients?: string[] },
): Unsubscribe {
  if (options?.role === "staff" && options.assignedClients) {
    return subscribePatternChunks(options.assignedClients, true, cb);
  }
  const q = query(collection(db, COLLECTIONS.PATTERNS), where("isActive", "==", true));
  return onSnapshot(q,
    (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern))); },
    (err) => notifySubscriptionError("subscribeActivePatterns", err)
  );
}

/**
 * 패턴 수(전체·활성)만 센다 — **문서를 읽지 않는다**.
 * 개요 카드가 숫자 2개를 위해 patterns 전체를 구독하던 것을 집계 쿼리로 바꾼 것이다.
 * (집계는 결과 1,000건당 1회 읽기로 과금된다.)
 */
export async function countPatterns(): Promise<{ total: number; active: number }> {
  const patterns = collection(db, COLLECTIONS.PATTERNS);
  const [total, active] = await Promise.all([
    getCountFromServer(patterns),
    getCountFromServer(query(patterns, where("isActive", "==", true))),
  ]);
  return { total: total.data().count, active: active.data().count };
}

export async function savePattern(
  data: Omit<Pattern, "id" | "createdAt">,
  id?: string
): Promise<void> {
  await savePatternsBatch([{ ...data, ...(id && { id }) }]);
}

export async function togglePatternActive(id: string, isActive: boolean): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch(`/api/patterns/${id}/active`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ isActive }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to update pattern");
  }
}

export async function deletePattern(id: string): Promise<void> {
  await deletePatternsBatch([id]);
}

export async function savePatternsBatch(
  items: Array<Omit<Pattern, "id" | "createdAt"> & { id?: string }>,
): Promise<void> {
  const token = await getRequiredIdToken();
  for (let i = 0; i < items.length; i += 200) {
    const response = await fetch("/api/patterns", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to save patterns");
    }
  }
}

export async function deletePatternsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/api/patterns", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete patterns");
    }
  }
}
