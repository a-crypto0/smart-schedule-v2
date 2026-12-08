// src/domain/payroll/payroll.test.ts
import { describe, expect, it } from "vitest";
import {
  applyPayrollRates,
  calcPayrollEntryFromHouseCoachShift,
  calcPayrollEntryFromSchedule,
  summarizePayroll,
} from "@/domain/payroll/payroll";
import { buildPayrollCsv } from "@/domain/payroll/payrollCsv";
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
  it("computes coach shifts with overtime, night, and start-date holiday attribution", () => {
    // 2026-06-01 20:00 ~ 익일 08:00, 휴게 60분(레거시 — 야간대 휴게 없음)
    // 시작일이 공휴일이 아니므로 익일(6/2)이 공휴일이어도 휴일가산 없음 (시작일 귀속)
    const entry = calcPayrollEntryFromHouseCoachShift(shiftBase, new Set(["2026-06-02"]));

    expect(entry.basicHours).toBe(11);
    expect(entry.overtimeBonusHours).toBe(1.5); // (11h − 8h) × 0.5
    expect(entry.nightBonusHours).toBe(4);
    expect(entry.holidayBonusHours).toBe(0);
    expect(entry.totalPayableHours).toBe(16.5);
  });

  it("counts the whole coach shift as holiday work when it starts on a holiday", () => {
    const entry = calcPayrollEntryFromHouseCoachShift(shiftBase, new Set(["2026-06-01"]));
    expect(entry.holidayBonusHours).toBe(5.5); // 11h × 0.5
  });

  it("excludes unpaid break time from schedule holiday premium", () => {
    const entry = calcPayrollEntryFromSchedule(
      { ...scheduleBase, date: "2026-06-06", startTime: "10:00", endTime: "22:00", hours: 11 },
      new Set(["2026-06-06"]),
    );

    expect(entry?.breakHours).toBe(1);
    expect(entry?.holidayBonusHours).toBe(5.5);
  });

  it("does not add Sunday premium for coach shifts (격일제)", () => {
    // 2026-06-07은 일요일
    const entry = calcPayrollEntryFromHouseCoachShift({ ...shiftBase, date: "2026-06-07" }, new Set());
    expect(entry.holidayBonusHours).toBe(0);
  });

  it("returns zero-hour marker entries for coach rest/leave days", () => {
    const entry = calcPayrollEntryFromHouseCoachShift(
      { ...shiftBase, dayType: "annualLeave", startTime: "00:00", endTime: "00:00", isOvernightEnd: false },
      new Set(),
    );
    expect(entry.dayType).toBe("annualLeave");
    expect(entry.totalPayableHours).toBe(0);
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
    expect(summary.total.overtimeBonusHours).toBe(1.5);
    expect(summary.total.nightBonusHours).toBe(4);
    expect(summary.total.holidayBonusHours).toBe(0);
    expect(summary.total.totalPayableHours).toBe(24.5);
  });

  it("builds an Excel-friendly CSV with detail rows and totals", () => {
    const summary = summarizePayroll({
      schedules: [scheduleBase],
      houseCoachShifts: [],
      holidaySet: new Set<string>(),
    });

    const csv = buildPayrollCsv(summary, { year: 2026, month: 6 });

    expect(csv.split("\n")[0]).toBe("2026년 6월 급여명세서");
    expect(csv).toContain("구분,일자,직원,서비스,기본시간,연장가산(0.5x),야간가산(0.5x),휴일가산(0.5x),지급환산시간");
    expect(csv).toContain("상세,2026-06-01,Worker 1,일용근로,8,0,0,0,8");
    expect(csv).toContain("합계,,,전체,8,0,0,0,8");
  });

  it("applies per-worker wage with default fallback to compute monthly pay", () => {
    const summary = summarizePayroll({
      schedules: [scheduleBase],          // Worker 1, 일용근로 8h → 지급환산 8h
      houseCoachShifts: [shiftBase],       // Coach 1, 야간 → 지급환산 16.5h (기본 11 + 연장 1.5 + 야간 4)
      holidaySet: new Set<string>(),
    });
    const pay = applyPayrollRates(summary, { defaultRate: 10000, rates: { "coach-1": 20000 } });

    const worker = pay.rows.find((row) => row.workerId === "worker-1")!;
    const coach = pay.rows.find((row) => row.workerId === "coach-1")!;
    expect(worker.hourlyWage).toBe(10000);
    expect(worker.monthlyPay).toBe(80000);   // 8h * 10000
    expect(coach.hourlyWage).toBe(20000);
    expect(coach.monthlyPay).toBe(330000);    // 16.5h * 20000
    expect(pay.totalPay).toBe(410000);
  });

  it("adds wage and amount columns to the CSV when a rate sheet is provided", () => {
    const summary = summarizePayroll({
      schedules: [scheduleBase],
      houseCoachShifts: [],
      holidaySet: new Set<string>(),
    });
    const csv = buildPayrollCsv(summary, { year: 2026, month: 6 }, { defaultRate: 10000, rates: {} });

    expect(csv).toContain("구분,일자,직원,서비스,기본시간,연장가산(0.5x),야간가산(0.5x),휴일가산(0.5x),지급환산시간,시급,금액");
    expect(csv).toContain("상세,2026-06-01,Worker 1,일용근로,8,0,0,0,8,10000,80000");
    expect(csv).toContain("합계,,,전체,8,0,0,0,8,,80000");
  });
});

describe("buildPayrollCsv — 수식 무해화 (B5-008)", () => {
  it("직원 이름이 =로 시작하면 상세·요약 줄 모두 '를 붙이고 숫자 칸은 그대로 둔다", () => {
    const summary = summarizePayroll({
      schedules: [{ ...scheduleBase, workerName: '=HYPERLINK("http://x.test","급여")' }],
      houseCoachShifts: [{ ...shiftBase, coachName: "-코치" }],
      holidaySet: new Set<string>(),
    });
    const csv = buildPayrollCsv(summary, { year: 2026, month: 6 }, { defaultRate: 10000, rates: {} });

    expect(csv).toContain(`상세,2026-06-01,"'=HYPERLINK(""http://x.test"",""급여"")",일용근로,8,0,0,0,8,10000,80000`);
    expect(csv).toContain(`요약,"'=HYPERLINK(""http://x.test"",""급여"")",1,8,0,0,0,8,10000,80000`);
    expect(csv).toContain("요약,'-코치,");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});
