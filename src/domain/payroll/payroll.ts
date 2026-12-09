// src/domain/payroll/payroll.ts
// 급여 계산 — 시간 산수는 domain/schedule/timeMath, 야간·휴일 가산은 workCalculation의 근로기준법 가산
// (`getStatutoryPremiumSegments` — 능력표를 본다)을 공유한다. 예전에는 둘 다 따로 구현했다(A2-039).
import { splitAtMidnight } from "@/domain/schedule/timeMath";
import type { HouseCoachDayType, HouseCoachShift, Schedule } from "@/types";
import { calcBreakMinutes, getStatutoryPremiumSegments } from "@/domain/schedule/workCalculation";
import { isPayrollService } from "@/domain/service/serviceRegistry";
import {
  calcCoachShiftHours,
  coachShiftDayType,
  type CoachMonthlyInput,
} from "@/domain/payroll/coachPayroll";
import { calcAmount, resolveRate, roundHours, type RateSheetValues } from "@/domain/payroll/rateSheet";
import { HOUSE_COACH_SHIFT_LABEL } from "@/constants";


/** 주거코치 work 근무의 원시 시간(분) — 코치 월급여(coachPayroll)가 근무 단위로 재계산할 때 쓴다 */
interface CoachWorkMinutes {
  workMinutes: number;
  overtimeMinutes: number;
  nightMinutes: number;
  holidayMinutes: number;
}

export interface PayrollEntry {
  id: string;
  source: "schedule" | "houseCoachShift";
  date: string;
  workerId: string;
  workerName: string;
  service: string;
  rawHours: number;
  breakHours: number;
  basicHours: number;
  overtimeBonusHours: number;
  nightBonusHours: number;
  holidayBonusHours: number;
  totalPayableHours: number;
  /** 주거코치 전용 — work 외 마커(주휴/연차/교육·회의) 구분. 없으면 work */
  dayType?: HouseCoachDayType;
  /** 주거코치 work 근무 전용 원시 분 */
  coachWork?: CoachWorkMinutes;
  /** dayType === "education" 전용 */
  educationMinutes?: number;
}

export interface PayrollSummaryRow {
  workerId: string;
  workerName: string;
  entryCount: number;
  rawHours: number;
  breakHours: number;
  basicHours: number;
  overtimeBonusHours: number;
  nightBonusHours: number;
  holidayBonusHours: number;
  totalPayableHours: number;
  entries: PayrollEntry[];
}

export interface PayrollSummary {
  rows: PayrollSummaryRow[];
  entries: PayrollEntry[];
  total: Omit<PayrollSummaryRow, "workerId" | "workerName" | "entries">;
  /** 조회 월 범위 내 공휴일 — 유급휴일수당·주휴수당 인정시간 계산용 */
  monthHolidayDates: string[];
}

function hours(minutes: number): number {
  return roundHours(minutes / 60);
}

/**
 * 근무 1건의 야간·휴일 가산 분 — 근무 계산(calcWork)의 근로기준법 가산과 같은 식을 항목별로 나눠 합한다.
 * 휴일 가산은 휴게를 세그먼트 raw 비율로 안분한 실근로 기준이고, 일요일 배수는 능력표가 정한다.
 */
function premiumMinutes(schedule: Schedule, holidaySet: Set<string>): { night: number; holiday: number } {
  return getStatutoryPremiumSegments({
    date: schedule.date,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    service: schedule.service,
    isOvernightEnd: schedule.isOvernightEnd ?? false,
  }, holidaySet).reduce((acc, segment) => {
    acc.night += segment.nightBonusMinutes;
    acc.holiday += segment.holidayBonusMinutes;
    return acc;
  }, { night: 0, holiday: 0 });
}

