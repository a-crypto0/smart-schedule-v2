// src/services/house-coach.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/utils/dateHelpers";
import type { HouseCoachShift } from "@/types";

export function subscribeHouseCoachShiftsByMonth(
  year: number,
  month: number,
  cb: (shifts: HouseCoachShift[]) => void
): Unsubscribe {
  const { from, to } = getMonthRange(year, month);
  const q = query(
    collection(db, COLLECTIONS.HOUSE_COACH_SHIFTS),
    where("date", ">=", from),
    where("date", "<=", to),
    orderBy("date"),
    orderBy("startTime")
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as HouseCoachShift)));
  });
}

export async function saveHouseCoachShift(
  data: Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  const now = new Date().toISOString();
  if (id) {
    await updateDoc(doc(db, COLLECTIONS.HOUSE_COACH_SHIFTS, id), { ...data, updatedAt: now });
  } else {
    await addDoc(collection(db, COLLECTIONS.HOUSE_COACH_SHIFTS), {
      ...data, createdAt: now, updatedAt: now,
    });
  }
}

export async function deleteHouseCoachShift(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.HOUSE_COACH_SHIFTS, id));
}
