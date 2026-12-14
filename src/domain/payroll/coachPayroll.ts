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
  HouseCoachPayroll,
  HouseCoachDayType,
  HouseCoachPayParams,
  HouseCoachShift,
} from "@/types";
import { resolveRate, type RateSheetValues } from "@/domain/payroll/rateSheet";
import { roundHours } from "@/domain/payroll/rateSheet";
import { MINUTES_PER_DAY, nightMinutesOnSpan, toMinutes } from "@/domain/schedule/timeMath";
import { round2 } from "@/domain/shared/rounding";
import { HOUSE_COACH_SHIFT_LABEL } from "@/constants";

/** 주휴수당 인정 시간 상한 (월 소정근로 174h = 주 40h 환산) */
const COACH_WEEKLY_REST_CAP_HOURS = 174;
/** 연장·야간·휴일 가산 배율 (통상임금의 50%) */
const COACH_BONUS_RATE_RATIO = 0.5;
/** 주휴수당 시급 비율 (시간비례 간이식 — 시급의 20%) */
const COACH_WEEKLY_REST_RATE_RATIO = 0.2;
const OVERTIME_THRESHOLD_MINUTES = 8 * 60;
/**
 * 휴게 분이 없는 근무의 휴게(분) — 레거시 문서 호환값. 급여는 휴게가 없으면 이만큼 공제하고, 근무 창도 휴게가 없는
 * 근무를 열면 이 값으로 보인다(같은 값이어야 "다시 저장해도 급여가 그대로"다). 휴게 0분은 키째 0으로 보낸다(A6-001).
 */
export const COACH_DEFAULT_BREAK_MINUTES = 60;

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

/**
 * 근무 1건의 근로/연장/야간/휴일 시간(분)을 계산한다.
 * 마커(주휴/연차/교육·회의)는 근로시간이 없으므로 전부 0.
 * 레거시 문서 호환: breakMinutes 없음 → `COACH_DEFAULT_BREAK_MINUTES`(60분, 기존 급여 계산과 동일), nightBreakMinutes 없음 → 0.
 */
export function calcCoachShiftHours(
  shift: Pick<HouseCoachShift,
    "date" | "startTime" | "endTime" | "isOvernightEnd" | "breakMinutes" | "nightBreakMinutes" | "dayType"
  >,
  holidaySet: Set<string>,
): CoachShiftHours {
  if (coachShiftDayType(shift) !== "work") return { ...ZERO_HOURS };

  const startMin = toMinutes(shift.startTime);
  const endMin = toMinutes(shift.endTime) + (shift.isOvernightEnd ? MINUTES_PER_DAY : 0);
  const rawMinutes = Math.max(0, endMin - startMin);
  const breakMinutes = Math.min(shift.breakMinutes ?? COACH_DEFAULT_BREAK_MINUTES, rawMinutes);
  const workMinutes = rawMinutes - breakMinutes;
  const overtimeMinutes = Math.max(0, workMinutes - OVERTIME_THRESHOLD_MINUTES);
  // 야간대는 timeMath가 정한다(시작일 0시부터 잇는 분 축 — 익일 06시까지).
  const nightRaw = nightMinutesOnSpan(startMin, endMin);
  const nightBreak = Math.min(shift.nightBreakMinutes ?? 0, breakMinutes, nightRaw);
  const nightMinutes = nightRaw - nightBreak;
  const holidayMinutes = holidaySet.has(shift.date) ? workMinutes : 0;

  return { rawMinutes, breakMinutes, workMinutes, overtimeMinutes, nightMinutes, holidayMinutes };
}

// ── 월별 급여 (엑셀 8개 항목) ────────────────────────────────────────────────

const DEFAULT_COACH_PAY_PARAMS: HouseCoachPayParams = {
  dailyContractHours: 8,
  weeklyRestEligible: true,
};

function resolveCoachPayParams(
  coachId: string,
  config: Pick<HouseCoachPayroll, "coachParams"> | null | undefined,
): HouseCoachPayParams {
  return config?.coachParams?.[coachId] ?? DEFAULT_COACH_PAY_PARAMS;
}

/** 지금 쓰는 코치별 급여 파라미터와, 프리셋 문서에 옛 사본이 남았는지(`legacy` — 관리자가 설정을 한 번 저장하면 지워진다). */
export interface CoachPayrollView {
  coachParams: Record<string, HouseCoachPayParams>;
  legacy: boolean;
}

/**
 * 급여 파라미터의 정본은 `settings/houseCoachPayroll`(관리자만 읽는다)이고, 그 문서가 아직 없으면 프리셋 문서
 * `settings/houseCoachConfig`의 옛 `coachParams`를 읽는다(설계 D3-06). 서버 저장의 '새로 넣은 코치' 판정과 관리자 화면이 함께 쓴다.
 */
export function resolveCoachPayroll(
  payroll: Pick<HouseCoachPayroll, "coachParams"> | null | undefined,
  config: Pick<HouseCoachConfig, "coachParams"> | null | undefined,
): CoachPayrollView {
  return {
    coachParams: payroll?.coachParams ?? config?.coachParams ?? {},
    legacy: config?.coachParams !== undefined,
  };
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

/** 분 → 시간(소수 2자리). 반올림 규칙은 rateSheet가 단일 출처다(예전 이름 roundHours는 rateSheet의 시간 반올림과 겹쳤다). */
function minutesToRoundedHours(minutes: number): number {
  return roundHours(minutes / 60);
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
  config: Pick<HouseCoachPayroll, "coachParams"> | null | undefined;
  rateSheet: RateSheetValues;
}): CoachPayrollSummary {
  const holidayCount = monthHolidayDates.length;
  let totalPay = 0;

  const rows = coaches.map((coach) => {
    const params = resolveCoachPayParams(coach.coachId, config);
    // 시급은 주거코치 종류 키 → 옛 인력 키 → 기본 시급(설계 D6-09 — 급여 표의 주거코치 줄과 같은 시급).
    const wage = resolveRate(coach.coachId, rateSheet, HOUSE_COACH_SHIFT_LABEL);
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

    const workHours = minutesToRoundedHours(workMinutes);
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
      overtimeHours: minutesToRoundedHours(overtimeMinutes),
      nightHours: minutesToRoundedHours(nightMinutes),
      holidayWorkHours: minutesToRoundedHours(holidayMinutes),
      annualLeaveDays: coach.annualLeaveDays,
      weeklyRestDays: coach.weeklyRestDays,
      educationHours: minutesToRoundedHours(coach.educationMinutes),
      weeklyRestCountedHours: round2(weeklyRestCountedHours),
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
