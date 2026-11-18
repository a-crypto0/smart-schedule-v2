// src/features/calendar/components/useCalendarMonth.ts
// 근무표가 보고 있는 달 — 주소의 날짜(없거나 잘못되면 오늘)에서 시작해 이전 달·다음 달·오늘로 옮긴다.
// UnifiedCalendar에서 분리(동작 불변). 달을 옮기면 그 달 1일이 기준 날짜가 된다.
"use client";
import { useState } from "react";
import { isValid, parseISO } from "date-fns";

export function useCalendarMonth(initialDate?: string) {
  const [currentDate, setCurrentDate] = useState(() => {
    if (initialDate) {
      const parsed = parseISO(initialDate);
      if (isValid(parsed)) return parsed;
    }
    return new Date();
  });
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth() + 1;
  // 근무 문서의 date("YYYY-MM-DD")로 이달 것을 고르는 접두사
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;

  const prevMonth = () => setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  const nextMonth = () => setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  const goToday = () => setCurrentDate(new Date());

  return { currentDate, year, month, monthPrefix, prevMonth, nextMonth, goToday };
}
