// src/services/holiday.service.ts
import {
  collection, doc, getDoc,
  onSnapshot, Unsubscribe, query, where, documentId,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Holiday } from "@/types";

export async function getApiKey(): Promise<string> {
  const snap = await getDoc(doc(db, COLLECTIONS.SETTINGS, "apiConfig"));
  return snap.exists() ? (snap.data().holidayApiKey ?? "") : "";
}

export async function saveApiKey(key: string): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/holidays", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ holidayApiKey: key }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to save holiday API key");
  }
}

export function subscribeHolidays(cb: (holidays: Holiday[]) => void): Unsubscribe {
  return onSnapshot(collection(db, COLLECTIONS.HOLIDAYS), (snap) => {
    cb(snap.docs.map((d) => ({ date: d.id, ...d.data() } as Holiday)));
  }, (err) => console.error("subscribeHolidays:", err));
}

export function subscribeHolidaysByYear(year: number, cb: (holidays: Holiday[]) => void): Unsubscribe {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const q = query(
    collection(db, COLLECTIONS.HOLIDAYS),
    where(documentId(), ">=", from),
    where(documentId(), "<=", to),
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ date: d.id, ...d.data() } as Holiday)));
  }, (err) => console.error("subscribeHolidaysByYear:", err));
}

export async function fetchAndSaveHolidays(year: number): Promise<number> {
  const token = await getRequiredIdToken();
  const allItems: { date: string; name: string }[] = [];
  let total = 0;

  for (let month = 1; month <= 12; month++) {
    const res = await fetch(`/api/holidays?year=${year}&month=${month}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) continue;
    const items: { date: string; name: string }[] = await res.json();
    allItems.push(...items);
    total += items.length;
  }

  if (allItems.length > 0) {
    await saveHolidaysBatch(allItems, token);
  }
  return total;
}

export async function addHoliday(date: string, name: string): Promise<void> {
  await saveHolidaysBatch([{ date, name, isManual: true }]);
}

export async function deleteHoliday(date: string): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/holidays", {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ ids: [date] }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to delete holiday");
  }
}

export function buildHolidaySet(holidays: Holiday[]): Set<string> {
  return new Set(holidays.map((h) => h.date));
}

async function saveHolidaysBatch(
  items: Array<{ date: string; name: string; isManual?: boolean }>,
  token?: string,
): Promise<void> {
  const idToken = token ?? await getRequiredIdToken();
  for (let i = 0; i < items.length; i += 200) {
    const response = await fetch("/api/holidays", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to save holidays");
    }
  }
}

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}
