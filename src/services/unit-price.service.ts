// src/services/unit-price.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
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
  });
}

export async function saveUnitPrice(
  data: Omit<UnitPrice, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  const now = new Date().toISOString();
  if (id) {
    await updateDoc(doc(db, COLLECTIONS.UNIT_PRICES, id), { ...data, updatedAt: now });
  } else {
    await addDoc(collection(db, COLLECTIONS.UNIT_PRICES), {
      ...data,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export async function deleteUnitPrice(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.UNIT_PRICES, id));
}
