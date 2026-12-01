// src/domain/schedule/nextShift.ts
import type { Schedule } from "@/types";

export function findNextShift(
  schedules: Schedule[],
  todayDate: string,
  nowTime: string,
): Schedule | undefined {
  return schedules
    .filter((schedule) => !schedule.isPublicHolidaySession)
    .filter((schedule) => (
      schedule.date > todayDate
      || (schedule.date === todayDate && (schedule.isOvernightEnd || schedule.endTime > nowTime))
    ))
    .sort((left, right) => (
      left.date + left.startTime
    ).localeCompare(right.date + right.startTime))[0];
}
