// src/domain/payroll/coachPayroll.ts
// 주거코치(야간 격일제) 근무 시간·급여 계산 — 운영 엑셀 근무표의 산식을 그대로 이식.
//
// 격일제 특성상 일반 근무 규칙과 다른 점:
// - 일요일은 휴일이 아니다(주휴일을 근무표에 명시 배치). 휴일가산은 공휴일만.
// - 휴일 판정은 "근무 시작일" 귀속 — 시작일이 공휴일이면 근로시간 전체가 휴일근로,
//   전날 시작해 공휴일 아침에 끝나는 근무는 휴일근로 0 (엑셀 공N 코드와 동일).
// - 야간근로 = 근무구간∩(22:00~06:00) − 야간대에 배치된 휴게(nightBreakMinutes).
//   같은 시간대라도 휴게 배치에 따라 야간이 달라진다(N10 야간 5h vs M10 야간 8h).
// - 연장근로 = 근무 1건의 근로시간 중 8시간 초과분.
import type {
  HouseCoachConfig,
  HouseCoachDayType,
  HouseCoachPayParams,
  HouseCoachShift,
} from "@/types";
import { resolveRate, type RateSheetValues } from "@/domain/payroll/rateSheet";
import { roundHours as roundHoursFromHours } from "@/domain/payroll/rateSheet";

/** 주휴수당 인정 시간 상한 (월 소정근로 174h = 주 40h 환산) */
export const COACH_WEEKLY_REST_CAP_HOURS = 174;
/** 연장·야간·휴일 가산 배율 (통상임금의 50%) */
export const COACH_BONUS_RATE_RATIO = 0.5;
/** 주휴수당 시급 비율 (시간비례 간이식 — 시급의 20%) */
export const COACH_WEEKLY_REST_RATE_RATIO = 0.2;
const OVERTIME_THRESHOLD_MINUTES = 8 * 60;
const NIGHT_START_MIN = 22 * 60; // 22:00
const NIGHT_END_MIN = 6 * 60;    // 06:00

export function coachShiftDayType(shift: Pick<HouseCoachShift, "dayType">): HouseCoachDayType {
  return shift.dayType ?? "work";
}

export interface CoachShiftHours {
  rawMinutes: number;      // 구간 길이 (휴게 포함)
  breakMinutes: number;
  workMinutes: number;     // 근로시간 = 구간 − 휴게
  overtimeMinutes: number; // max(0, 근로 − 8h)
  nightMinutes: number;    // 야간대 겹침 − 야간대 휴게
  holidayMinutes: number;  // 시작일이 공휴일이면 workMinutes, 아니면 0
}

const ZERO_HOURS: CoachShiftHours = {
  rawMinutes: 0, breakMinutes: 0, workMinutes: 0, overtimeMinutes: 0, nightMinutes: 0, holidayMinutes: 0,
};

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function overlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/** 0시 기준 연속 분(minute) 축에서 야간대(22~06)와의 겹침. 익일 종료는 endMin이 1440을 넘는다. */
function nightOverlapMinutes(startMin: number, endMin: number): number {
  // 야간대 창을 [1320,1440), [1440+0,1440+360), [0,360) 세 구간으로 놓고 합산
  return (
    overlap(startMin, endMin, NIGHT_START_MIN, 1440)
    + overlap(startMin, endMin, 1440, 1440 + NIGHT_END_MIN)
    + overlap(startMin, endMin, 0, NIGHT_END_MIN)
  );
}

/**
 * 근무 1건의 근로/연장/야간/휴일 시간(분)을 계산한다.
 * 마커(주휴/연차/교육·회의)는 근로시간이 없으므로 전부 0.
 * 레거시 문서 호환: breakMinutes 없음 → 60분(기존 급여 계산과 동일), nightBreakMinutes 없음 → 0.
 */
