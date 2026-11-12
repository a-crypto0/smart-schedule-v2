// src/domain/payroll/careRosterXlsx.ts
// 돌봄 근무표 양식을 xlsx로 배치한다 — 계산은 careRosterForm.ts, 여기는 칸 위치·서식·수식.
//
// 센터 엑셀 양식(시트 "26-10")과 같은 자리: 1행 제목, 3행 연·월과 코드 설명, 4행 공휴일,
// 5행 날짜, 6행 요일, 7행부터 지원인력 한 줄씩(A 이름 · B 구분 · C~AG 1~31일 코드).
// 양식은 계산 칸을 BF 이후 멀리 두었지만 여기서는 AI부터 바로 붙인다(인쇄 영역과 분리하려면
// 열을 숨기면 된다). 계산 칸은 **엑셀 수식**이라 코드를 고치면 금액이 따라 바뀐다.
// 코드 → 시간은 "코드표" 시트에서 찾는다(양식의 CD~CL 표와 같은 역할).
import {
  CARE_ROSTER_TEMPLATE,
  type CareRoster,
  type CareRosterTemplate,
} from "@/domain/payroll/careRosterForm";
import { buildXlsx, cellRef, columnLetter, SheetBuilder, type CellStyle } from "@/domain/shared/xlsx/workbook";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

const FIRST_DAY_COL = 3; // C
const MAX_DAYS = 31; // C~AG
const LAST_DAY_COL = FIRST_DAY_COL + MAX_DAYS - 1; // AG = 33
const FIRST_DATA_ROW = 7;
const CODE_SHEET = "코드표";

/** 계산 칸 — AH(34)는 띄우고 AI(35)부터. 순서를 바꾸면 아래 수식이 열 이름으로 따라온다. */
const SUMMARY_COLUMNS = [
  { key: "workDays", label: "근무일수" },
  { key: "hours", label: "근로시간" },
  { key: "nightHours", label: "야간시간" },
  { key: "rate", label: "시급" },
  { key: "premiumRate", label: "가산단가" },
  { key: "basePay", label: "기본급" },
  { key: "overtimePay", label: "연장근로" },
  { key: "nightPay", label: "야간근로" },
  { key: "holidayPay", label: "휴일근로" },
  { key: "weeklyRestPay", label: "주휴수당" },
  { key: "paidHolidayPay", label: "유급휴일수당" },
  { key: "annualLeavePay", label: "연차수당" },
  { key: "extraPay", label: "추가급여" },
  { key: "total", label: "총급여" },
] as const;
type SummaryKey = (typeof SUMMARY_COLUMNS)[number]["key"];
const FIRST_SUMMARY_COL = LAST_DAY_COL + 2;
const col = (key: SummaryKey) => FIRST_SUMMARY_COL + SUMMARY_COLUMNS.findIndex((c) => c.key === key);
const L = (key: SummaryKey) => columnLetter(col(key));
/** 손으로 적는 칸(노란 바탕) — 양식에서도 비어 있던 칸과 시급·야간시간 */
const INPUT_KEYS: SummaryKey[] = ["nightHours", "rate", "weeklyRestPay", "paidHolidayPay", "annualLeavePay", "extraPay"];
const MONEY_KEYS: SummaryKey[] = ["rate", "premiumRate", "basePay", "overtimePay", "nightPay", "holidayPay", "weeklyRestPay", "paidHolidayPay", "annualLeavePay", "extraPay", "total"];

const RED = "C00000";
const HOLIDAY_FILL = "FDE9E9";
const HEADER_FILL = "F2F2F2";
const INPUT_FILL = "FFF2CC";

const base: CellStyle = { border: true, align: "center", fontSize: 9 };
const header: CellStyle = { ...base, bold: true, fill: HEADER_FILL, wrap: true };

function weekdayOf(year: number, month: number, day: number): number {
  return new Date(year, month - 1, day).getDay();
}

export function careRosterSheetName(year: number, month: number): string {
  return `${String(year).slice(-2)}-${month}`;
}

