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
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";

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

/** 불러오기에서 실패한 달이 있어 **아무것도 저장하지 않았다** — 화면이 실패한 달을 보여 준다. */
export class HolidayImportError extends Error {
  constructor(readonly year: number, readonly failedMonths: number[]) {
    super(`holiday-import-failed:${year}:${failedMonths.join(",")}`);
    this.name = "HolidayImportError";
  }
}

export interface HolidayImportResult {
  /** API에서 받은 공휴일 수(자동으로 채운 근로자의날 포함). 0이면 아무것도 저장하지 않았다. */
  count: number;
  /** 실제로 새로 쓰거나 값이 바뀐 날짜 — 저장된 것과 같아 건너뛴 날짜는 빠진다. */
  changedDates: string[];
}

/**
 * 한 해 공휴일을 월별로 받아 **12개월이 모두 성공할 때만** 저장한다.
 *
 * 예전에는 실패한 달을 `continue`로 건너뛰고 받은 것만 저장한 뒤 성공 건수를 돌려줘, 몇 달이 빠져도
 * "○건을 가져왔습니다", 키가 틀려 12개월이 다 실패해도 "0건을 가져왔습니다"가 떴다(A4-002).
 * 빠진 달의 공휴일은 공휴일 없는 날로 가산이 계산된다.
 *
 * 일부라도 저장하지 않는 이유: 저장할 때마다 공휴일 게이트가 올라 현황 이월·급여 캐시가 식으므로
 * 부분 저장 뒤 재시도는 그 비용을 두 번 치른다. 반대로 전부 다시 보내는 재시도는 서버가 값이 같은
 * 날짜를 건너뛰어(B4-004) 쓰기가 없다. 키 오류는 어차피 12개월이 함께 실패한다.
 */
export async function fetchAndSaveHolidays(year: number): Promise<HolidayImportResult> {
  const token = await getRequiredIdToken();
  const allItems: { date: string; name: string; isManual?: boolean }[] = [];
  const failedMonths: number[] = [];

  for (let month = 1; month <= 12; month++) {
    try {
      const res = await fetch(`/api/holidays?year=${year}&month=${month}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        failedMonths.push(month);
        continue;
      }
      const items: { date: string; name: string }[] = await res.json();
      allItems.push(...items);
    } catch {
      // 네트워크 끊김·본문 해석 실패도 그 달의 실패다 — 한 달 때문에 나머지 달의 결과를 버리지 않고
      // 끝까지 받아 어느 달이 실패했는지 모두 알린다.
      failedMonths.push(month);
    }
  }

  if (failedMonths.length > 0) throw new HolidayImportError(year, failedMonths);

  // 근로자의날(5/1)은 관공서 공휴일이 아니라 정부 API에 없지만, 근로기준법상
  // 유급휴일이라 주거코치 휴일근로·유급휴일수당 계산에 필요해 자동으로 채운다.
  const laborDay = `${year}-05-01`;
  if (allItems.length > 0 && !allItems.some((item) => item.date === laborDay)) {
    allItems.push({ date: laborDay, name: "근로자의날", isManual: true });
  }

  if (allItems.length === 0) return { count: 0, changedDates: [] };
  const changedDates = await saveHolidaysBatch(allItems, token);
  return { count: allItems.length, changedDates };
}

/** 수동 추가 — 같은 이름으로 이미 있으면 서버가 쓰지 않고 빈 목록을 돌려준다. */
export async function addHoliday(date: string, name: string): Promise<string[]> {
  return saveHolidaysBatch([{ date, name, isManual: true }]);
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
): Promise<string[]> {
  const idToken = token ?? await getRequiredIdToken();
  const changedDates: string[] = [];
  for (let i = 0; i < items.length; i += MAX_WRITE_BATCH_ITEMS) {
    const chunk = items.slice(i, i + MAX_WRITE_BATCH_ITEMS);
    const response = await fetch("/api/holidays", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ items: chunk }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to save holidays");
    }
    const result = await response.json().catch(() => ({})) as { changedDates?: unknown };
    // 목록이 없으면(배포 중 옛 서버) 종전처럼 전부 썼다고 본다 — "바뀐 것 없음"으로 잘못 안내하지 않는다.
    changedDates.push(...(Array.isArray(result.changedDates)
      ? result.changedDates.filter((date): date is string => typeof date === "string")
      : chunk.map((item) => item.date)));
  }
  return changedDates;
}
