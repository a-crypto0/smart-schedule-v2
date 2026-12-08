// src/domain/payroll/staffAttendance.ts
import type { StaffAttendance, StaffAttendanceType } from "@/types";

/**
 * 직원 근태 유형 코드표(설계 D5-01) — 표 선언 순서 = 화면 선택지 순서. `days`는 연차에서 빼는 일수.
 * 저장 검사(`src/server/routes/staff-attendance.ts`)·화면 라벨·통계가 이 표 하나를 읽는다.
 */
export const STAFF_ATTENDANCE_TYPE_TABLE = {
  annual: { label: "연차", days: 1 },
  halfAnnual: { label: "반차", days: 0.5 },
  sick: { label: "병가", days: 0 },
  official: { label: "공가", days: 0 },
} as const satisfies Record<StaffAttendanceType, { label: string; days: number }>;

export const STAFF_ATTENDANCE_TYPES = Object.keys(STAFF_ATTENDANCE_TYPE_TABLE) as readonly StaffAttendanceType[];

export function isStaffAttendanceType(value: unknown): value is StaffAttendanceType {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(STAFF_ATTENDANCE_TYPE_TABLE, value);
}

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
  return STAFF_ATTENDANCE_TYPE_TABLE[type]?.days ?? 0;
}

export function calcStaffAttendanceStats(
  records: StaffAttendanceRecord[],
  year: number,
  annualEntitlement = DEFAULT_ANNUAL_LEAVE_DAYS,
): StaffAttendanceStats {
  const yearPrefix = `${year}-`;
  const annualRecords = records.filter((record) => record.date.startsWith(yearPrefix));
  const countsByType = Object.fromEntries(STAFF_ATTENDANCE_TYPES.map((type) => [type, 0])) as Record<StaffAttendanceType, number>;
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
