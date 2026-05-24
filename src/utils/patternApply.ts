import { checkClientOverlap, checkWorkerOverlap } from "./overlap";
import type { Pattern, Schedule } from "@/types";

export interface PatternDatePlanInput {
  pattern: Pattern;
  year: number;
  month: number;
  holidaySet: Set<string>;
  existingSchedules: Schedule[];
}

export interface PatternDatePlan {
  okDates: string[];
  conflictDates: string[];
}

function getDatesForDayOfWeek(
  year: number,
  month: number,
  dayOfWeek: number,
  skipHolidays: boolean,
  holidaySet: Set<string>,
): string[] {
  const dates: string[] = [];
  const d = new Date(year, month - 1, 1);
  while (d.getMonth() === month - 1) {
    if (d.getDay() === dayOfWeek) {
      const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (!skipHolidays || !holidaySet.has(dateStr)) dates.push(dateStr);
    }
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

export function getPatternDates(
  pattern: Pattern,
  year: number,
  month: number,
  holidaySet: Set<string>,
): string[] {
  const days = Array.isArray(pattern.dayOfWeek) ? pattern.dayOfWeek : [pattern.dayOfWeek];
  return days
    .flatMap((dow) => getDatesForDayOfWeek(year, month, dow, pattern.skipHolidays, holidaySet))
    .sort();
}

export function buildPatternDatePlan({
  pattern,
  year,
  month,
  holidaySet,
  existingSchedules,
}: PatternDatePlanInput): PatternDatePlan {
  const okDates: string[] = [];
  const conflictDates: string[] = [];

  for (const date of getPatternDates(pattern, year, month, holidaySet)) {
    const daySlots = existingSchedules
      .filter((s) => s.date === date)
      .map((s) => ({
        startTime: s.startTime,
        endTime: s.endTime,
        workerId: s.workerId,
        clientId: s.clientId,
        service: s.service,
        id: s.id,
      }));
    const slot = {
      startTime: pattern.startTime,
      endTime: pattern.endTime,
      workerId: pattern.workerId,
      clientId: pattern.clientId,
      service: pattern.service,
    };
    const workerConflict = checkWorkerOverlap(slot, daySlots);
    const clientConflict = checkClientOverlap(slot, daySlots);
    if (workerConflict.hasOverlap || clientConflict.hasOverlap) {
      conflictDates.push(date);
    } else {
      okDates.push(date);
    }
  }

  return { okDates, conflictDates };
}
