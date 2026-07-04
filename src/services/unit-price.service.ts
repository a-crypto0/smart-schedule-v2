// src/services/unit-price.service.ts
import {
  collection,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { UnitPrice } from "@/types";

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
  }, (err) => console.error("subscribeUnitPrices:", err));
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
  for (let i = 0; i < items.length; i += 200) {
    const response = await fetch("/api/unit-prices", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + 200) }),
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
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/api/unit-prices", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete unit prices");
    }
  }
}

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}