export function calcPayrollEntryFromSchedule(
  schedule: Schedule,
  holidaySet: Set<string>,
): PayrollEntry | null {
  if (!isPayrollService(schedule.service)) return null;

  const segments = splitAtMidnight(
    schedule.date,
    schedule.startTime,
    schedule.endTime,
    schedule.isOvernightEnd ?? false,
  );
  const rawMinutes = segments.reduce((sum, segment) => sum + segment.rawMinutes, 0);
  const breakMinutes = calcBreakMinutes(rawMinutes, schedule.service, schedule.date);
  const premiums = premiumMinutes(schedule, holidaySet);
  const basicHours = roundHours(schedule.hours);
  const nightBonusHours = hours(premiums.night);
  const holidayBonusHours = hours(premiums.holiday);

  return {
    id: schedule.id,
    source: "schedule",
    date: schedule.date,
    workerId: schedule.workerId,
    workerName: schedule.workerName,
    service: schedule.service,
    rawHours: hours(rawMinutes),
    breakHours: hours(breakMinutes),
    basicHours,
    overtimeBonusHours: 0,
    nightBonusHours,
    holidayBonusHours,
    totalPayableHours: roundHours(basicHours + nightBonusHours + holidayBonusHours),
  };
}

// 주거코치는 격일제 규칙으로 계산한다(coachPayroll.calcCoachShiftHours):
// 일요일 무가산, 휴일은 시작일 귀속, 야간은 야간대 휴게 공제, 8h 초과 연장 가산.
// 주휴/연차/교육·회의 마커는 시간 0인 기록으로 남겨 월급여 집계(연차수당 등)에 쓴다.
export function calcPayrollEntryFromHouseCoachShift(
  shift: HouseCoachShift,
  holidaySet: Set<string>,
): PayrollEntry {
  const dayType = coachShiftDayType(shift);
  const base = {
    id: shift.id,
    source: "houseCoachShift" as const,
    date: shift.date,
    workerId: shift.coachId,
    workerName: shift.coachName,
    service: HOUSE_COACH_SHIFT_LABEL,
  };

  if (dayType !== "work") {
    return {
      ...base,
      rawHours: 0,
      breakHours: 0,
      basicHours: 0,
      overtimeBonusHours: 0,
      nightBonusHours: 0,
      holidayBonusHours: 0,
      totalPayableHours: 0,
      dayType,
      ...(dayType === "education" && { educationMinutes: shift.educationMinutes ?? 0 }),
    };
  }

  const coachHours = calcCoachShiftHours(shift, holidaySet);
  const basicHours = hours(coachHours.workMinutes);
  const overtimeBonusHours = hours(coachHours.overtimeMinutes * 0.5);
  const nightBonusHours = hours(coachHours.nightMinutes * 0.5);
  const holidayBonusHours = hours(coachHours.holidayMinutes * 0.5);

  return {
    ...base,
    rawHours: hours(coachHours.rawMinutes),
    breakHours: hours(coachHours.breakMinutes),
    basicHours,
    overtimeBonusHours,
    nightBonusHours,
    holidayBonusHours,
    totalPayableHours: roundHours(basicHours + overtimeBonusHours + nightBonusHours + holidayBonusHours),
    coachWork: {
      workMinutes: coachHours.workMinutes,
      overtimeMinutes: coachHours.overtimeMinutes,
      nightMinutes: coachHours.nightMinutes,
      holidayMinutes: coachHours.holidayMinutes,
    },
  };
}

function emptyTotal(): PayrollSummary["total"] {
  return {
    entryCount: 0,
    rawHours: 0,
    breakHours: 0,
    basicHours: 0,
    overtimeBonusHours: 0,
    nightBonusHours: 0,
    holidayBonusHours: 0,
    totalPayableHours: 0,
  };
}

function addEntry(total: PayrollSummary["total"], entry: PayrollEntry) {
  total.entryCount += 1;
  total.rawHours = roundHours(total.rawHours + entry.rawHours);
  total.breakHours = roundHours(total.breakHours + entry.breakHours);
  total.basicHours = roundHours(total.basicHours + entry.basicHours);
  total.overtimeBonusHours = roundHours(total.overtimeBonusHours + entry.overtimeBonusHours);
  total.nightBonusHours = roundHours(total.nightBonusHours + entry.nightBonusHours);
  total.holidayBonusHours = roundHours(total.holidayBonusHours + entry.holidayBonusHours);
  total.totalPayableHours = roundHours(total.totalPayableHours + entry.totalPayableHours);
}

