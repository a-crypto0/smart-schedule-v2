// src/domain/shared/holidayIndex.ts
// 공휴일 **연 단위 색인 문서**의 순수 헬퍼 — 서버(쓰기)와 클라이언트(읽기)가 공유한다.
//
// 왜 만들었나: 공휴일은 전 사용자에게 **내용이 똑같은** 참조 데이터인데, 달력이 2개년
// 범위 쿼리로 문서를 낱개(연 15~20건 × 2년)로 읽었다. 지원인력 150명이 하루 한 번씩만
// 열어도 수천 건이다 — 무료 한도에서 순수한 낭비다. 연 1건으로 접으면 2건이 된다.
//
// 원본 `holidays` 컬렉션은 그대로 둔다(관리 화면·감사·서버 계산이 쓴다). 이 문서는
// 원본 쓰기와 **같은 batch/transaction**에서 갱신되는 파생본이라 따로 어긋나지 않는다.
import type { Holiday } from "@/types";

export const HOLIDAY_INDEX_COLLECTION = "holidayIndex";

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
