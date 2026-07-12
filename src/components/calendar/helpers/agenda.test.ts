import { describe, expect, it } from "vitest";
import { buildAgendaDays, findNextShift } from "@/components/calendar/helpers/agenda";
import type { Schedule, Todo, HouseCoachShift } from "@/types";

function schedule(overrides: Partial<Schedule>): Schedule {
  return {
    id: Math.random().toString(36).slice(2),
    date: "2026-06-10",
    clientId: "c1",
    clientName: "김대상",
    service: "활동지원",
    workerId: "w1",
    workerName: "박지원",
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdBy: "u1",
    updatedBy: "u1",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

const noTodos: Todo[] = [];
const noShifts: HouseCoachShift[] = [];

describe("buildAgendaDays", () => {
  it("includes only days with items, sorted by date and start time", () => {
    const days = buildAgendaDays("2026-06-", [
      schedule({ date: "2026-06-20", startTime: "14:00" }),
      schedule({ date: "2026-06-05", startTime: "10:00" }),
      schedule({ date: "2026-06-05", startTime: "08:00" }),
    ], noTodos, noShifts);

    expect(days.map((d) => d.date)).toEqual(["2026-06-05", "2026-06-20"]);
    expect(days[0].schedules.map((s) => s.startTime)).toEqual(["08:00", "10:00"]);
  });

  it("filters out other months and public-holiday auto sessions", () => {
    const days = buildAgendaDays("2026-06-", [
      schedule({ date: "2026-05-31" }),
      schedule({ date: "2026-06-01", isPublicHolidaySession: true }),
    ], noTodos, noShifts);
    expect(days).toEqual([]);
  });

  it("always includes the requested date (today) even when empty", () => {
    const days = buildAgendaDays("2026-06-", [], noTodos, noShifts, { alwaysInclude: "2026-06-12" });
    expect(days).toEqual([
      { date: "2026-06-12", schedules: [], todos: [], coachShifts: [] },
    ]);
  });

  it("ignores alwaysInclude outside the month", () => {
    const days = buildAgendaDays("2026-06-", [], noTodos, noShifts, { alwaysInclude: "2026-07-01" });
    expect(days).toEqual([]);
  });
});

describe("findNextShift", () => {
  it("returns an ongoing shift today before future ones", () => {
    const ongoing = schedule({ date: "2026-06-12", startTime: "09:00", endTime: "13:00" });
    const later = schedule({ date: "2026-06-13", startTime: "08:00" });
    expect(findNextShift([later, ongoing], "2026-06-12", "10:30")).toBe(ongoing);
  });

  it("skips today's already-finished shifts", () => {
    const done = schedule({ date: "2026-06-12", startTime: "08:00", endTime: "09:00" });
    const next = schedule({ date: "2026-06-12", startTime: "15:00", endTime: "18:00" });
    expect(findNextShift([done, next], "2026-06-12", "10:00")).toBe(next);
  });

  it("treats overnight shifts as not finished on their start date", () => {
    const overnight = schedule({
      date: "2026-06-12", startTime: "22:00", endTime: "06:00", isOvernightEnd: true,
    });
    expect(findNextShift([overnight], "2026-06-12", "23:30")).toBe(overnight);
  });

  it("returns undefined when nothing is left", () => {
    const past = schedule({ date: "2026-06-01", startTime: "08:00", endTime: "09:00" });
    expect(findNextShift([past], "2026-06-12", "10:00")).toBeUndefined();
  });
});
