// src/domain/shared/dateHelpers.ts
// 날짜 계산 순수 헬퍼 (프레임워크·Firebase 무관).

/** 월·일을 "07"처럼 두 자리로 — 날짜 문자열을 만드는 곳이면 어디서나 쓴다. */
export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** 그 달의 날 수(28~31). month는 1~12. */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** 월의 첫날(from)과 마지막날(to)을 "YYYY-MM-DD" 형식으로 반환 */
export function getMonthRange(year: number, month: number): { from: string; to: string } {
  const mm = pad2(month);
  const lastDay = daysInMonth(year, month);
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${pad2(lastDay)}`,
  };
}

/** "YYYY-MM-DD"에서 amount일만큼 이동한 날짜를 반환 (UTC 기준, 월·연 경계 처리) */
export function shiftDate(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

/** 일요일인가("YYYY-MM-DD", 현지 달력 기준). 가산·급여·장기요양 금액 가산이 함께 쓴다. */
export function isSundayDate(date: string): boolean {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).getDay() === 0;
}

/** 근무가 실제로 점유하는 달력일. 자정 넘김(isOvernightEnd)이면 시작일 + 익일 두 날. */
export function occupiedDates(item: { date: string; isOvernightEnd?: boolean }): string[] {
  return item.isOvernightEnd ? [item.date, shiftDate(item.date, 1)] : [item.date];
}

/**
 * 날짜가 속한 주(월~일)의 월요일 날짜 키 "yyyy-MM-dd".
 * 주 52시간 판정(주거코치 저장·연차 자동배치, 근무표 자동 생성)이 모두 이 주 경계를 쓴다.
 */
export function weekKey(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const day = d.getDay(); // 0=일 ... 6=토
  const diff = day === 0 ? -6 : 1 - day; // 월요일로 이동
  d.setDate(d.getDate() + diff);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
