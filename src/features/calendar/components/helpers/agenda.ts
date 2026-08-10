// src/features/calendar/components/helpers/agenda.ts
// 아젠다(목록) 뷰 데이터 구성 — 월 그리드와 동일한 필터 결과를 날짜 섹션 목록으로 변환

import { bucketItemsByDate, getDateBucket } from "@/features/calendar/components/helpers/calendarBuckets";
import type { Schedule, Todo, HouseCoachShift } from "@/types";

export interface AgendaDay {
  date: string;
  schedules: Schedule[];
  todos: Todo[];
  coachShifts: HouseCoachShift[];
}

/**
 * 항목이 있는 날짜만 시간순 섹션으로 만든다.
 * - 시니어 공휴일 자동 카운트(isPublicHolidaySession)는 월 그리드와 동일하게 제외
 * - opts.alwaysInclude(예: 오늘)는 항목이 없어도 빈 섹션으로 포함
 */
export function buildAgendaDays(
  monthPrefix: string,
  schedules: Schedule[],
  todos: Todo[],
  coachShifts: HouseCoachShift[],
  opts?: { alwaysInclude?: string },
): AgendaDay[] {
  const inMonth = <T extends { date: string }>(items: T[]) =>
    items.filter((i) => i.date.startsWith(monthPrefix));

  const schedulesByDate = bucketItemsByDate(
    inMonth(schedules).filter((s) => !s.isPublicHolidaySession),
    (a, b) => a.startTime.localeCompare(b.startTime),
  );
  const todosByDate = bucketItemsByDate(inMonth(todos), (a, b) => {
    const byStart = (a.startTime ?? "").localeCompare(b.startTime ?? "");
    if (byStart !== 0) return byStart;
    return a.content.localeCompare(b.content, "ko");
  });
  const coachShiftsByDate = bucketItemsByDate(
    inMonth(coachShifts),
    (a, b) => a.startTime.localeCompare(b.startTime),
  );

  const dates = new Set<string>([
    ...schedulesByDate.keys(),
    ...todosByDate.keys(),
    ...coachShiftsByDate.keys(),
  ]);
  if (opts?.alwaysInclude?.startsWith(monthPrefix)) {
    dates.add(opts.alwaysInclude);
  }

  return [...dates].sort().map((date) => ({
    date,
    schedules: getDateBucket(schedulesByDate, date),
    todos: getDateBucket(todosByDate, date),
    coachShifts: getDateBucket(coachShiftsByDate, date),
  }));
}
