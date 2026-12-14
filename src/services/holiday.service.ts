// src/services/holiday.service.ts
import {
  collection,
  Unsubscribe, query, where, documentId,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { Holiday } from "@/types";
import {
  HOLIDAY_INDEX_COLLECTION,
  holidayIndexToHolidays,
  holidayIndexYearId,
  isCompleteHolidayIndex,
} from "@/domain/shared/holidayIndex";
import { requestDerivedDocRebuild } from "./directory.service";
import { apiJson, apiSend, authedFetch, getRequiredIdToken, sendBatched } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

/**
 * 공휴일 API 키가 저장돼 있는지만 서버에 묻는다(B5-027). 키 원문은 브라우저로 오지 않는다 — `settings/apiConfig`는
 * rules가 브라우저 읽기를 막고, 월별 조회(`GET /api/holidays`)가 서버에서 키를 실어 보낸다.
 */
export async function isHolidayApiKeyConfigured(): Promise<boolean> {
  const body = await apiJson<{ configured?: unknown }>("/api/holidays/api-key", { fallback: "Failed to read holiday API key status" });
  return body.configured === true;
}

export async function saveApiKey(key: string): Promise<void> {
  await apiSend("/api/holidays", { method: "PUT", json: { holidayApiKey: key }, fallback: "Failed to save holiday API key" });
}

export function subscribeHolidaysByYear(year: number, cb: (holidays: Holiday[]) => void): Unsubscribe {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const q = query(
    collection(db, COLLECTIONS.HOLIDAYS),
    where(documentId(), ">=", from),
    where(documentId(), "<=", to),
  );
  return listenMetered("holidays.year", q, (snap) => {
    cb(snap.docs.map((d) => ({ date: d.id, ...d.data() } as Holiday)));
  }, (err) => notifySubscriptionError("subscribeHolidaysByYear", err));
}

/**
 * 연 경계(전년도 12/31 야간, 이월 계산)를 위해 필요한 범위만 구독한다.
 * 공휴일 전체 컬렉션 구독은 운영 연차가 쌓일수록 선형으로 늘어나므로 범위 쿼리로 좁혔다.
 */
function subscribeHolidaysForYearRange(
  fromYear: number,
  toYear: number,
  cb: (holidays: Holiday[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.HOLIDAYS),
    where(documentId(), ">=", `${fromYear}-01-01`),
    where(documentId(), "<=", `${toYear}-12-31`),
  );
  return listenMetered("holidays.range", q, (snap) => {
    cb(snap.docs.map((d) => ({ date: d.id, ...d.data() } as Holiday)));
  }, (err) => notifySubscriptionError("subscribeHolidaysForYearRange", err));
}

/**
 * 달력용 공휴일 구독 — **연 단위 색인 문서**(`holidayIndex/{YYYY}`)를 읽는다(2개년 = 2건).
 *
 * 색인이 없거나 **조각이거나**(`complete` 표시 없음 — `src/server/directory/rebuildDerivedDocs.ts`) 읽기가 실패하면
 * **원본 컬렉션 구독으로 폴백**한다 — 공휴일이 조용히 사라져 가산·패턴 적용 날짜가 틀리는 것보다
 * 조금 더 읽는 편이 낫다. 조각이면 서버에 재생성을 요청한다.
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
  const unsubscribe = listenMetered("holidayIndex.years", q, (snap) => {
    const byYear = new Map(snap.docs.map((d) => [d.id, d.data()]));
    // 없는 해뿐 아니라 **조각인 해**도 채택하지 않는다. 서버 증분 갱신은 merge라 문서를
    // 만들어버리므로, 표시가 없으면 "공휴일 1건만 담긴 조각"이라는 뜻이다.
    const incomplete = years.filter((year) => !isCompleteHolidayIndex(byYear.get(year)));
    if (incomplete.length > 0) {
      startFallback();
      // 빠진 해를 실어 보낸다 — 서버가 올해만 보면 다른 해의 폴백이 멈추지 않는다(설계 D2-03).
      requestDerivedDocRebuild({ holidayYears: incomplete.map(Number) });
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

type HolidayItem = { date: string; name: string; isManual?: boolean; isAutoAdded?: boolean };

export interface HolidayImportResult {
  /** API에서 받은 공휴일 수(자동으로 채운 근로자의날 포함). 0이면 아무것도 저장하지 않았다. */
  count: number;
  /** 실제로 새로 쓰거나 값이 바뀐 날짜 — 저장된 것과 같아 건너뛴 날짜는 빠진다. */
  changedDates: string[];
  /** 그중 없던 날짜(지운 공휴일이 다시 생긴 것 포함) — 화면이 이름과 함께 보여 확인하게 한다(설계 D4-06). */
  created: Array<{ date: string; name: string }>;
  /** 관리자가 수동으로 넣은 날이라 불러온 값으로 덮지 않은 날짜와 불러온 이름. */
  keptManual: Array<{ date: string; name: string }>;
}

