// src/domain/payroll/selfPay.ts
// 자부담 비용 집계 — 대상자별 자부담 시간을 모아 시급(단가)으로 월 비용을 계산한다.
// 자부담은 활동지원과 동일 계산식(휴게 공제 없음 + 가산 일 4h 캡)을 따르며,
// 가산 일 4h 캡은 같은 근무자·같은 날짜의 활동지원과 합산해 적용한다(활동지원 우선).
import type { Schedule } from "@/types";
import { allocateTypeADayBonusMinutes, calcWork } from "@/domain/schedule/workCalculation";
import { calcAmount, resolveRate, type RateSheetValues } from "@/domain/payroll/rateSheet";

const SELF_PAY_SERVICE = "자부담";

function roundHours(hours: number): number {
  return Math.round(hours * 100) / 100;
}

export interface SelfPayEntry {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  clientId: string;
  clientName: string;
  workerId: string;
  workerName: string;
  basicHours: number;   // 휴게 공제 없는 실시간
  bonusHours: number;   // 야간/휴일/일요일 가산 (같은 근무자의 같은 날 활동지원과 합산 일 4h 캡)
  totalHours: number;   // basicHours + bonusHours (자부담 청구 시간)
}

export interface SelfPaySummaryRow {
  clientId: string;
  clientName: string;
  entryCount: number;
  basicHours: number;
  bonusHours: number;
  totalHours: number;
  entries: SelfPayEntry[];
}

export interface SelfPaySummary {
  rows: SelfPaySummaryRow[];
  entries: SelfPayEntry[];
  total: Omit<SelfPaySummaryRow, "clientId" | "clientName" | "entries">;
}

export function calcSelfPayEntry(
  schedule: Schedule,
  holidaySet: Set<string>,
  // 같은 근무자·같은 날짜의 활동지원과 가산 일 4h 캡을 공유 배분한 인정 가산 분.
  // 생략하면 이 근무 단독 기준(calcWork)으로 계산한다.
  allocatedBonusMinutes?: number,
): SelfPayEntry | null {
  if (schedule.service !== SELF_PAY_SERVICE) return null;

  const result = calcWork({
    date: schedule.date,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    service: SELF_PAY_SERVICE,
    isOvernightEnd: schedule.isOvernightEnd ?? false,
    splitBonusAtMidnight: schedule.splitBonusAtMidnight ?? false,
  }, holidaySet);

  const basicHours = roundHours(result.effectiveHours);
  const bonusHours = roundHours((allocatedBonusMinutes ?? result.bonusMinutes) / 60);

  return {
    id: schedule.id,
    date: schedule.date,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    isOvernightEnd: schedule.isOvernightEnd ?? false,
    clientId: schedule.clientId,
    clientName: schedule.clientName,
    workerId: schedule.workerId,
    workerName: schedule.workerName,
    basicHours,
    bonusHours,
    totalHours: roundHours(basicHours + bonusHours),
  };
}

function emptyTotal(): SelfPaySummary["total"] {
  return { entryCount: 0, basicHours: 0, bonusHours: 0, totalHours: 0 };
}

function addEntry(total: SelfPaySummary["total"], entry: SelfPayEntry) {
  total.entryCount += 1;
  total.basicHours = roundHours(total.basicHours + entry.basicHours);
  total.bonusHours = roundHours(total.bonusHours + entry.bonusHours);
  total.totalHours = roundHours(total.totalHours + entry.totalHours);
}

export function summarizeSelfPay({
  schedules,
  holidaySet,
  outputRange,
}: {
  schedules: Schedule[];  // 자부담 외 근무 포함 가능 — 활동지원은 가산 캡 공유 계산에 쓰인다
  holidaySet: Set<string>;
  outputRange?: { from: string; to: string };
}): SelfPaySummary {
  const bonusAllocation = allocateTypeADayBonusMinutes(schedules, holidaySet);
  const entries = schedules
    .map((schedule) => calcSelfPayEntry(schedule, holidaySet, bonusAllocation.get(schedule.id)))
    .filter((entry): entry is SelfPayEntry => entry !== null)
    // 월경계 가산 배분에는 앞뒤 달 형제 근무를 사용하되 명세서에는 조회 월만 표시한다.
    .filter((entry) => !outputRange || (entry.date >= outputRange.from && entry.date <= outputRange.to))
    .sort((a, b) => {
      const byClient = a.clientName.localeCompare(b.clientName, "ko");
      if (byClient !== 0) return byClient;
      return a.date.localeCompare(b.date);
    });

  const total = emptyTotal();
  const rowsByClient = new Map<string, SelfPaySummaryRow>();

  for (const entry of entries) {
    addEntry(total, entry);
    const row = rowsByClient.get(entry.clientId) ?? {
      clientId: entry.clientId,
      clientName: entry.clientName,
      entries: [],
      ...emptyTotal(),
    };
    row.entries.push(entry);
    addEntry(row, entry);
    rowsByClient.set(entry.clientId, row);
  }

  return {
    entries,
    rows: [...rowsByClient.values()].sort((a, b) => a.clientName.localeCompare(b.clientName, "ko")),
    total,
  };
}

// ── 시급(단가) 적용 (월 비용 계산) ───────────────────────────────────────────

export interface SelfPayCostRow extends SelfPaySummaryRow {
  hourlyRate: number;    // 적용된 시급(단가)
  monthlyCost: number;   // 청구 시간 × 시급 (원)
}

export interface SelfPayCostSummary {
  rows: SelfPayCostRow[];
  totalCost: number;
}

