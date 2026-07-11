// src/utils/dateHelpers.ts

/** 월의 첫날(from)과 마지막날(to)을 "YYYY-MM-DD" 형식으로 반환 */
export function getMonthRange(year: number, month: number): { from: string; to: string } {
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(year, month, 0).getDate();
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}