export function calcCoachShiftHours(
  shift: Pick<HouseCoachShift,
    "date" | "startTime" | "endTime" | "isOvernightEnd" | "breakMinutes" | "nightBreakMinutes" | "dayType"
  >,
  holidaySet: Set<string>,
): CoachShiftHours {
  if (coachShiftDayType(shift) !== "work") return { ...ZERO_HOURS };

  const startMin = toMinutes(shift.startTime);
  const endMin = toMinutes(shift.endTime) + (shift.isOvernightEnd ? 1440 : 0);
  const rawMinutes = Math.max(0, endMin - startMin);
  const breakMinutes = Math.min(shift.breakMinutes ?? 60, rawMinutes);
  const workMinutes = rawMinutes - breakMinutes;
  const overtimeMinutes = Math.max(0, workMinutes - OVERTIME_THRESHOLD_MINUTES);
  const nightRaw = nightOverlapMinutes(startMin, endMin);
  const nightBreak = Math.min(shift.nightBreakMinutes ?? 0, breakMinutes, nightRaw);
  const nightMinutes = nightRaw - nightBreak;
  const holidayMinutes = holidaySet.has(shift.date) ? workMinutes : 0;

  return { rawMinutes, breakMinutes, workMinutes, overtimeMinutes, nightMinutes, holidayMinutes };
}

// ── 월별 급여 (엑셀 8개 항목) ────────────────────────────────────────────────

export const DEFAULT_COACH_PAY_PARAMS: HouseCoachPayParams = {
  dailyContractHours: 8,
  weeklyRestEligible: true,
};

export function resolveCoachPayParams(
  coachId: string,
  config: Pick<HouseCoachConfig, "coachParams"> | null | undefined,
): HouseCoachPayParams {
  return config?.coachParams?.[coachId] ?? DEFAULT_COACH_PAY_PARAMS;
}

/** summarizeCoachPayroll 입력 — 코치 1명의 월 집계 (PayrollSummary에서 도출) */
export interface CoachMonthlyInput {
  coachId: string;
  coachName: string;
  /** work 근무별 시간 — 엑셀처럼 근무 1건 단위로 금액을 반올림해 합산한다 */
  workShifts: Array<Pick<CoachShiftHours, "workMinutes" | "overtimeMinutes" | "nightMinutes" | "holidayMinutes">>;
  annualLeaveDays: number;
  weeklyRestDays: number;
  educationMinutes: number;
}

export interface CoachPayrollRow {
  coachId: string;
  coachName: string;
  hourlyWage: number;
  dailyContractHours: number;
  weeklyRestEligible: boolean;
  workDays: number;
  workHours: number;
  overtimeHours: number;
  nightHours: number;
  holidayWorkHours: number;
  annualLeaveDays: number;
  weeklyRestDays: number;
  educationHours: number;
  /** 주휴수당 인정 시간 = min(근로 + (연차+공휴일)×소정근로, 174h) */
  weeklyRestCountedHours: number;
  basePay: number;         // 1. 기본급
  overtimePay: number;     // 2. 연장수당
  nightPay: number;        // 3. 야간수당
  holidayWorkPay: number;  // 4. 휴일근로수당
  weeklyRestPay: number;   // 5. 주휴수당
  paidHolidayPay: number;  // 6. 유급휴일수당 (공휴일 유급분 — 근무 여부 무관)
  annualLeavePay: number;  // 7. 연차수당
  extraPay: number;        // 8. 추가급여 (교육·회의)
  totalPay: number;
}

export interface CoachPayrollSummary {
  rows: CoachPayrollRow[];
  holidayCount: number;
  totalPay: number;
}

/** 분 → 시간(소수 2자리). 반올림 규칙은 rateSheet가 단일 출처다. */
function roundHours(minutes: number): number {
  return roundHoursFromHours(minutes / 60);
}

