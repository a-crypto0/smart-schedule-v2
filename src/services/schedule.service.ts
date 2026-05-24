// src/services/schedule.service.ts
import {
  collection, doc, addDoc, updateDoc, deleteDoc, writeBatch,
  onSnapshot, getDocs, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/utils/dateHelpers";
import type { AppUser, Schedule } from "@/types";

export function subscribeSchedulesByMonth(
  year: number,
  month: number,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  const { from, to } = getMonthRange(year, month);
  return subscribeSchedulesByDateRange(from, to, cb);
}

export function subscribeSchedulesByMonthForUser(
  year: number,
  month: number,
  user: AppUser | null,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  const { from, to } = getMonthRange(year, month);
  if (user?.role === "worker") {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("workerId", "==", user.uid),
      where("date", ">=", from),
      where("date", "<=", to),
      orderBy("date"),
      orderBy("startTime")
    );
    return onSnapshot(q, (snap) => {
      cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
    });
  }
  return subscribeSchedulesByDateRange(from, to, cb);
}

export function subscribeSchedulesByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  if (user?.role === "worker") {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("workerId", "==", user.uid),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
      orderBy("startTime")
    );
    return onSnapshot(q, (snap) => {
      cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
    });
  }
  return subscribeSchedulesByDateRange(startDate, endDate, cb);
}

export function subscribeSchedulesByDateRange(
  startDate: string,
  endDate: string,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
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

export async function deleteSchedulesBatch(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 500) {
    const batch = writeBatch(db);
    ids.slice(i, i + 500).forEach((id) => batch.delete(doc(db, COLLECTIONS.SCHEDULES, id)));
    await batch.commit();
  }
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

export async function fetchSchedulesByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
): Promise<Schedule[]> {
  if (!user) return [];
  if (user.role === "worker") {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("workerId", "==", user.uid),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
  }
  return fetchSchedulesByDateRange(startDate, endDate);
}
