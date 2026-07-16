import { checkClientOverlap, checkWorkerOverlap } from "@/domain/schedule/overlap";
import { resolvePatternHolidayPolicy, type PatternHolidayPolicy } from "@/domain/voucher/patternHolidayPolicy";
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

export interface PatternBatchPlanInput {
  patterns: Pattern[];
  year: number;
  month: number;
  holidaySet: Set<string>;
  existingSchedules: Schedule[];
}

export interface PatternBatchDatePlan extends PatternDatePlan {
  pattern: Pattern;
}

function getDatesForDayOfWeek(
  year: number,
  month: number,
  dayOfWeek: number,
  holidayPolicy: PatternHolidayPolicy,
  holidaySet: Set<string>,
): string[] {
  const dates: string[] = [];
  const d = new Date(year, month - 1, 1);
  while (d.getMonth() === month - 1) {
    if (d.getDay() === dayOfWeek) {
      const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const isHoliday = holidaySet.has(dateStr);
      if (
        holidayPolicy === "include" ||
        (holidayPolicy === "exclude" && !isHoliday) ||
        (holidayPolicy === "only" && isHoliday)
      ) {
        dates.push(dateStr);
      }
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
  const holidayPolicy = resolvePatternHolidayPolicy(pattern);
  return days
    .flatMap((dow) => getDatesForDayOfWeek(year, month, dow, holidayPolicy, holidaySet))
    .sort();
}

function toPatternSchedule(pattern: Pattern, date: string): Schedule {
  return {
    id: `planned-${pattern.id}-${date}`,
    date,
    clientId: pattern.clientId,
    clientName: pattern.clientName,
    service: pattern.service,
    workerId: pattern.workerId,
    workerName: pattern.workerName,
    startTime: pattern.startTime,
    endTime: pattern.endTime,
    hours: 0,
    ...(pattern.isOvernightEnd && { isOvernightEnd: true }),
    note: pattern.note,
    createdBy: "",
    updatedBy: "",
    createdAt: "",
    updatedAt: "",
  };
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
  const plannedSchedules = [...existingSchedules];

  for (const date of getPatternDates(pattern, year, month, holidaySet)) {
    const slots = plannedSchedules.map((s) => ({
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      isOvernightEnd: s.isOvernightEnd,
      workerId: s.workerId,
      clientId: s.clientId,
      service: s.service,
      id: s.id,
    }));
    const slot = {
      date,
      startTime: pattern.startTime,
      endTime: pattern.endTime,
      isOvernightEnd: pattern.isOvernightEnd,
      workerId: pattern.workerId,
      clientId: pattern.clientId,
      service: pattern.service,
    };
    const workerConflict = checkWorkerOverlap(slot, slots);
    const clientConflict = checkClientOverlap(slot, slots);
    if (workerConflict.hasOverlap || clientConflict.hasOverlap) {
      conflictDates.push(date);
    } else {
      okDates.push(date);
      plannedSchedules.push(toPatternSchedule(pattern, date));
    }
  }

  return { okDates, conflictDates };
}

export function buildPatternBatchPlan({
  patterns,
  year,
  month,
  holidaySet,
  existingSchedules,
}: PatternBatchPlanInput): PatternBatchDatePlan[] {
  let plannedSchedules = [...existingSchedules];

  return patterns.map((pattern) => {
    const plan = buildPatternDatePlan({
      pattern,
      year,
      month,
      holidaySet,
      existingSchedules: plannedSchedules,
    });
    plannedSchedules = [
      ...plannedSchedules,
      ...plan.okDates.map((date) => toPatternSchedule(pattern, date)),
    ];
    return { pattern, ...plan };
  });
}
