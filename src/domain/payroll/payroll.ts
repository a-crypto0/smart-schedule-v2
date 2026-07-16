import type { HouseCoachDayType, HouseCoachShift, Schedule } from "@/types";
import { HOUSE_COACH_DAY_TYPE_LABELS } from "@/constants";
import { calcBreakMinutes } from "@/domain/schedule/workCalculation";
import {
  calcCoachShiftHours,
  coachShiftDayType,
  type CoachMonthlyInput,
  type CoachPayrollSummary,
} from "@/domain/payroll/coachPayroll";
import { calcAmount, resolveRate, type RateSheetValues } from "@/domain/payroll/rateSheet";

const PAYROLL_SCHEDULE_SERVICES = new Set(["돌봄코치", "일용근로"]);

interface PayrollSegment {
  date: string;
  startMin: number;
  endMin: number;
  rawMinutes: number;
}

/** 주거코치 work 근무의 원시 시간(분) — 코치 월급여(coachPayroll)가 근무 단위로 재계산할 때 쓴다 */
export interface CoachWorkMinutes {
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

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + 1));
  return value.toISOString().slice(0, 10);
}

function overlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function splitAtMidnight(
  date: string,
  startTime: string,
  endTime: string,
  isOvernightEnd: boolean,
): PayrollSegment[] {
  const startMin = toMinutes(startTime);
  const endMin = toMinutes(endTime);
  if (!isOvernightEnd) {
    return [{ date, startMin, endMin, rawMinutes: Math.max(0, endMin - startMin) }];
  }

  const segments: PayrollSegment[] = [];
  if (startMin < 1440) {
    segments.push({ date, startMin, endMin: 1440, rawMinutes: 1440 - startMin });
  }
  if (endMin > 0) {
    segments.push({ date: nextDate(date), startMin: 0, endMin, rawMinutes: endMin });
  }
  return segments;
}

function nightMinutes(segment: PayrollSegment): number {
  return overlap(segment.startMin, segment.endMin, 1320, 1440)
    + overlap(segment.startMin, segment.endMin, 0, 360);
}

function isSunday(date: string): boolean {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).getDay() === 0;
}

function roundHours(hours: number): number {
  return Math.round(hours * 100) / 100;
}

function hours(minutes: number): number {
  return roundHours(minutes / 60);
}

function premiumMinutes(segments: PayrollSegment[], holidaySet: Set<string>, breakMinutes: number) {
  const totalRawMinutes = segments.reduce((sum, segment) => sum + segment.rawMinutes, 0);
  return segments.reduce((acc, segment) => {
    acc.night += nightMinutes(segment) * 0.5;
    if (holidaySet.has(segment.date) || isSunday(segment.date)) {
      const allocatedBreak = totalRawMinutes > 0
        ? breakMinutes * (segment.rawMinutes / totalRawMinutes)
        : 0;
      acc.holiday += Math.max(0, segment.rawMinutes - allocatedBreak) * 0.5;
    }
    return acc;
  }, { night: 0, holiday: 0 });
}