/**
 * 코치별 월 급여 8개 항목. 엑셀 산식과 동일하게:
 * - 가산 단가 = ceil(시급 × 0.5), 주휴 단가 = ceil(시급 × 0.2) — 원 단위 올림한 단가에 시간을 곱한다.
 * - 기본급/가산은 근무 1건 단위로 반올림해 합산(월 합계 일괄 계산과 최대 수원 차이).
 * - 연차수당은 원 단위 올림(ROUNDUP), 나머지는 반올림.
 */
export function summarizeCoachPayroll({
  coaches,
  monthHolidayDates,
  config,
  rateSheet,
}: {
  coaches: CoachMonthlyInput[];
  monthHolidayDates: string[];
  config: Pick<HouseCoachConfig, "coachParams"> | null | undefined;
  rateSheet: RateSheetValues;
}): CoachPayrollSummary {
  const holidayCount = monthHolidayDates.length;
  let totalPay = 0;

  const rows = coaches.map((coach) => {
    const params = resolveCoachPayParams(coach.coachId, config);
    const wage = resolveRate(coach.coachId, rateSheet);
    const bonusRate = Math.ceil(wage * COACH_BONUS_RATE_RATIO);
    const restRate = Math.ceil(wage * COACH_WEEKLY_REST_RATE_RATIO);

    let workMinutes = 0;
    let overtimeMinutes = 0;
    let nightMinutes = 0;
    let holidayMinutes = 0;
    let basePay = 0;
    let overtimePay = 0;
    let nightPay = 0;
    let holidayWorkPay = 0;
    for (const shift of coach.workShifts) {
      workMinutes += shift.workMinutes;
      overtimeMinutes += shift.overtimeMinutes;
      nightMinutes += shift.nightMinutes;
      holidayMinutes += shift.holidayMinutes;
      basePay += Math.round((shift.workMinutes / 60) * wage);
      overtimePay += Math.round((shift.overtimeMinutes / 60) * bonusRate);
      nightPay += Math.round((shift.nightMinutes / 60) * bonusRate);
      holidayWorkPay += Math.round((shift.holidayMinutes / 60) * bonusRate);
    }

    const workHours = roundHours(workMinutes);
    const leaveCreditedHours = (coach.annualLeaveDays + holidayCount) * params.dailyContractHours;
    const weeklyRestCountedHours = Math.min(
      workMinutes / 60 + leaveCreditedHours,
      COACH_WEEKLY_REST_CAP_HOURS,
    );
    const weeklyRestPay = params.weeklyRestEligible
      ? Math.round(weeklyRestCountedHours * restRate)
      : 0;
    const paidHolidayPay = params.weeklyRestEligible
      ? Math.round(holidayCount * params.dailyContractHours * wage)
      : 0;
    const annualLeavePay = Math.ceil(coach.annualLeaveDays * params.dailyContractHours * wage);
    const extraPay = Math.round((coach.educationMinutes / 60) * wage);

    const total = basePay + overtimePay + nightPay + holidayWorkPay
      + weeklyRestPay + paidHolidayPay + annualLeavePay + extraPay;
    totalPay += total;

    return {
      coachId: coach.coachId,
      coachName: coach.coachName,
      hourlyWage: wage,
      dailyContractHours: params.dailyContractHours,
      weeklyRestEligible: params.weeklyRestEligible,
      workDays: coach.workShifts.length,
      workHours,
      overtimeHours: roundHours(overtimeMinutes),
      nightHours: roundHours(nightMinutes),
      holidayWorkHours: roundHours(holidayMinutes),
      annualLeaveDays: coach.annualLeaveDays,
      weeklyRestDays: coach.weeklyRestDays,
      educationHours: roundHours(coach.educationMinutes),
      weeklyRestCountedHours: Math.round(weeklyRestCountedHours * 100) / 100,
      basePay,
      overtimePay,
      nightPay,
      holidayWorkPay,
      weeklyRestPay,
      paidHolidayPay,
      annualLeavePay,
      extraPay,
      totalPay: total,
    };
  }).sort((a, b) => a.coachName.localeCompare(b.coachName, "ko"));

  return { rows, holidayCount, totalPay };
}
