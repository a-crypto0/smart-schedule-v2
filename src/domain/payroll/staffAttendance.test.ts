// src/domain/payroll/staffAttendance.test.ts
import { describe, expect, it } from "vitest";
import {
  calcStaffAttendanceStats,
  getAttendanceDayValue,
  type StaffAttendanceRecord,
} from "@/domain/payroll/staffAttendance";

const baseRecord = {
  id: "att-1",
  staffId: "staff-1",
  staffName: "Staff 1",
  date: "2026-06-01",
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
} satisfies Omit<StaffAttendanceRecord, "type">;

describe("staff attendance helpers", () => {
  it("counts annual and half-day leave against the annual entitlement", () => {
    const records: StaffAttendanceRecord[] = [
      { ...baseRecord, id: "annual-1", date: "2026-01-10", type: "annual" },
      { ...baseRecord, id: "half-1", date: "2026-02-10", type: "halfAnnual" },
      { ...baseRecord, id: "sick-1", date: "2026-03-10", type: "sick" },
      { ...baseRecord, id: "official-1", date: "2026-04-10", type: "official" },
      { ...baseRecord, id: "other-year", date: "2025-12-31", type: "annual" },
    ];

    const stats = calcStaffAttendanceStats(records, 2026, 15);

    expect(stats.usedAnnualLeave).toBe(1.5);
    expect(stats.remainingAnnualLeave).toBe(13.5);
    expect(stats.totalRecords).toBe(4);
    expect(stats.countsByType).toEqual({
      annual: 1,
      halfAnnual: 1,
      sick: 1,
      official: 1,
    });
  });

  it("maps attendance types to annual leave day values", () => {
    expect(getAttendanceDayValue("annual")).toBe(1);
    expect(getAttendanceDayValue("halfAnnual")).toBe(0.5);
    expect(getAttendanceDayValue("sick")).toBe(0);
    expect(getAttendanceDayValue("official")).toBe(0);
  });
});
