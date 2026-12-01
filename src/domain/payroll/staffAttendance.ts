// src/domain/payroll/staffAttendance.ts
import type { StaffAttendance, StaffAttendanceType } from "@/types";

export const STAFF_ATTENDANCE_TYPES = ["annual", "halfAnnual", "sick", "official"] as const;

export type StaffAttendanceRecord = StaffAttendance;

interface StaffAttendanceStats {
  annualEntitlement: number;
  usedAnnualLeave: number;
  remainingAnnualLeave: number;
  totalRecords: number;
  countsByType: Record<StaffAttendanceType, number>;
}

export function getAttendanceDayValue(type: StaffAttendanceType): number {
  if (type === "annual") return 1;
  if (type === "halfAnnual") return 0.5;
  return 0;
}

export function calcStaffAttendanceStats(
  records: StaffAttendanceRecord[],
  year: number,
  annualEntitlement = 15,
): StaffAttendanceStats {
  const yearPrefix = `${year}-`;
  const annualRecords = records.filter((record) => record.date.startsWith(yearPrefix));
  const countsByType: Record<StaffAttendanceType, number> = {
    annual: 0,
    halfAnnual: 0,
    sick: 0,
    official: 0,
  };
  let usedAnnualLeave = 0;

  for (const record of annualRecords) {
    countsByType[record.type] += 1;
    usedAnnualLeave += getAttendanceDayValue(record.type);
  }

  return {
    annualEntitlement,
    usedAnnualLeave,
    remainingAnnualLeave: annualEntitlement - usedAnnualLeave,
    totalRecords: annualRecords.length,
    countsByType,
  };
}
