// src/services/holiday.service.ts
import {
  collection, doc, getDoc,
  onSnapshot, Unsubscribe, query, where, documentId,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Holiday } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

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
  }, (err) => notifySubscriptionError("subscribeHolidays", err));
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
  }, (err) => notifySubscriptionError("subscribeHolidaysByYear", err));
}

/**
 * 연 경계(전년도 12/31 야간, 이월 계산)를 위해 필요한 범위만 구독한다.
 * 공휴일 전체 컬렉션 구독은 운영 연차가 쌓일수록 선형으로 늘어나므로 범위 쿼리로 좁혔다.
 */
export function subscribeHolidaysForYearRange(
  fromYear: number,
  toYear: number,
  cb: (holidays: Holiday[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.HOLIDAYS),
    where(documentId(), ">=", `${fromYear}-01-01`),
    where(documentId(), "<=", `${toYear}-12-31`),
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ date: d.id, ...d.data() } as Holiday)));
  }, (err) => notifySubscriptionError("subscribeHolidaysForYearRange", err));
}

export async function fetchAndSaveHolidays(year: number): Promise<number> {
  const token = await getRequiredIdToken();
  const allItems: { date: string; name: string; isManual?: boolean }[] = [];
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

  // 근로자의날(5/1)은 관공서 공휴일이 아니라 정부 API에 없지만, 근로기준법상
  // 유급휴일이라 주거코치 휴일근로·유급휴일수당 계산에 필요해 자동으로 채운다.
  const laborDay = `${year}-05-01`;
  if (allItems.length > 0 && !allItems.some((item) => item.date === laborDay)) {
    allItems.push({ date: laborDay, name: "근로자의날", isManual: true });
    total += 1;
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