export function careRosterFileName(year: number, month: number): string {
  return `돌봄근무표-${year}-${String(month).padStart(2, "0")}.xlsx`;
}

function buildRosterSheet(roster: CareRoster, template: CareRosterTemplate, codeRows: number) {
  const { year, month, daysInMonth } = roster;
  const sheet = new SheetBuilder(careRosterSheetName(year, month));
  sheet.spec.landscape = true;
  sheet.spec.fitToWidth = true;
  sheet.spec.freeze = { row: FIRST_DATA_ROW, col: FIRST_DAY_COL };

  sheet.width(1, 9).width(2, 5);
  for (let c = FIRST_DAY_COL; c <= LAST_DAY_COL; c += 1) sheet.width(c, 5.5);
  sheet.width(LAST_DAY_COL + 1, 2);
  for (const column of SUMMARY_COLUMNS) sheet.width(col(column.key), MONEY_KEYS.includes(column.key) ? 10 : 7);

  // 1행 제목, 3행 연·월 + 코드 설명
  sheet.merge(1, 1, 1, LAST_DAY_COL, { value: template.title, style: { bold: true, fontSize: 18, align: "center" } });
  sheet.height(1, 30);
  sheet.set(3, 1, { value: year, style: { bold: true, align: "center" } });
  sheet.set(3, 2, { value: "년", style: { align: "center" } });
  sheet.set(3, 3, { value: month, style: { bold: true, align: "center" } });
  sheet.merge(3, 4, 3, 6, { value: "월 근무표", style: { align: "left" } });
  sheet.merge(3, 7, 3, LAST_DAY_COL, { value: roster.legend.join("\n"), style: { wrap: true, align: "left", vAlign: "top", fontSize: 9 } });
  sheet.height(3, Math.max(30, roster.legend.length * 13 + 4));

  // 4~6행: 공휴일·날짜·요일
  sheet.set(4, 1, { value: "공휴일", style: header });
  sheet.set(4, 2, { style: header });
  sheet.set(5, 1, { style: header });
  sheet.set(5, 2, { value: "날짜", style: header });
  sheet.set(6, 1, { value: "담당", style: header });
  sheet.set(6, 2, { value: "구분", style: header });
  for (let i = 0; i < MAX_DAYS; i += 1) {
    const c = FIRST_DAY_COL + i;
    if (i >= daysInMonth) {
      for (const r of [4, 5, 6]) sheet.set(r, c, { style: header });
      continue;
    }
    const weekday = weekdayOf(year, month, i + 1);
    const red = weekday === 0 || roster.holidayDays[i];
    const style: CellStyle = { ...header, ...(red && { color: RED, fill: HOLIDAY_FILL }) };
    sheet.set(4, c, { value: roster.holidayDays[i] ? "공휴일" : "", style: { ...style, fontSize: 8 } });
    sheet.set(5, c, { value: i + 1, style });
    sheet.set(6, c, { value: WEEKDAYS[weekday], style });
  }
  sheet.merge(4, FIRST_SUMMARY_COL, 5, FIRST_SUMMARY_COL + SUMMARY_COLUMNS.length - 1, {
    value: "급여 계산 (노란 칸은 직접 입력)",
    style: header,
  });
  for (const column of SUMMARY_COLUMNS) {
    sheet.set(6, col(column.key), {
      value: column.label,
      style: { ...header, ...(INPUT_KEYS.includes(column.key) && { fill: INPUT_FILL }) },
    });
  }

  // 코드표 범위 — 모든 줄의 수식이 같은 범위를 본다.
  const last = codeRows + 1;
  const range = (letter: string) => `'${CODE_SHEET}'!$${letter}$2:$${letter}$${last}`;
  const CODES = range("A");

  // 7행부터 지원인력 줄. 서비스 묶음 사이에는 빈 줄 하나(양식처럼).
  const dataRows: number[] = [];
  let r = FIRST_DATA_ROW;
  roster.rows.forEach((row, index) => {
    if (index > 0 && roster.rows[index - 1].service !== row.service) r += 1;
    dataRows.push(r);
    sheet.set(r, 1, { value: row.workerName, style: { ...base, bold: true } });
    sheet.set(r, 2, { value: row.label, style: base });
    for (let i = 0; i < MAX_DAYS; i += 1) {
      const shift = i < daysInMonth ? row.days[i] : null;
      const red = i < daysInMonth && (roster.holidayDays[i] || weekdayOf(year, month, i + 1) === 0);
      sheet.set(r, FIRST_DAY_COL + i, {
        value: shift?.code ?? null,
        style: { ...base, ...(red && { fill: HOLIDAY_FILL }), ...(i >= daysInMonth && { fill: HEADER_FILL }) },
      });
    }

    const days = `$${columnLetter(FIRST_DAY_COL)}${r}:$${columnLetter(LAST_DAY_COL)}${r}`;
    const count = `COUNTIF(${days},${CODES})`;
    const pay = row.pay;
    const money: CellStyle = { ...base, align: "right", numFmt: "#,##0" };
    const hoursStyle: CellStyle = { ...base, align: "right", numFmt: "0.##" };
    const input = (style: CellStyle): CellStyle => ({ ...style, fill: INPUT_FILL });
    const nonWork = template.nonWorkdayMarks.map((mark) => `-COUNTIF(${days},"${mark}")`).join("");

    sheet.set(r, col("workDays"), { formula: `COUNTA(${days})${nonWork}`, value: pay.workDays, style: base });
    sheet.set(r, col("hours"), { formula: `SUMPRODUCT(${count},${range("B")})`, value: pay.hours, style: hoursStyle });
    sheet.set(r, col("nightHours"), { value: pay.nightHours || null, style: input(hoursStyle) });
    sheet.set(r, col("rate"), { value: pay.rate || null, style: input(money) });
    sheet.set(r, col("premiumRate"), { formula: `ROUNDUP(${L("rate")}${r}*${template.premiumFactor},0)`, value: pay.premiumRate, style: money });
    sheet.set(r, col("basePay"), { formula: `SUMPRODUCT(${count},ROUNDUP(${range("C")}*$${L("rate")}${r},0))`, value: pay.basePay, style: money });
    sheet.set(r, col("overtimePay"), { formula: `SUMPRODUCT(${count},ROUNDUP(${range("D")}*$${L("premiumRate")}${r},0))`, value: pay.overtimePay, style: money });
    sheet.set(r, col("nightPay"), { formula: `ROUNDUP(${L("nightHours")}${r}*${L("premiumRate")}${r},0)`, value: pay.nightPay, style: money });
    sheet.set(r, col("holidayPay"), { formula: `SUMPRODUCT(${count},ROUNDUP(${range("E")}*$${L("premiumRate")}${r},0))`, value: pay.holidayPay, style: money });
    for (const key of ["weeklyRestPay", "paidHolidayPay", "annualLeavePay", "extraPay"] as const) {
      sheet.set(r, col(key), { style: input(money) });
    }
    sheet.set(r, col("total"), {
      formula: `SUM(${L("basePay")}${r}:${L("extraPay")}${r})`,
      value: pay.total,
      style: { ...money, bold: true },
    });
    r += 1;
  });

  // 합계 줄
  const totalRow = r + 1;
  const first = FIRST_DATA_ROW;
  const lastData = Math.max(first, r - 1);
  sheet.merge(totalRow, 1, totalRow, 2, { value: "합계", style: { ...header } });
  for (let c = FIRST_DAY_COL; c <= LAST_DAY_COL; c += 1) sheet.set(totalRow, c, { style: header });
  const totals: Partial<Record<SummaryKey, number>> = {
    workDays: roster.total.workDays,
    hours: roster.total.hours,
    nightHours: roster.total.nightHours,
    basePay: roster.total.basePay,
    overtimePay: roster.total.overtimePay,
    nightPay: roster.total.nightPay,
    holidayPay: roster.total.holidayPay,
    weeklyRestPay: 0,
    paidHolidayPay: 0,
    annualLeavePay: 0,
    extraPay: 0,
    total: roster.total.total,
  };
  for (const column of SUMMARY_COLUMNS) {
    const value = totals[column.key];
    const letter = L(column.key);
    sheet.set(totalRow, col(column.key), value === undefined
      ? { style: header }
      : {
        formula: `SUM(${letter}${first}:${letter}${lastData})`,
        value,
        style: { ...header, align: "right", numFmt: MONEY_KEYS.includes(column.key) ? "#,##0" : "0.##" },
      });
  }

  // 비고
  const noteRow = totalRow + 2;
  sheet.merge(noteRow, 1, noteRow, LAST_DAY_COL, {
    value: [
      `- 코드: ${template.dayPrefix}=근무, ${template.nightPrefix}=야간(22~06시)이 걸친 근무, 앞의 "${template.holidayPrefix}"=공휴일 근무. 숫자는 휴게를 뺀 실근무 시간입니다.`,
      `- 근무 1건이 ${template.overtimeAfterHours}시간을 넘으면 넘는 만큼 연장 가산, 공휴일 근무는 휴일 가산(가산단가 = 시급 × ${template.premiumFactor}, 올림).`,
      "- 칸의 코드를 고치면 근무일수·근로시간·금액이 다시 계산됩니다(코드는 '코드표' 시트에 있어야 합니다). 야간시간은 직접 고쳐 주세요.",
    ].join("\n"),
    style: { wrap: true, align: "left", vAlign: "top", fontSize: 9 },
  });
  sheet.height(noteRow, 44);
  // 인쇄는 양식처럼 근무표(A~AG)만 — 급여 계산 칸은 화면에서만 본다.
  sheet.spec.printArea = `A1:${columnLetter(LAST_DAY_COL)}${noteRow}`;

  return sheet;
}

