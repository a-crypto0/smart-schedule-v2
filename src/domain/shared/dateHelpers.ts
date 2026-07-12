// src/domain/shared/dateHelpers.ts
// 날짜 계산 순수 헬퍼 (프레임워크·Firebase 무관).

/** 월의 첫날(from)과 마지막날(to)을 "YYYY-MM-DD" 형식으로 반환 */
export function getMonthRange(year: number, month: number): { from: string; to: string } {
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(year, month, 0).getDate();
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

/** "YYYY-MM-DD"에서 amount일만큼 이동한 날짜를 반환 (UTC 기준, 월·연 경계 처리) */
export function shiftDate(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

/** 근무가 실제로 점유하는 달력일. 자정 넘김(isOvernightEnd)이면 시작일 + 익일 두 날. */
export function occupiedDates(item: { date: string; isOvernightEnd?: boolean }): string[] {
  return item.isOvernightEnd ? [item.date, shiftDate(item.date, 1)] : [item.date];
}
