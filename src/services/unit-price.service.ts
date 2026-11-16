// src/services/unit-price.service.ts
import {
  collection, getDocs,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { UnitPrice } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";

export function subscribeUnitPricesByYear(
  year: number,
  cb: (prices: UnitPrice[]) => void
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.UNIT_PRICES),
    where("year", "==", year),
    orderBy("service"),
    orderBy("minMinutes")
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as UnitPrice)));
  }, (err) => notifySubscriptionError("subscribeUnitPrices", err));
}

/** 일회성 조회 — "전년도 복사"용 */
export async function fetchUnitPricesByYear(year: number): Promise<UnitPrice[]> {
  const q = query(
    collection(db, COLLECTIONS.UNIT_PRICES),
    where("year", "==", year),
    orderBy("service"),
    orderBy("minMinutes"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as UnitPrice));
}

export async function saveUnitPrice(
  data: Omit<UnitPrice, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  await saveUnitPricesBatch([{ ...data, ...(id && { id }) }]);
}

export async function deleteUnitPrice(id: string): Promise<void> {
  await deleteUnitPricesBatch([id]);
}

export async function saveUnitPricesBatch(
  items: Array<Omit<UnitPrice, "id" | "createdAt" | "updatedAt"> & { id?: string }>,
): Promise<void> {
  const token = await getRequiredIdToken();
  for (let i = 0; i < items.length; i += MAX_WRITE_BATCH_ITEMS) {
    const response = await fetch("/api/unit-prices", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + MAX_WRITE_BATCH_ITEMS) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to save unit prices");
    }
  }
}

export async function deleteUnitPricesBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += MAX_WRITE_BATCH_ITEMS) {
    const response = await fetch("/api/unit-prices", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + MAX_WRITE_BATCH_ITEMS) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete unit prices");
    }
  }
}
