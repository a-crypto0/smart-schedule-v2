// src/services/holiday.service.ts
import {
  collection, doc, getDoc,
  onSnapshot, Unsubscribe, query, where, documentId,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { Holiday } from "@/types";
import {
  HOLIDAY_INDEX_COLLECTION,
  holidayIndexToHolidays,
  holidayIndexYearId,
  isCompleteHolidayIndex,
} from "@/domain/shared/holidayIndex";
import { requestDerivedDocRebuild } from "./directory.service";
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

/**
 * 달력용 공휴일 구독 — **연 단위 색인 문서**를 읽는다(2개년 = 2건).
 *
 * 공휴일은 전 사용자에게 내용이 같은 참조 데이터인데 낱개 문서로 읽으면 연 15~20건 × 2년이
 * 사용자 수만큼 곱해진다. 색인은 `/api/holidays` 쓰기와 같은 커밋에서 갱신되는 파생본이다.
 *
 * 색인이 아직 없거나 **조각이거나**(증분 갱신이 merge로 만들어낸 부분 문서) 읽기가 실패하면
 * **원본 컬렉션 구독으로 폴백**한다 — 공휴일이 조용히 사라져 가산·패턴 적용 날짜가 틀리는 것보다
 * 조금 더 읽는 편이 낫다. 조각인 경우에는 서버에 재생성을 요청해 다음부터 싸지게 만든다.
 */
export function subscribeCalendarHolidays(
  fromYear: number,
  toYear: number,
  cb: (holidays: Holiday[]) => void,
): Unsubscribe {
  const years: string[] = [];
  for (let year = fromYear; year <= toYear; year += 1) years.push(holidayIndexYearId(year));

  let fallback: Unsubscribe | null = null;
  const startFallback = () => {
    fallback ??= subscribeHolidaysForYearRange(fromYear, toYear, cb);
  };
  const stopFallback = () => {
    fallback?.();
    fallback = null;
  };

  const q = query(
    collection(db, HOLIDAY_INDEX_COLLECTION),
    where(documentId(), ">=", years[0]),
    where(documentId(), "<=", years[years.length - 1]),
  );
  const unsubscribe = onSnapshot(q, (snap) => {
    const byYear = new Map(snap.docs.map((d) => [d.id, d.data()]));
    // 없는 해뿐 아니라 **조각인 해**도 채택하지 않는다. 서버 증분 갱신은 merge라 문서를
    // 만들어버리므로, 표시가 없으면 "공휴일 1건만 담긴 조각"이라는 뜻이다.
    if (years.some((year) => !isCompleteHolidayIndex(byYear.get(year)))) {
      startFallback();
      requestDerivedDocRebuild();
      return;
    }
    stopFallback();
    cb(years.flatMap((year) => holidayIndexToHolidays(byYear.get(year))));
  }, (err) => {
    // ⚠️ 여기서는 재생성을 요청하지 않는다 — rules 미배포/오프라인은 재생성으로 고쳐지지 않는다.
    notifySubscriptionError("subscribeCalendarHolidays", err);
    startFallback();
  });

  return () => {
    unsubscribe();
    stopFallback();
  };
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
