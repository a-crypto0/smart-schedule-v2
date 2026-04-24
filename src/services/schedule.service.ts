// src/services/schedule.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  onSnapshot, getDocs, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Schedule } from "@/types";

export function subscribeSchedulesByMonth(
  year: number,
  month: number,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to = `${year}-${String(month).padStart(2, "0")}-31`;
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("date", ">=", from),
    where("date", "<=", to),
    orderBy("date"),
    orderBy("startTime")
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
  });
}

export async function saveSchedule(
  data: Omit<Schedule, "id" | "createdAt" | "updatedAt">,
  id?: string
): Promise<void> {
  const now = new Date().toISOString();
  if (id) {
    await updateDoc(doc(db, COLLECTIONS.SCHEDULES, id), { ...data, updatedAt: now });
  } else {
    await addDoc(collection(db, COLLECTIONS.SCHEDULES), {
      ...data,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export async function deleteSchedule(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.SCHEDULES, id));
}

/** 날짜 범위 일회성 조회 — 이월 계산용 */
export async function fetchSchedulesByDateRange(
  startDate: string,
  endDate: string,
): Promise<Schedule[]> {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
}
