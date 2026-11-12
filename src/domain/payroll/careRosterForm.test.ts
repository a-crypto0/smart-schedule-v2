// src/domain/payroll/careRosterForm.test.ts
import { describe, expect, it } from "vitest";
import { calcPayrollEntryFromSchedule, type PayrollEntry } from "@/domain/payroll/payroll";
import { calcWork } from "@/domain/schedule/workCalculation";
import type { Schedule } from "@/types";
import {
  buildCareRoster,
  calcCareRowPay,
  careCodeOf,
  parseCareCode,
  premiumRateOf,
} from "@/domain/payroll/careRosterForm";
import { buildCareRosterXlsx, careRosterFileName, careRosterSheetName } from "@/domain/payroll/careRosterXlsx";

function entry(partial: Partial<PayrollEntry> & Pick<PayrollEntry, "date" | "basicHours">): PayrollEntry {
  return {
    id: `${partial.workerId ?? "w1"}-${partial.date}-${partial.startTime ?? ""}`,
    source: "schedule",
    workerId: "w1",
    workerName: "가나다",
    service: "돌봄코치",
    rawHours: partial.basicHours,
    breakHours: 0,
    overtimeBonusHours: 0,
    nightBonusHours: 0,
    holidayBonusHours: 0,
    totalPayableHours: partial.basicHours,
    ...partial,
  };
}

describe("care roster codes", () => {
  it("makes and parses the form's codes", () => {
    expect(careCodeOf(6.5, { holiday: false, night: false })).toBe("D6.5");
    expect(careCodeOf(8, { holiday: true, night: false })).toBe("공D8");
    expect(careCodeOf(7, { holiday: false, night: true })).toBe("K7");
    expect(parseCareCode("D10")).toEqual({ code: "D10", hours: 10, regular: 10, overtime: 2, holiday: 0 });
    expect(parseCareCode("공D9")).toEqual({ code: "공D9", hours: 9, regular: 9, overtime: 1, holiday: 9 });
    expect(parseCareCode("연차")).toBeNull();
  });

  it("derives the premium rate like the form (12,121 → 6,061)", () => {
    expect(premiumRateOf(12121)).toBe(6061);
  });
});

describe("calcCareRowPay", () => {
  it("matches the spreadsheet: ROUNDUP per code, then sum", () => {
    // 양식 26-10 시트 A줄(D6.5 ×2, D10) — 기본급 278,784 · 연장 12,122
    const shifts = ["D6.5", "D6.5", "D10"].map((code, i) => ({
      date: `2026-10-0${i + 1}`, code, hours: Number(code.slice(1)), breakHours: 0, nightHours: 0,
    }));
    const pay = calcCareRowPay(shifts, 12121);
    expect(pay.basePay).toBe(278784);
    expect(pay.overtimePay).toBe(12122);
    expect(pay.holidayPay).toBe(0);
    expect(pay.hours).toBe(23);
    expect(pay.total).toBe(290906);
  });
});

describe("buildCareRoster", () => {
  const holidayDates = ["2026-10-03", "2026-10-05", "2026-10-09"];

  it("lays shifts on day cells, marks holidays and splits same-day shifts onto a second line", () => {
    const roster = buildCareRoster({
      year: 2026,
      month: 10,
      holidayDates,
      rateFor: () => 12121,
      entries: [
        entry({ date: "2026-10-07", basicHours: 8, startTime: "08:00", endTime: "17:00", breakHours: 1 }),
        entry({ date: "2026-10-09", basicHours: 6.5, startTime: "12:00", endTime: "19:00", breakHours: 0.5 }),
        entry({ date: "2026-10-20", basicHours: 2, startTime: "06:00", endTime: "08:00" }),
        entry({ date: "2026-10-20", basicHours: 3.5, startTime: "15:30", endTime: "19:00" }),
        entry({ date: "2026-10-27", basicHours: 3, workerId: "w2", workerName: "라마", service: "일용근로" }),
        entry({ date: "2026-10-27", basicHours: 3, service: "주거코치", source: "houseCoachShift" }),
      ],
    });

    expect(roster.daysInMonth).toBe(31);
    expect(roster.holidayDays[2]).toBe(true);
    expect(roster.rows.map((r) => [r.workerName, r.label, r.lineIndex])).toEqual([
      ["가나다", "돌봄", 0],
      ["가나다", "돌봄", 1],
      ["라마", "일용", 0],
    ]);
    const [first, second] = roster.rows;
    expect(first.days[6]?.code).toBe("D8");
    expect(first.days[8]?.code).toBe("공D6.5");
    expect(first.days[19]?.code).toBe("D2");
    expect(second.days[19]?.code).toBe("D3.5");
    // 공D6.5 → 휴일 6.5h × 6,061 = 39,396.5 → 39,397
    expect(first.pay.holidayPay).toBe(39397);
    expect(roster.legend[0]).toContain("D8(08:00~17:00, 8h+휴게1h)");
    expect(roster.codes.some((c) => c.code === "공D6.5")).toBe(true);
    expect(roster.total.total).toBe(roster.rows.reduce((sum, r) => sum + r.pay.total, 0));
  });

  it("uses K codes and night pay for shifts across 22~06", () => {
    const roster = buildCareRoster({
      year: 2026,
      month: 1,
      holidayDates: [],
      rateFor: () => 10000,
      entries: [entry({ date: "2026-01-08", basicHours: 7, startTime: "21:00", endTime: "06:00", nightBonusHours: 3.5 })],
    });
    const row = roster.rows[0];
    expect(row.days[7]?.code).toBe("K7");
    expect(row.pay.nightHours).toBe(7);
    expect(row.pay.nightPay).toBe(35000);
  });

  it("reproduces the spreadsheet's K7 from a schedule with a designated break (21:00~06:00, 휴게 01:00~03:00)", () => {
    const schedule: Schedule = {
      id: "n1", date: "2026-01-08", clientId: "c1", clientName: "대상자", service: "돌봄코치",
      workerId: "n", workerName: "N", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
      breakStart: "01:00", breakEnd: "03:00",
      hours: calcWork({ date: "2026-01-08", startTime: "21:00", endTime: "06:00", service: "돌봄코치", isOvernightEnd: true, breakStart: "01:00", breakEnd: "03:00" }, new Set()).effectiveHours,
      note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    };
    const payrollEntry = calcPayrollEntryFromSchedule(schedule, new Set());
    const roster = buildCareRoster({
      entries: payrollEntry ? [payrollEntry] : [], year: 2026, month: 1, holidayDates: [], rateFor: () => 12121,
    });
    const row = roster.rows[0];
    expect(row.days[7]?.code).toBe("K7");
    // 양식 1월 N줄 K7: 기본급 84,847 · 야간 6h × 6,061 = 36,366
    expect(row.pay.nightHours).toBe(6);
    expect(row.pay.basePay).toBe(84847);
    expect(row.pay.nightPay).toBe(36366);
    expect(roster.legend[0]).toContain("K7(21:00~06:00, 7h+휴게2h)");
  });

  it("writes a zip-based xlsx with the month sheet name", () => {
    const roster = buildCareRoster({
      year: 2026, month: 10, holidayDates, rateFor: () => 12121,
      entries: [entry({ date: "2026-10-07", basicHours: 8 })],
    });
    const bytes = buildCareRosterXlsx(roster);
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // "PK"
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("26-10");
    expect(text).toContain("SUMPRODUCT(COUNTIF(");
    expect(careRosterSheetName(2026, 10)).toBe("26-10");
    expect(careRosterFileName(2026, 1)).toBe("돌봄근무표-2026-01.xlsx");
  });
});
