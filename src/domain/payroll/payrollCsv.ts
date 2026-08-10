// src/domain/payroll/payrollCsv.ts
// 급여명세서 CSV 출력 — 계산이 아니라 표현이다. payroll.ts가 계산 결과를 주면
// 여기서 엑셀에서 열 수 있는 형태로 늘어놓는다(예전에는 계산과 한 파일에 있었다).
import { csvRow } from "@/domain/shared/csv/core";
import { HOUSE_COACH_DAY_TYPE_LABELS } from "@/constants";
import type { CoachPayrollSummary } from "@/domain/payroll/coachPayroll";
import { calcAmount, resolveRate, type RateSheetValues } from "@/domain/payroll/rateSheet";
import { applyPayrollRates, type PayrollSummary } from "@/domain/payroll/payroll";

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
