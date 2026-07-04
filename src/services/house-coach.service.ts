// src/services/house-coach.service.ts
import {
  collection,
  onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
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
  }, (err) => console.error("subscribeHouseCoachShifts:", err));
}

export async function saveHouseCoachShift(
  data: Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  await saveHouseCoachShiftsBatch([{ ...data, ...(id && { id }) }]);
}

export async function deleteHouseCoachShift(id: string): Promise<void> {
  await deleteHouseCoachShiftsBatch([id]);
}

export async function saveHouseCoachShiftsBatch(
  items: Array<Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt"> & { id?: string }>,
): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/house-coach-shifts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to save house coach shifts");
  }
}

export async function deleteHouseCoachShiftsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/api/house-coach-shifts", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete house coach shifts");
    }
  }
}

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}
