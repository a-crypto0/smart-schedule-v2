// src/domain/shared/holidayIndex.ts
// 공휴일 **연 단위 색인 문서**의 순수 헬퍼 — 서버(쓰기)와 클라이언트(읽기)가 공유한다.
// 전원이 매 세션 똑같이 읽는 공휴일을 낱개(연 15~20건) 대신 연 1건으로 접은 파생본이다.
// 원본 `holidays`는 그대로 두고(관리 화면·감사·서버 계산), 원본 쓰기와 **같은 batch/transaction**에서 갱신한다.
// 조각·폴백은 `src/server/directory/rebuildDerivedDocs.ts` 머리 주석.
import type { Holiday, ISOTimestamp } from "@/types";

export const HOLIDAY_INDEX_COLLECTION = "holidayIndex";

/** `holidayIndex/{YYYY}` 문서 — 그 해 날짜(`YYYY-MM-DD`) → 공휴일 이름. `holidays.isManual`은 싣지 않는다. */
export interface HolidayIndexDoc {
  dates: Record<string, string>;
  /** 원본 전체로 만들었다 — 재생성만 찍는다(`DERIVED_DOC_COMPLETE_FIELD`). */
  complete?: true;
  updatedAt: ISOTimestamp;
}

/**
 * "이 문서는 원본 전체로부터 만들어졌다"는 표시. **전체 재작성만 이 필드를 찍는다.**
 *
 * ⚠️ 서버의 증분 갱신은 `set(..., { merge: true })`라 문서가 없으면 **만든다** — 표시가
 * 없으면 그건 "공휴일 1건만 담긴 조각"이라는 뜻이다. 읽는 쪽이 조각을 전체로 오해하면
 * 공휴일이 조용히 사라지고, 패턴 적용·일괄 작성이 잘못된 날에 근무를 만든다.
 * 그래서 표시가 없으면 원본 컬렉션으로 폴백한다(읽기는 늘지만 정확하다).
 */
export const DERIVED_DOC_COMPLETE_FIELD = "complete";

/** 색인 문서 id — 연도 4자리. `documentId()` 범위 쿼리로 2개년을 한 번에 읽는다. */
export function holidayIndexYearId(year: number | string): string {
  return String(year);
}

/** "YYYY-MM-DD" → 그 날짜가 속한 색인 문서 id. */
export function holidayIndexYearIdOfDate(date: string): string {
  return date.slice(0, 4);
}

/**
 * 이 색인 문서를 그대로 써도 되는가 — 원본 전체에서 만들어진 것인지.
 * 증분 갱신으로만 생긴 조각 문서(`complete` 없음)는 여기서 걸러진다.
 */
export function isCompleteHolidayIndex(data: Record<string, unknown> | undefined): boolean {
  return data?.complete === true;
}

/**
 * 재생성 요청이 완전성을 봐 달라고 실어 보낼 수 있는 해(설계 D2-03 — 실행 목록 E8).
 * 달력은 보는 해와 그 앞해를 읽으므로(`useCalendarData`) 올해만 보면 다른 해의 폴백이 영원히 이어진다.
 * 인증된 누구나 부르는 경로라 색인 문서를 마구 만들지 못하게 개수와 범위를 묶는다.
 */
export const MAX_REBUILD_HOLIDAY_YEARS = 4;
export const REBUILD_HOLIDAY_YEAR_SPAN = 10;

/**
 * `?holidayYears=2025,2026` → 해 목록(중복 제거·정렬). 비었으면 []. 형식·개수·범위(올해 ± `REBUILD_HOLIDAY_YEAR_SPAN`)가
 * 틀리면 null — 라우트가 400으로 돌려준다.
 */
export function parseRebuildHolidayYears(raw: string | null, currentYear: number): number[] | null {
  if (raw === null || raw === "") return [];
  const parts = raw.split(",");
  if (parts.length > MAX_REBUILD_HOLIDAY_YEARS || parts.some((part) => !/^\d{4}$/.test(part))) return null;
  const years = [...new Set(parts.map(Number))].sort((a, b) => a - b);
  return years.every((year) => Math.abs(year - currentYear) <= REBUILD_HOLIDAY_YEAR_SPAN) ? years : null;
}

/** 색인 문서 하나를 달력이 쓰는 Holiday 목록으로 편다. */
export function holidayIndexToHolidays(data: { dates?: unknown } | undefined): Holiday[] {
  const dates = data?.dates;
  if (!dates || typeof dates !== "object") return [];
  return Object.entries(dates as Record<string, unknown>)
    .filter(([, name]) => typeof name === "string")
    .map(([date, name]) => ({ date, name: name as string }));
}

/** 원본 문서 목록 → 색인 문서의 `dates` 맵. 재구축(`server/directory/rebuildDerivedDocs`)이 쓴다. */
export function buildHolidayIndexDates(
  holidays: Array<{ date: string; name: string }>,
): Record<string, string> {
  const dates: Record<string, string> = {};
  for (const holiday of holidays) dates[holiday.date] = holiday.name;
  return dates;
}