function buildCodeSheet(roster: CareRoster) {
  const sheet = new SheetBuilder(CODE_SHEET);
  const headers = ["코드", "총근로시간", "일반근로", "연장근로", "휴일근로"];
  headers.forEach((label, i) => sheet.set(1, i + 1, { value: label, style: header }).width(i + 1, 11));
  roster.codes.forEach((code, i) => {
    const r = i + 2;
    sheet.set(r, 1, { value: code.code, style: base });
    [code.hours, code.regular, code.overtime, code.holiday].forEach((value, j) => {
      sheet.set(r, j + 2, { value, style: { ...base, numFmt: "0.##" } });
    });
  });
  sheet.spec.freeze = { row: 2, col: 1 };
  return sheet;
}

function buildHolidaySheet(roster: CareRoster) {
  const sheet = new SheetBuilder("공휴일");
  sheet.set(1, 1, { value: "월", style: header }).set(1, 2, { value: "일", style: header }).set(1, 3, { value: "구분", style: header });
  let r = 2;
  roster.holidayDays.forEach((holiday, i) => {
    if (!holiday) return;
    sheet.set(r, 1, { value: roster.month, style: base }).set(r, 2, { value: i + 1, style: base }).set(r, 3, { value: "공휴일", style: base });
    r += 1;
  });
  return sheet;
}

/** 돌봄 근무표 양식 xlsx 바이트. */
export function buildCareRosterXlsx(roster: CareRoster, template: CareRosterTemplate = CARE_ROSTER_TEMPLATE): Uint8Array {
  return buildXlsx([
    buildRosterSheet(roster, template, roster.codes.length).spec,
    buildCodeSheet(roster).spec,
    buildHolidaySheet(roster).spec,
  ]);
}

/** 테스트·디버깅용 — 줄 번호를 칸 주소로 */
export const careRosterLayout = {
  firstDataRow: FIRST_DATA_ROW,
  dayCell: (row: number, day: number) => cellRef(row, FIRST_DAY_COL + day - 1),
  summaryCell: (row: number, key: SummaryKey) => cellRef(row, col(key)),
};
