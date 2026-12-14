// src/services/unit-price.service.ts
import {
  collection, getDocs,
  query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { UnitPrice } from "@/types";
import { sendBatched } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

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
  return listenMetered("unitPrices.year", q, (snap) => {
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
  await sendBatched("/api/unit-prices", items, { method: "POST", key: "items", fallback: "Failed to save unit prices" });
}

async function deleteUnitPricesBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await sendBatched("/api/unit-prices", ids, { method: "DELETE", key: "ids", fallback: "Failed to delete unit prices" });
}
