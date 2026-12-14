// src/services/pattern.service.ts
import {
  collection,
  getCountFromServer,
  query, where, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { Pattern, UserRole } from "@/types";
import { apiSend, sendBatched } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { subscribeInChunks } from "./firestore-chunks";

function subscribePatternChunks(
  clientIds: string[],
  activeOnly: boolean,
  cb: (patterns: Pattern[]) => void,
): Unsubscribe {
  return subscribeInChunks({
    label: "patterns.byClients",
    values: clientIds,
    chunkQuery: (ids) => (activeOnly
      ? query(
          collection(db, COLLECTIONS.PATTERNS),
          where("clientId", "in", ids),
          where("isActive", "==", true),
        )
      : query(collection(db, COLLECTIONS.PATTERNS), where("clientId", "in", ids))),
    toRow: (d) => ({ id: d.id, ...d.data() } as Pattern),
    onRows: cb,
    onError: (err) => notifySubscriptionError("subscribePatterns", err),
  });
}

export function subscribePatterns(
  cb: (patterns: Pattern[]) => void,
  options?: { role?: UserRole; assignedClients?: string[] }
): Unsubscribe {
  if (!options || options.role === "admin") {
    return listenMetered("patterns.all",
      collection(db, COLLECTIONS.PATTERNS),
      (snap) => { cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Pattern))); },
      (err) => notifySubscriptionError("subscribePatterns", err)
    );
  }

  if (options.role === "staff" && options.assignedClients) {
    return subscribePatternChunks(options.assignedClients, false, cb);
  }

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
  return listenMetered("patterns.active", q,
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
  data: Omit<Pattern, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  await savePatternsBatch([{ ...data, ...(id && { id }) }]);
}

export async function togglePatternActive(id: string, isActive: boolean): Promise<void> {
  await apiSend(`/api/patterns/${id}/active`, { method: "PATCH", json: { isActive }, fallback: "Failed to update pattern" });
}

export async function deletePattern(id: string): Promise<void> {
  await deletePatternsBatch([id]);
}

async function savePatternsBatch(
  items: Array<Omit<Pattern, "id" | "createdAt" | "updatedAt"> & { id?: string }>,
): Promise<void> {
  await sendBatched("/api/patterns", items, { method: "POST", key: "items", fallback: "Failed to save patterns" });
}

async function deletePatternsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await sendBatched("/api/patterns", ids, { method: "DELETE", key: "ids", fallback: "Failed to delete patterns" });
}