export function calcPayrollEntryFromSchedule(
  schedule: Schedule,
  holidaySet: Set<string>,
): PayrollEntry | null {
  if (!PAYROLL_SCHEDULE_SERVICES.has(schedule.service)) return null;

  const segments = splitAtMidnight(
    schedule.date,
    schedule.startTime,
    schedule.endTime,
    schedule.isOvernightEnd ?? false,
  );
  const rawMinutes = segments.reduce((sum, segment) => sum + segment.rawMinutes, 0);
  const breakMinutes = calcBreakMinutes(rawMinutes, schedule.service);
  const premiums = premiumMinutes(segments, holidaySet, breakMinutes);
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
    service: "주거코치",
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

export interface PayrollPayRow extends PayrollSummaryRow {
  hourlyWage: number;   // 적용된 시급
  monthlyPay: number;   // 지급환산시간 × 시급 (원)
}

export interface PayrollPaySummary {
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

function csvCell(value: string | number): string {
  const text = String(value);
  if (!/[",\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function csvRow(cells: Array<string | number>): string {
  return cells.map(csvCell).join(",");
}

export function buildPayrollCsv(
  summary: PayrollSummary,
  period: { year: number; month: number },
  sheet?: RateSheetValues,
  coachPay?: CoachPayrollSummary,
): string {
  const withPay = Boolean(sheet);
  const pay = sheet ? applyPayrollRates(summary, sheet) : null;
  const payByWorker = new Map(pay?.rows.map((row) => [row.workerId, row]) ?? []);

  const lines = [
    `${period.year}년 ${period.month}월 급여명세서`,
    csvRow([
      "구분", "일자", "직원", "서비스", "기본시간", "연장가산(0.5x)", "야간가산(0.5x)", "휴일가산(0.5x)", "지급환산시간",
      ...(withPay ? ["시급", "금액"] : []),
    ]),
  ];

  for (const entry of summary.entries) {
    const wage = sheet ? resolveRate(entry.workerId, sheet) : 0;
    lines.push(csvRow([
      "상세",
      entry.date,
      entry.workerName,
      entry.dayType && entry.dayType !== "work"
        ? `${entry.service}(${HOUSE_COACH_DAY_TYPE_LABELS[entry.dayType] ?? entry.dayType})`
        : entry.service,
      entry.basicHours,
      entry.overtimeBonusHours,
      entry.nightBonusHours,
      entry.holidayBonusHours,
      entry.totalPayableHours,
      ...(withPay ? [wage, calcAmount(entry.totalPayableHours, wage)] : []),
    ]));
  }

  lines.push("");
  lines.push(csvRow([
    "직원별", "직원", "건수", "기본시간", "연장가산", "야간가산", "휴일가산", "지급환산시간",
    ...(withPay ? ["시급", "월급"] : []),
  ]));
  for (const row of summary.rows) {
    const payRow = payByWorker.get(row.workerId);
    lines.push(csvRow([
      "요약",
      row.workerName,
      row.entryCount,
      row.basicHours,
      row.overtimeBonusHours,
      row.nightBonusHours,
      row.holidayBonusHours,
      row.totalPayableHours,
      ...(withPay ? [payRow?.hourlyWage ?? 0, payRow?.monthlyPay ?? 0] : []),
    ]));
  }

  lines.push(csvRow([
    "합계",
    "",
    "",
    "전체",
    summary.total.basicHours,
    summary.total.overtimeBonusHours,
    summary.total.nightBonusHours,
    summary.total.holidayBonusHours,
    summary.total.totalPayableHours,
    ...(withPay ? ["", pay?.totalPay ?? 0] : []),
  ]));

  if (coachPay && coachPay.rows.length > 0) {
    lines.push("");
    lines.push(`주거코치 월급여 (공휴일 ${coachPay.holidayCount}일 기준)`);
    lines.push(csvRow([
      "주거코치", "근무일수", "근로시간", "연장", "야간", "휴일근로", "연차(일)", "소정근로(h/일)", "시급",
      "기본급", "연장수당", "야간수당", "휴일근로수당", "주휴수당", "유급휴일수당", "연차수당", "추가급여", "총급여",
    ]));
    for (const row of coachPay.rows) {
      lines.push(csvRow([
        row.coachName,
        row.workDays,
        row.workHours,
        row.overtimeHours,
        row.nightHours,
        row.holidayWorkHours,
        row.annualLeaveDays,
        row.dailyContractHours,
        row.hourlyWage,
        row.basePay,
        row.overtimePay,
        row.nightPay,
        row.holidayWorkPay,
        row.weeklyRestPay,
        row.paidHolidayPay,
        row.annualLeavePay,
        row.extraPay,
        row.totalPay,
      ]));
    }
    lines.push(csvRow([
      "합계", "", "", "", "", "", "", "", "",
      "", "", "", "", "", "", "", "",
      coachPay.totalPay,
    ]));
  }

  return lines.join("\n");
}
