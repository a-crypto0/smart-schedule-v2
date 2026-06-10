import type { HouseCoachShift, Schedule } from "@/types";
import { calcBreakMinutes } from "./workCalculation";
import { calcAmount, resolveRate, type RateSheetValues } from "./rateSheet";

const PAYROLL_SCHEDULE_SERVICES = new Set(["돌봄코치", "일용근로"]);

interface PayrollSegment {
  date: string;
  startMin: number;
  endMin: number;
  rawMinutes: number;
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
  nightBonusHours: number;
  holidayBonusHours: number;
  totalPayableHours: number;
}

export interface PayrollSummaryRow {
  workerId: string;
  workerName: string;
  entryCount: number;
  rawHours: number;
  breakHours: number;
  basicHours: number;
  nightBonusHours: number;
  holidayBonusHours: number;
  totalPayableHours: number;
  entries: PayrollEntry[];
}

export interface PayrollSummary {
  rows: PayrollSummaryRow[];
  entries: PayrollEntry[];
  total: Omit<PayrollSummaryRow, "workerId" | "workerName" | "entries">;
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

function premiumMinutes(segments: PayrollSegment[], holidaySet: Set<string>) {
  return segments.reduce((acc, segment) => {
    acc.night += nightMinutes(segment) * 0.5;
    if (holidaySet.has(segment.date) || isSunday(segment.date)) {
      acc.holiday += segment.rawMinutes * 0.5;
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
  const premiums = premiumMinutes(segments, holidaySet);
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
    nightBonusHours,
    holidayBonusHours,
    totalPayableHours: roundHours(basicHours + nightBonusHours + holidayBonusHours),
  };
}

export function calcPayrollEntryFromHouseCoachShift(
  shift: HouseCoachShift,
  holidaySet: Set<string>,
): PayrollEntry {
  const segments = splitAtMidnight(
    shift.date,
    shift.startTime,
    shift.endTime,
    shift.isOvernightEnd,
  );
  const rawMinutes = segments.reduce((sum, segment) => sum + segment.rawMinutes, 0);
  const breakMinutes = shift.breakMinutes ?? 60;
  const premiums = premiumMinutes(segments, holidaySet);
  const basicHours = hours(Math.max(0, rawMinutes - breakMinutes));
  const nightBonusHours = hours(premiums.night);
  const holidayBonusHours = hours(premiums.holiday);

  return {
    id: shift.id,
    source: "houseCoachShift",
    date: shift.date,
    workerId: shift.coachId,
    workerName: shift.coachName,
    service: "주거코치",
    rawHours: hours(rawMinutes),
    breakHours: hours(breakMinutes),
    basicHours,
    nightBonusHours,
    holidayBonusHours,
    totalPayableHours: roundHours(basicHours + nightBonusHours + holidayBonusHours),
  };
}

function emptyTotal(): PayrollSummary["total"] {
  return {
    entryCount: 0,
    rawHours: 0,
    breakHours: 0,
    basicHours: 0,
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
  total.nightBonusHours = roundHours(total.nightBonusHours + entry.nightBonusHours);
  total.holidayBonusHours = roundHours(total.holidayBonusHours + entry.holidayBonusHours);
  total.totalPayableHours = roundHours(total.totalPayableHours + entry.totalPayableHours);
}

export function summarizePayroll({
  schedules,
  houseCoachShifts,
  holidaySet,
}: {
  schedules: Schedule[];
  houseCoachShifts: HouseCoachShift[];
  holidaySet: Set<string>;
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

  return {
    entries,
    rows: [...rowsByWorker.values()].sort((a, b) => a.workerName.localeCompare(b.workerName, "ko")),
    total,
  };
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
): string {
  const withPay = Boolean(sheet);
  const pay = sheet ? applyPayrollRates(summary, sheet) : null;
  const payByWorker = new Map(pay?.rows.map((row) => [row.workerId, row]) ?? []);

  const lines = [
    `${period.year}년 ${period.month}월 급여명세서`,
    csvRow([
      "구분", "일자", "직원", "서비스", "기본시간", "야간가산(0.5x)", "휴일가산(0.5x)", "지급환산시간",
      ...(withPay ? ["시급", "금액"] : []),
    ]),
  ];

  for (const entry of summary.entries) {
    const wage = sheet ? resolveRate(entry.workerId, sheet) : 0;
    lines.push(csvRow([
      "상세",
      entry.date,
      entry.workerName,
      entry.service,
      entry.basicHours,
      entry.nightBonusHours,
      entry.holidayBonusHours,
      entry.totalPayableHours,
      ...(withPay ? [wage, calcAmount(entry.totalPayableHours, wage)] : []),
    ]));
  }

  lines.push("");
  lines.push(csvRow([
    "직원별", "직원", "건수", "기본시간", "야간가산", "휴일가산", "지급환산시간",
    ...(withPay ? ["시급", "월급"] : []),
  ]));
  for (const row of summary.rows) {
    const payRow = payByWorker.get(row.workerId);
    lines.push(csvRow([
      "요약",
      row.workerName,
      row.entryCount,
      row.basicHours,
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
    summary.total.nightBonusHours,
    summary.total.holidayBonusHours,
    summary.total.totalPayableHours,
    ...(withPay ? ["", pay?.totalPay ?? 0] : []),
  ]));

  return lines.join("\n");
}