/** 대상자별 자부담 시간에 시급을 적용해 월 비용을 계산한다. */
export function applySelfPayRates(summary: SelfPaySummary, sheet: RateSheetValues): SelfPayCostSummary {
  let totalCost = 0;
  const rows = summary.rows.map((row) => {
    const hourlyRate = resolveRate(row.clientId, sheet);
    const monthlyCost = calcAmount(row.totalHours, hourlyRate);
    totalCost += monthlyCost;
    return { ...row, hourlyRate, monthlyCost };
  });
  return { rows, totalCost };
}

// ── 지원인력별 지급 집계 ──────────────────────────────────────────────────────
// 자부담은 대상자에게 청구하지만 실제 근무는 지원인력이 수행하므로,
// "누구에게 얼마를 지급할지"를 위해 같은 청구액을 근무 수행자(지원인력) 기준으로 재집계한다.
// 각 근무 금액은 대상자별 시급을 적용하므로 지원인력 합계 = 대상자 합계와 일치한다.

export interface SelfPayWorkerEntry extends SelfPayEntry {
  amount: number;   // 이 근무의 지급액 (청구시간 × 대상자 시급)
}

export interface SelfPayWorkerRow {
  workerId: string;
  workerName: string;
  entryCount: number;
  basicHours: number;
  bonusHours: number;
  totalHours: number;
  amount: number;   // 지원인력 지급액 합계
  entries: SelfPayWorkerEntry[];
}

export interface SelfPayWorkerSummary {
  rows: SelfPayWorkerRow[];
  totalAmount: number;
}

export function groupSelfPayByWorker(summary: SelfPaySummary, sheet: RateSheetValues): SelfPayWorkerSummary {
  const rowsByWorker = new Map<string, SelfPayWorkerRow>();
  let totalAmount = 0;

  for (const entry of summary.entries) {
    const amount = calcAmount(entry.totalHours, resolveRate(entry.clientId, sheet));
    totalAmount += amount;

    const row = rowsByWorker.get(entry.workerId) ?? {
      workerId: entry.workerId,
      workerName: entry.workerName,
      entryCount: 0,
      basicHours: 0,
      bonusHours: 0,
      totalHours: 0,
      amount: 0,
      entries: [],
    };
    row.entryCount += 1;
    row.basicHours = roundHours(row.basicHours + entry.basicHours);
    row.bonusHours = roundHours(row.bonusHours + entry.bonusHours);
    row.totalHours = roundHours(row.totalHours + entry.totalHours);
    row.amount += amount;
    row.entries.push({ ...entry, amount });
    rowsByWorker.set(entry.workerId, row);
  }

  for (const row of rowsByWorker.values()) {
    row.entries.sort((a, b) => {
      const byDate = a.date.localeCompare(b.date);
      return byDate !== 0 ? byDate : a.clientName.localeCompare(b.clientName, "ko");
    });
  }

  return {
    rows: [...rowsByWorker.values()].sort((a, b) => a.workerName.localeCompare(b.workerName, "ko")),
    totalAmount,
  };
}

function csvCell(value: string | number): string {
  const text = String(value);
  if (!/[",\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function csvRow(cells: Array<string | number>): string {
  return cells.map(csvCell).join(",");
}

export function buildSelfPayCsv(
  summary: SelfPaySummary,
  period: { year: number; month: number },
  sheet?: RateSheetValues,
): string {
  const withCost = Boolean(sheet);
  const cost = sheet ? applySelfPayRates(summary, sheet) : null;
  const costByClient = new Map(cost?.rows.map((row) => [row.clientId, row]) ?? []);

  const lines = [
    `${period.year}년 ${period.month}월 자부담 명세서`,
    csvRow([
      "구분", "일자", "대상자", "지원인력", "기본시간", "가산시간", "청구시간",
      ...(withCost ? ["시급", "금액"] : []),
    ]),
  ];

  for (const entry of summary.entries) {
    const rate = sheet ? resolveRate(entry.clientId, sheet) : 0;
    lines.push(csvRow([
      "상세",
      entry.date,
      entry.clientName,
      entry.workerName,
      entry.basicHours,
      entry.bonusHours,
      entry.totalHours,
      ...(withCost ? [rate, calcAmount(entry.totalHours, rate)] : []),
    ]));
  }

  lines.push("");
  lines.push(csvRow([
    "대상자별", "대상자", "건수", "기본시간", "가산시간", "청구시간",
    ...(withCost ? ["시급", "월 비용"] : []),
  ]));
  for (const row of summary.rows) {
    const costRow = costByClient.get(row.clientId);
    lines.push(csvRow([
      "요약",
      row.clientName,
      row.entryCount,
      row.basicHours,
      row.bonusHours,
      row.totalHours,
      ...(withCost ? [costRow?.hourlyRate ?? 0, costRow?.monthlyCost ?? 0] : []),
    ]));
  }

  lines.push("");
  lines.push(csvRow([
    "지원인력별", "지원인력", "건수", "기본시간", "가산시간", "청구시간",
    ...(withCost ? ["지급액"] : []),
  ]));
  const workerSummary = groupSelfPayByWorker(summary, sheet ?? { defaultRate: 0, rates: {} });
  for (const row of workerSummary.rows) {
    lines.push(csvRow([
      "지급",
      row.workerName,
      row.entryCount,
      row.basicHours,
      row.bonusHours,
      row.totalHours,
      ...(withCost ? [row.amount] : []),
    ]));
  }

  lines.push(csvRow([
    "합계",
    "",
    "전체",
    "",
    summary.total.basicHours,
    summary.total.bonusHours,
    summary.total.totalHours,
    ...(withCost ? ["", cost?.totalCost ?? 0] : []),
  ]));

  return lines.join("\n");
}
