// src/domain/payroll/payrollCsv.ts
// 급여명세서 CSV 출력 — 계산이 아니라 표현이다. payroll.ts가 계산 결과를 주면
// 여기서 엑셀에서 열 수 있는 형태로 늘어놓는다. 금액은 화면과 같은 `applyPayrollRates` 하나에서 온다 —
// 주거코치 줄은 8항목 합(설계 D6-09).
import { csvRow } from "@/domain/shared/csv/core";
import { houseCoachDayTypeLabel } from "@/constants";
import type { CoachPayrollSummary } from "@/domain/payroll/coachPayroll";
import type { RateSheetValues } from "@/domain/payroll/rateSheet";
import {
  applyPayrollRates, payrollEntryAmount, type PayrollEntry, type PayrollPaySummary, type PayrollSummary,
} from "@/domain/payroll/payroll";
import type { HouseCoachPayroll } from "@/types";

const HOURS_HEADER = ["기본시간", "연장가산", "야간가산", "휴일가산", "지급환산시간"];

function entryService(entry: PayrollEntry): string {
  return entry.dayType && entry.dayType !== "work"
    ? `${entry.service}(${houseCoachDayTypeLabel(entry.dayType)})`
    : entry.service;
}

function detailLines(summary: PayrollSummary, sheet: RateSheetValues | undefined): string[] {
  return summary.entries.map((entry) => {
    const pay = sheet ? payrollEntryAmount(entry, sheet) : null;
    return csvRow([
      "상세", entry.date, entry.workerName, entryService(entry),
      entry.basicHours, entry.overtimeBonusHours, entry.nightBonusHours, entry.holidayBonusHours, entry.totalPayableHours,
      // 주거코치 근무는 건별 금액이 없다 — 아래 주거코치 월급여(8항목)로 낸다.
      ...(pay ? [pay.wage, pay.amount ?? "주거코치 월급여에 반영"] : []),
    ]);
  });
}

function summaryLines(summary: PayrollSummary, pay: PayrollPaySummary | null): string[] {
  if (!pay) {
    return [
      csvRow(["직원별", "직원", "건수", ...HOURS_HEADER]),
      ...summary.rows.map((row) => csvRow([
        "요약", row.workerName, row.entryCount,
        row.basicHours, row.overtimeBonusHours, row.nightBonusHours, row.holidayBonusHours, row.totalPayableHours,
      ])),
    ];
  }
  return [
    csvRow(["직원별", "직원", "급여 종류", "건수", ...HOURS_HEADER, "시급", "월급"]),
    ...pay.rows.map((row) => csvRow([
      "요약", row.workerName, row.payType, row.entryCount,
      row.basicHours, row.overtimeBonusHours, row.nightBonusHours, row.holidayBonusHours, row.totalPayableHours,
      row.hourlyWage, row.monthlyPay,
    ])),
  ];
}

function coachLines(coachPay: CoachPayrollSummary): string[] {
  if (coachPay.rows.length === 0) return [];
  return [
    "",
    `주거코치 월급여 (공휴일 ${coachPay.holidayCount}일 기준)`,
    csvRow([
      "주거코치", "근무일수", "근로시간", "연장", "야간", "휴일근로", "연차(일)", "소정근로(h/일)", "시급",
      "기본급", "연장수당", "야간수당", "휴일근로수당", "주휴수당", "유급휴일수당", "연차수당", "추가급여", "총급여",
    ]),
    ...coachPay.rows.map((row) => csvRow([
      row.coachName, row.workDays, row.workHours, row.overtimeHours, row.nightHours, row.holidayWorkHours,
      row.annualLeaveDays, row.dailyContractHours, row.hourlyWage,
      row.basePay, row.overtimePay, row.nightPay, row.holidayWorkPay, row.weeklyRestPay, row.paidHolidayPay,
      row.annualLeavePay, row.extraPay, row.totalPay,
    ])),
    csvRow(["합계", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", coachPay.totalPay]),
  ];
}

/** 시급을 주면 급여 표·합계·주거코치 표에 금액을 싣는다 — 화면 '총 월 지급액'과 같은 값. */
export function buildPayrollCsv(
  summary: PayrollSummary,
  period: { year: number; month: number },
  rates?: { sheet: RateSheetValues; coachConfig: Pick<HouseCoachPayroll, "coachParams"> | null | undefined },
): string {
  const pay = rates ? applyPayrollRates(summary, rates.sheet, rates.coachConfig) : null;
  return [
    `${period.year}년 ${period.month}월 급여명세서`,
    csvRow([
      "구분", "일자", "직원", "서비스", "기본시간", "연장가산(0.5x)", "야간가산(0.5x)", "휴일가산(0.5x)", "지급환산시간",
      ...(pay ? ["시급", "금액"] : []),
    ]),
    ...detailLines(summary, rates?.sheet),
    "",
    ...summaryLines(summary, pay),
    csvRow([
      "합계", "", "", "전체",
      summary.total.basicHours, summary.total.overtimeBonusHours, summary.total.nightBonusHours,
      summary.total.holidayBonusHours, summary.total.totalPayableHours,
      ...(pay ? ["", pay.totalPay] : []),
    ]),
    ...(pay ? coachLines(pay.coach) : []),
  ].join("\n");
}