export function summarizePayroll({
  schedules,
  houseCoachShifts,
  holidaySet,
  monthRange,
}: {
  schedules: Schedule[];
  houseCoachShifts: HouseCoachShift[];
  holidaySet: Set<string>;
  /** 조회 월 범위 — 지정 시 monthHolidayDates(유급휴일수당용)를 채운다 */
  monthRange?: { from: string; to: string };
}): PayrollSummary {
  const entries = [
    ...schedules
      .map((schedule) => calcPayrollEntryFromSchedule(schedule, holidaySet))
      .filter((entry): entry is PayrollEntry => entry !== null),
    ...houseCoachShifts.map((shift) => calcPayrollEntryFromHouseCoachShift(shift, holidaySet)),
  ].sort((a, b) => {
    const byWorker = a.workerName.localeCompare(b.workerName, "ko");
    if (byWorker !== 0) return byWorker;
    return a.date.localeCompare(b.date);
  });

  const total = emptyTotal();
  const rowsByWorker = new Map<string, PayrollSummaryRow>();

  for (const entry of entries) {
    addEntry(total, entry);
    const key = entry.workerId;
    const row = rowsByWorker.get(key) ?? {
      workerId: entry.workerId,
      workerName: entry.workerName,
      entries: [],
      ...emptyTotal(),
    };
    row.entries.push(entry);
    addEntry(row, entry);
    rowsByWorker.set(key, row);
  }

  const monthHolidayDates = monthRange
    ? [...holidaySet].filter((date) => date >= monthRange.from && date <= monthRange.to).sort()
    : [];

  return {
    entries,
    rows: [...rowsByWorker.values()].sort((a, b) => a.workerName.localeCompare(b.workerName, "ko")),
    total,
    monthHolidayDates,
  };
}

/**
 * PayrollSummary(서버 캐시 결과)에서 주거코치 월급여 계산 입력을 뽑아낸다.
 * 주거코치 기록이 1건이라도 있는 사람만 포함한다(마커만 있어도 포함 — 연차수당 지급 대상).
 */
export function buildCoachMonthlyInputs(summary: PayrollSummary): CoachMonthlyInput[] {
  const byCoach = new Map<string, CoachMonthlyInput>();
  for (const entry of summary.entries) {
    if (entry.source !== "houseCoachShift") continue;
    const input = byCoach.get(entry.workerId) ?? {
      coachId: entry.workerId,
      coachName: entry.workerName,
      workShifts: [],
      annualLeaveDays: 0,
      weeklyRestDays: 0,
      educationMinutes: 0,
    };
    const dayType = entry.dayType ?? "work";
    if (dayType === "work" && entry.coachWork) {
      input.workShifts.push(entry.coachWork);
    } else if (dayType === "annualLeave") {
      input.annualLeaveDays += 1;
    } else if (dayType === "weeklyRest") {
      input.weeklyRestDays += 1;
    } else if (dayType === "education") {
      input.educationMinutes += entry.educationMinutes ?? 0;
    }
    byCoach.set(entry.workerId, input);
  }
  return [...byCoach.values()];
}

// ── 시급 적용 (월급 계산) ────────────────────────────────────────────────────

interface PayrollPayRow extends PayrollSummaryRow {
  hourlyWage: number;   // 적용된 시급
  monthlyPay: number;   // 지급환산시간 × 시급 (원)
}

interface PayrollPaySummary {
  rows: PayrollPayRow[];
  totalPay: number;     // 전체 월급 합계 (원)
}

/** 직원별 지급환산시간에 시급을 적용해 월급을 계산한다. */
export function applyPayrollRates(summary: PayrollSummary, sheet: RateSheetValues): PayrollPaySummary {
  let totalPay = 0;
  const rows = summary.rows.map((row) => {
    const hourlyWage = resolveRate(row.workerId, sheet);
    const monthlyPay = calcAmount(row.totalPayableHours, hourlyWage);
    totalPay += monthlyPay;
    return { ...row, hourlyWage, monthlyPay };
  });
  return { rows, totalPay };
}
