// src/domain/payroll/staffAttendance.ts
import type { StaffAttendance, StaffAttendanceType } from "@/types";

export const STAFF_ATTENDANCE_TYPES = ["annual", "halfAnnual", "sick", "official"] as const;

/** 연차 부여일 기본값 — 직원에게 부여값을 따로 저장하지 않았을 때(통계·근태 화면이 함께 쓴다, E39 ③). */
export const DEFAULT_ANNUAL_LEAVE_DAYS = 15;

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
  annualEntitlement = DEFAULT_ANNUAL_LEAVE_DAYS,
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
