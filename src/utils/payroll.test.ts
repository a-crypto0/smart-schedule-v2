import { describe, expect, it } from "vitest";
import {
  buildPayrollCsv,
  calcPayrollEntryFromHouseCoachShift,
  summarizePayroll,
} from "./payroll";
import type { HouseCoachShift, Schedule } from "@/types";

const scheduleBase = {
  id: "schedule-1",
  date: "2026-06-01",
  clientId: "client-1",
  clientName: "Client 1",
  service: "일용근로",
  workerId: "worker-1",
  workerName: "Worker 1",
  startTime: "09:00",
  endTime: "18:00",
  hours: 8,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
} satisfies Schedule;

const shiftBase = {
  id: "shift-1",
  coachId: "coach-1",
  coachName: "Coach 1",
  date: "2026-06-01",
  startTime: "20:00",
  endTime: "08:00",
  isOvernightEnd: true,
  breakMinutes: 60,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
} satisfies HouseCoachShift;

describe("payroll helpers", () => {
  it("splits overnight house coach shifts into basic, night bonus, and holiday bonus hours", () => {
    const entry = calcPayrollEntryFromHouseCoachShift(shiftBase, new Set(["2026-06-02"]));

    expect(entry.basicHours).toBe(11);
    expect(entry.nightBonusHours).toBe(4);
    expect(entry.holidayBonusHours).toBe(4);
    expect(entry.totalPayableHours).toBe(19);
  });

  it("summarizes only payroll-target schedules and house coach shifts by worker", () => {
    const summary = summarizePayroll({
      schedules: [
        scheduleBase,
        { ...scheduleBase, id: "ignored", service: "활동지원", workerId: "worker-2", workerName: "Worker 2" },
      ],
      houseCoachShifts: [shiftBase],
      holidaySet: new Set<string>(),
    });

    expect(summary.rows.map((row) => row.workerName)).toEqual(["Coach 1", "Worker 1"]);
    expect(summary.total.basicHours).toBe(19);
    expect(summary.total.nightBonusHours).toBe(4);
    expect(summary.total.holidayBonusHours).toBe(0);
    expect(summary.total.totalPayableHours).toBe(23);
  });

  it("builds an Excel-friendly CSV with detail rows and totals", () => {
    const summary = summarizePayroll({
      schedules: [scheduleBase],
      houseCoachShifts: [],
      holidaySet: new Set<string>(),
    });

    const csv = buildPayrollCsv(summary, { year: 2026, month: 6 });

    expect(csv.split("\n")[0]).toBe("2026년 6월 급여명세서");
    expect(csv).toContain("구분,일자,직원,서비스,기본시간,야간가산(0.5x),휴일가산(0.5x),지급환산시간");
    expect(csv).toContain("상세,2026-06-01,Worker 1,일용근로,8,0,0,8");
    expect(csv).toContain("합계,,,전체,8,0,0,8");
  });
});
