// src/features/calendar/components/helpers/matrix.test.ts
import { describe, expect, it } from "vitest";
import { buildScheduleMatrix, compactTimeRange, getMonthDates, matrixColumnText } from "@/features/calendar/components/helpers/matrix";
import type { Schedule } from "@/types";

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "s1",
  date: "2026-07-06",
  clientId: "c1",
  clientName: "김영희",
  service: "활동지원",
  workerId: "w1",
  workerName: "박철수",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "u",
  updatedBy: "u",
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("getMonthDates", () => {
  it("returns every day of the month", () => {
    const dates = getMonthDates(2026, 2);
    expect(dates).toHaveLength(28);
    expect(dates[0]).toBe("2026-02-01");
    expect(dates.at(-1)).toBe("2026-02-28");
  });
});

describe("buildScheduleMatrix", () => {
  it("groups by worker with Korean-sorted rows and per-date buckets", () => {
    const { rows, dates } = buildScheduleMatrix(
      [
        schedule({ id: "a", workerId: "w2", workerName: "홍길동" }),
        schedule({ id: "b" }),
        schedule({ id: "c", date: "2026-07-07", startTime: "14:00", endTime: "16:00", hours: 2 }),
      ],
      "worker",
      2026,
      7,
    );
    expect(dates).toHaveLength(31);
    expect(rows.map((r) => r.name)).toEqual(["박철수", "홍길동"]);
    expect(rows[0].cells.get("2026-07-06")).toHaveLength(1);
    expect(rows[0].cells.get("2026-07-07")).toHaveLength(1);
    expect(rows[0].totalHours).toBe(5);
    expect(rows[0].count).toBe(2);
  });

  it("includes bonus hours in totals and sorts cell entries by start time", () => {
    const { rows } = buildScheduleMatrix(
      [
        schedule({ id: "late", startTime: "14:00", endTime: "16:00", hours: 2, bonusHours: 1 }),
        schedule({ id: "early", startTime: "08:00", endTime: "09:00", hours: 1 }),
      ],
      "client",
      2026,
      7,
    );
    expect(rows).toHaveLength(1);
    const cell = rows[0].cells.get("2026-07-06")!;
    expect(cell.map((s) => s.id)).toEqual(["early", "late"]);
    expect(rows[0].totalHours).toBe(4);
  });

  it("ignores schedules outside the month", () => {
    const { rows } = buildScheduleMatrix([schedule({ date: "2026-06-30" })], "worker", 2026, 7);
    expect(rows).toHaveLength(0);
  });
});

describe("compactTimeRange", () => {
  it("compacts full hours and keeps minutes when present", () => {
    expect(compactTimeRange("09:00", "12:00")).toBe("9-12");
    expect(compactTimeRange("09:30", "12:00")).toBe("9:30-12");
  });

  it("marks overnight ranges with a plus", () => {
    expect(compactTimeRange("22:00", "08:00", true)).toBe("22-8+");
  });
});

describe("matrixColumnText", () => {
  it("takes the longest cell of every row for each column", () => {
    const { rows, dates } = buildScheduleMatrix([
      schedule({ id: "a", workerId: "w1", workerName: "박철수", date: "2026-07-06", startTime: "09:00", endTime: "12:00", hours: 3 }),
      schedule({ id: "b", workerId: "w2", workerName: "남궁민수", date: "2026-07-06", startTime: "21:30", endTime: "07:30", isOvernightEnd: true, hours: 10 }),
      schedule({ id: "c", workerId: "w2", workerName: "남궁민수", date: "2026-07-07", startTime: "09:00", endTime: "11:00", hours: 2, pairSupport: true }),
    ], "worker", 2026, 7);
    const text = matrixColumnText(rows, dates);
    expect(text.name).toBe(4);
    expect(text.days[5]).toEqual({ chars: "21:30-7:30+".length, badge: false });
    expect(text.days[6]).toEqual({ chars: "9-11".length, badge: true });
    expect(text.days[0]).toEqual({ chars: 0, badge: false });
    expect(text.total).toBe("12h (2".length);
  });
});
