// src/services/holiday.service.ts
import {
  collection, doc, setDoc, deleteDoc, getDoc,
  onSnapshot, Unsubscribe, writeBatch, query, where, documentId,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Holiday } from "@/types";

export async function getApiKey(): Promise<string> {
  const snap = await getDoc(doc(db, COLLECTIONS.SETTINGS, "apiConfig"));
  return snap.exists() ? (snap.data().holidayApiKey ?? "") : "";
}

export async function saveApiKey(key: string): Promise<void> {
  await setDoc(doc(db, COLLECTIONS.SETTINGS, "apiConfig"), { holidayApiKey: key });
}

export function subscribeHolidays(cb: (holidays: Holiday[]) => void): Unsubscribe {
  return onSnapshot(collection(db, COLLECTIONS.HOLIDAYS), (snap) => {
    cb(snap.docs.map((d) => ({ date: d.id, ...d.data() } as Holiday)));
  });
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
  });
}

export async function fetchAndSaveHolidays(year: number, apiKey: string): Promise<number> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("User not authenticated");

  const batch = writeBatch(db);
  let total = 0;

  for (let month = 1; month <= 12; month++) {
    // API 키는 쿼리스트링이 아닌 본문으로 전송 (로그/히스토리 노출 방지)
    const res = await fetch("/api/holidays", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ year, month, apiKey }),
    });
    if (!res.ok) continue;
    const items: { date: string; name: string }[] = await res.json();
    for (const item of items) {
      batch.set(doc(db, COLLECTIONS.HOLIDAYS, item.date), { name: item.name });
      total++;
    }
  }

  await batch.commit();
  return total;
}

export async function addHoliday(date: string, name: string): Promise<void> {
  await setDoc(doc(db, COLLECTIONS.HOLIDAYS, date), { name, isManual: true });
}

export async function deleteHoliday(date: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.HOLIDAYS, date));
}

export function buildHolidaySet(holidays: Holiday[]): Set<string> {
  return new Set(holidays.map((h) => h.date));
}
