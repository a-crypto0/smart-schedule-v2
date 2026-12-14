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

  it("급여 표의 주거코치 줄은 주거코치 표와 같은 8항목 합이다 — 지급환산 × 시급이 아니다(설계 D6-09)", () => {
    const summary = summarizePayroll({
      schedules: [scheduleBase],          // Worker 1, 일용근로 8h → 지급환산 8h
      houseCoachShifts: [shiftBase],       // Coach 1, 야간 → 근로 11h · 연장 3h · 야간 8h
      holidaySet: new Set<string>(),
    });
    const pay = applyPayrollRates(summary, { defaultRate: 10000, rates: { "coach-1": 20000 } }, null);

    const worker = pay.rows.find((row) => row.workerId === "worker-1")!;
    const coach = pay.rows.find((row) => row.workerId === "coach-1")!;
    expect(worker.hourlyWage).toBe(10000);
    expect(worker.monthlyPay).toBe(80000);   // 8h * 10000
    expect(coach.hourlyWage).toBe(20000);
    // 기본급 11h×20,000 + 연장 3h×10,000 + 야간 8h×10,000 + 주휴 11h×4,000 = 374,000 (예전 16.5h × 20,000 = 330,000)
    expect(coach.monthlyPay).toBe(374000);
    expect(coach.monthlyPay).toBe(pay.coach.rows[0].totalPay);
    expect(pay.totalPay).toBe(454000);
  });

  it("겸직자는 급여 종류마다 시급이 다르다 — 종류 키 → 옛 인력 키 → 기본 시급(설계 D6-09)", () => {
    const summary = summarizePayroll({
      schedules: [
        scheduleBase,                                                        // 일용근로 8h
        { ...scheduleBase, id: "schedule-2", date: "2026-06-02", service: "돌봄코치" }, // 돌봄코치 8h
      ],
      houseCoachShifts: [{ ...shiftBase, coachId: "worker-1", coachName: "Worker 1" }],
      holidaySet: new Set<string>(),
    });
    const pay = applyPayrollRates(summary, {
      defaultRate: 10000,
      rates: { "worker-1": 12000, "worker-1/돌봄코치": 15000 },
    }, null);

    expect(pay.rows.map((row) => [row.payType, row.hourlyWage])).toEqual([
      ["돌봄코치", 15000],        // 종류 키
      ["일용근로", 12000],        // 옛 인력 키 — 모든 종류의 기본값
      ["주거코치 근무", 12000],
    ]);
    expect(pay.rows[0].monthlyPay).toBe(120000);
    expect(pay.rows[1].monthlyPay).toBe(96000);
    expect(pay.coach.rows[0].hourlyWage).toBe(12000);
    expect(pay.rows[2].monthlyPay).toBe(pay.coach.rows[0].totalPay);
    expect(pay.totalPay).toBe(120000 + 96000 + pay.coach.rows[0].totalPay);
  });

  it("adds wage and amount columns to the CSV when a rate sheet is provided", () => {
    const summary = summarizePayroll({
      schedules: [scheduleBase],
      houseCoachShifts: [],
      holidaySet: new Set<string>(),
    });
    const csv = buildPayrollCsv(summary, { year: 2026, month: 6 }, { sheet: { defaultRate: 10000, rates: {} }, coachConfig: null });

    expect(csv).toContain("구분,일자,직원,서비스,기본시간,연장가산(0.5x),야간가산(0.5x),휴일가산(0.5x),지급환산시간,시급,금액");
    expect(csv).toContain("직원별,직원,급여 종류,건수,기본시간,연장가산,야간가산,휴일가산,지급환산시간,시급,월급");
    expect(csv).toContain("요약,Worker 1,일용근로,1,8,0,0,0,8,10000,80000");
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
    const csv = buildPayrollCsv(summary, { year: 2026, month: 6 }, { sheet: { defaultRate: 10000, rates: {} }, coachConfig: null });

    expect(csv).toContain(`상세,2026-06-01,"'=HYPERLINK(""http://x.test"",""급여"")",일용근로,8,0,0,0,8,10000,80000`);
    expect(csv).toContain(`요약,"'=HYPERLINK(""http://x.test"",""급여"")",일용근로,1,8,0,0,0,8,10000,80000`);
    expect(csv).toContain("요약,'-코치,주거코치 근무,");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});

describe("buildPayrollCsv — 주거코치 금액 한 식 (설계 D6-09)", () => {
  it("주거코치 근무는 건별 금액 대신 월급여에 반영한다고 적고, 요약·합계는 8항목 합을 쓴다", () => {
    const summary = summarizePayroll({ schedules: [scheduleBase], houseCoachShifts: [shiftBase], holidaySet: new Set<string>() });
    const csv = buildPayrollCsv(summary, { year: 2026, month: 6 }, {
      sheet: { defaultRate: 10000, rates: { "coach-1": 20000 } }, coachConfig: null,
    });

    expect(csv).toContain("상세,2026-06-01,Coach 1,주거코치 근무,11,1.5,4,0,16.5,20000,주거코치 월급여에 반영");
    expect(csv).toContain("요약,Coach 1,주거코치 근무,1,11,1.5,4,0,16.5,20000,374000");
    expect(csv).toContain("합계,,,전체,19,1.5,4,0,24.5,,454000");
    expect(csv).toMatch(/^Coach 1,1,11,3,8,0,0,8,20000,220000,30000,80000,0,44000,0,0,0,374000$/m);
  });
});