interface HolidaySaveOutcome { changedDates: string[]; createdDates: string[]; keptManualDates: string[] }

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
  const allItems: HolidayItem[] = [];
  const failedMonths: number[] = [];

  for (let month = 1; month <= 12; month++) {
    try {
      const res = await authedFetch(`/api/holidays?year=${year}&month=${month}`, { token });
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
  // 수동 표시가 아니라 자동 표시다 — 수동은 '사람이 넣음' 한 뜻이고 불러오기가 덮지 않는다(설계 D4-06).
  const laborDay = `${year}-05-01`;
  if (allItems.length > 0 && !allItems.some((item) => item.date === laborDay)) {
    allItems.push({ date: laborDay, name: "근로자의날", isAutoAdded: true });
  }

  if (allItems.length === 0) return { count: 0, changedDates: [], created: [], keptManual: [] };
  const outcome = await saveHolidaysBatch(allItems, token);
  // 같은 날짜가 두 번 오면 서버처럼 뒤의 이름을 쓴다.
  const nameOf = new Map(allItems.map((item) => [item.date, item.name]));
  const named = (dates: string[]) => dates.map((date) => ({ date, name: nameOf.get(date) ?? "" }));
  return {
    count: allItems.length,
    changedDates: outcome.changedDates,
    created: named(outcome.createdDates),
    keptManual: named(outcome.keptManualDates),
  };
}

/** 수동 추가 — 같은 이름으로 이미 있으면 서버가 쓰지 않고 빈 목록을 돌려준다. */
export async function addHoliday(date: string, name: string): Promise<string[]> {
  return (await saveHolidaysBatch([{ date, name, isManual: true }])).changedDates;
}

export async function deleteHoliday(date: string): Promise<void> {
  await apiSend("/api/holidays", { method: "DELETE", json: { ids: [date] }, fallback: "Failed to delete holiday" });
}

export function buildHolidaySet(holidays: Holiday[]): Set<string> {
  return new Set(holidays.map((h) => h.date));
}

function dateList(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((date): date is string => typeof date === "string") : null;
}

async function saveHolidaysBatch(items: HolidayItem[], token?: string): Promise<HolidaySaveOutcome> {
  const outcome: HolidaySaveOutcome = { changedDates: [], createdDates: [], keptManualDates: [] };
  await sendBatched("/api/holidays", items, {
    method: "POST",
    key: "items",
    token,
    fallback: "Failed to save holidays",
    onChunk: async (response, chunk) => {
      const result = await response.json().catch(() => ({})) as Record<string, unknown>;
      // 목록이 없으면(배포 중 옛 서버) 종전처럼 전부 썼다고 본다 — "바뀐 것 없음"으로 잘못 안내하지 않는다.
      outcome.changedDates.push(...(dateList(result.changedDates) ?? chunk.map((item) => item.date)));
      outcome.createdDates.push(...(dateList(result.createdDates) ?? []));
      outcome.keptManualDates.push(...(dateList(result.keptManualDates) ?? []));
    },
  });
  return outcome;
}
