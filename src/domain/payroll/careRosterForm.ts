// src/domain/payroll/careRosterForm.ts
// 돌봄 근무표 양식 — 센터가 쓰던 엑셀 "돌봄 코치 근무표"와 같은 모양·같은 계산.
//
// 엑셀 양식은 지원인력 한 줄 × 날짜 칸에 근무 코드(`D6.5` = 실근무 6.5시간, `공D8` = 공휴일 8시간)를
// 적고, 코드표에서 코드마다 일반·연장·휴일 시간을 찾아 금액을 낸다. 앱 근무 기록에서 그 코드를
// 만들고 같은 산식으로 금액을 계산하는 것이 이 파일이다. xlsx 배치는 `careRosterXlsx.ts`.
//
// ⚠️ 급여명세서(payroll.ts)와 계산이 일부 다르다 — 양식이 그렇게 계산하기 때문이다.
//   - 연장: 양식은 근무 1건이 8시간을 넘으면 넘는 만큼 50% 가산한다(급여명세서는 0).
//   - 휴일: 양식은 **공휴일만** 휴일 가산한다(급여명세서는 일요일도 0.5배).
//   - 금액: 코드마다 `ROUNDUP(시간 × 단가)`를 먼저 하고 건수를 곱한다(엑셀 산식 그대로).
// 다른 양식을 받으면 `CARE_ROSTER_TEMPLATE`의 값부터 맞춘다.
import type { PayrollEntry } from "@/domain/payroll/payroll";
import { roundHours } from "@/domain/payroll/rateSheet";

export interface CareRosterTemplate {
  /** 시트 맨 위 제목 */
  title: string;
  /** 서비스 → B열 구분 글자. 여기 없는 서비스는 양식에 싣지 않는다(표 순서 = 행 묶음 순서). */
  serviceLabels: Record<string, string>;
  /** 낮 근무 코드 머리글자 */
  dayPrefix: string;
  /** 야간(22~06시)이 걸친 근무 코드 머리글자 — 양식의 K3.5(19:00~23:00)·K7(21:00~익06:00) */
  nightPrefix: string;
  /** 공휴일 근무는 코드 앞에 붙인다(공D8) */
  holidayPrefix: string;
  /** 근무 1건이 이 시간을 넘으면 넘는 만큼 연장 가산 */
  overtimeAfterHours: number;
  /** 가산 단가 = ROUNDUP(시급 × 이 값) — 양식의 12,121원 → 6,061원 */
  premiumFactor: number;
  /** 근무일수에서 빼는 표시(엑셀에서 손으로 적는 값) */
  nonWorkdayMarks: string[];
  /** 코드표에 미리 싣는 시간 범위(엑셀에서 새 코드를 손으로 적을 수 있게) */
  codeTableHours: { from: number; to: number; step: number };
}

export const CARE_ROSTER_TEMPLATE: CareRosterTemplate = {
  title: "돌 봄 코 치 근 무 표",
  serviceLabels: { 돌봄코치: "돌봄", 일용근로: "일용" },
  dayPrefix: "D",
  nightPrefix: "K",
  holidayPrefix: "공",
  overtimeAfterHours: 8,
  premiumFactor: 0.5,
  nonWorkdayMarks: ["연차", "주휴"],
  codeTableHours: { from: 0.5, to: 16, step: 0.5 },
};

/** 코드표 한 줄 — 코드 하나가 뜻하는 시간. */
export interface CareRosterCode {
  code: string;
  /** 총근로(=실근무) */
  hours: number;
  /** 기본급이 붙는 시간(양식은 연장분도 포함해 전부) */
  regular: number;
  overtime: number;
  holiday: number;
}

export interface CareRosterShift {
  date: string;
  code: string;
  hours: number;
  startTime?: string;
  endTime?: string;
  breakHours: number;
  /** 22~06시에 걸친 실제 시간(가산 전) */
  nightHours: number;
}

export interface CareRosterPay {
  workDays: number;
  hours: number;
  nightHours: number;
  rate: number;
  premiumRate: number;
  basePay: number;
  overtimePay: number;
  nightPay: number;
  holidayPay: number;
  /** 주휴·유급휴일·연차·추가급여는 양식에서도 손으로 적는다 — 여기에 넣지 않는다. */
  total: number;
}

export interface CareRosterRow {
  workerId: string;
  workerName: string;
  service: string;
  /** B열 구분(돌봄·일용) */
  label: string;
  /** 같은 사람이 같은 날 두 번 근무하면 줄을 하나 더 쓴다(양식의 두 번째 E줄). 0부터. */
  lineIndex: number;
  /** 날짜(1일=0) → 근무 */
  days: (CareRosterShift | null)[];
  pay: CareRosterPay;
}

export interface CareRoster {
  year: number;
  month: number;
  daysInMonth: number;
  /** 1일=0 → 공휴일인가 */
  holidayDays: boolean[];
  rows: CareRosterRow[];
  codes: CareRosterCode[];
  /** 지원인력별 코드 설명 — "홍길동 D6.5(12:00~19:00, 6.5h+휴게0.5h), …" */
  legend: string[];
  total: Omit<CareRosterPay, "rate" | "premiumRate">;
}

export function formatCareHours(hours: number): string {
  return String(roundHours(hours));
}

/** 원 단위 올림 — 부동소수 잔재(78786.50000001)가 1원을 더 올리지 않게 먼저 다듬는다. */
export function ceilWon(amount: number): number {
  return Math.ceil(Math.round(amount * 1e6) / 1e6);
}

export function premiumRateOf(rate: number, template: CareRosterTemplate = CARE_ROSTER_TEMPLATE): number {
  return ceilWon(rate * template.premiumFactor);
}

/** 코드 → 시간. 코드 모양이 아니면 null. */
export function parseCareCode(code: string, template: CareRosterTemplate = CARE_ROSTER_TEMPLATE): CareRosterCode | null {
  const trimmed = code.trim();
  const holiday = trimmed.startsWith(template.holidayPrefix);
  const body = holiday ? trimmed.slice(template.holidayPrefix.length) : trimmed;
  const prefix = [template.dayPrefix, template.nightPrefix].find((p) => body.startsWith(p));
  if (!prefix) return null;
  const hours = Number(body.slice(prefix.length));
  if (!Number.isFinite(hours) || hours <= 0) return null;
  return {
    code: trimmed,
    hours,
    regular: hours,
    overtime: roundHours(Math.max(0, hours - template.overtimeAfterHours)),
    holiday: holiday ? hours : 0,
  };
}

export function careCodeOf(
  hours: number,
  opts: { holiday: boolean; night: boolean },
  template: CareRosterTemplate = CARE_ROSTER_TEMPLATE,
): string {
  return `${opts.holiday ? template.holidayPrefix : ""}${opts.night ? template.nightPrefix : template.dayPrefix}${formatCareHours(hours)}`;
}

function codeSortKey(code: string, template: CareRosterTemplate): [number, number] {
  const parsed = parseCareCode(code, template);
  const holiday = code.startsWith(template.holidayPrefix) ? 2 : 0;
  const night = code.includes(template.nightPrefix) ? 1 : 0;
  return [holiday + night, parsed?.hours ?? 0];
}

/** 코드표 — 미리 싣는 범위 + 실제로 쓰인 코드(범위 밖·0.25h 단위 등). */
export function buildCareCodeTable(usedCodes: Iterable<string>, template: CareRosterTemplate = CARE_ROSTER_TEMPLATE): CareRosterCode[] {
  const codes = new Set<string>();
  const { from, to, step } = template.codeTableHours;
  for (let h = from; h <= to + 1e-9; h += step) {
    for (const holiday of [false, true]) {
      for (const night of [false, true]) codes.add(careCodeOf(h, { holiday, night }, template));
    }
  }
  for (const code of usedCodes) codes.add(code);
  return [...codes]
    .map((code) => parseCareCode(code, template))
    .filter((code): code is CareRosterCode => code !== null)
    .sort((a, b) => {
      const [ga, ha] = codeSortKey(a.code, template);
      const [gb, hb] = codeSortKey(b.code, template);
      return ga - gb || ha - hb;
    });
}

function daysInMonthOf(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** 줄 하나의 금액 — 엑셀 산식과 같은 순서(코드마다 올림 → 합). */
export function calcCareRowPay(
  shifts: CareRosterShift[],
  rate: number,
  template: CareRosterTemplate = CARE_ROSTER_TEMPLATE,
): CareRosterPay {
  const premiumRate = premiumRateOf(rate, template);
  let hours = 0;
  let nightHours = 0;
  let basePay = 0;
  let overtimePay = 0;
  let holidayPay = 0;
  for (const shift of shifts) {
    const code = parseCareCode(shift.code, template);
    if (!code) continue;
    hours += code.hours;
    nightHours += shift.nightHours;
    basePay += ceilWon(code.regular * rate);
    overtimePay += ceilWon(code.overtime * premiumRate);
    holidayPay += ceilWon(code.holiday * premiumRate);
  }
  nightHours = roundHours(nightHours);
  const nightPay = ceilWon(nightHours * premiumRate);
  return {
    workDays: shifts.length,
    hours: roundHours(hours),
    nightHours,
    rate,
    premiumRate,
    basePay,
    overtimePay,
    nightPay,
    holidayPay,
    total: basePay + overtimePay + nightPay + holidayPay,
  };
}

function legendPart(shift: CareRosterShift): string {
  const time = shift.startTime && shift.endTime ? `${shift.startTime}~${shift.endTime}, ` : "";
  const rest = shift.breakHours > 0 ? `+휴게${formatCareHours(shift.breakHours)}h` : "";
  return `${shift.code}(${time}${formatCareHours(shift.hours)}h${rest})`;
}

/**
 * 급여 기록(PayrollEntry)에서 양식을 만든다.
 * 주거코치 기록과 양식에 없는 서비스는 버린다.
 */
export function buildCareRoster({
  entries,
  year,
  month,
  holidayDates,
  rateFor,
  template = CARE_ROSTER_TEMPLATE,
}: {
  entries: PayrollEntry[];
  year: number;
  month: number;
  holidayDates: Iterable<string>;
  rateFor: (workerId: string) => number;
  template?: CareRosterTemplate;
}): CareRoster {
  const daysInMonth = daysInMonthOf(year, month);
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  const holidaySet = new Set(holidayDates);
  const holidayDays = Array.from({ length: daysInMonth }, (_, i) => holidaySet.has(`${prefix}${String(i + 1).padStart(2, "0")}`));
  const serviceOrder = Object.keys(template.serviceLabels);

  const relevant = entries
    .filter((e) => e.source === "schedule" && e.date.startsWith(prefix) && serviceOrder.includes(e.service))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));

  // 사람·서비스마다 줄 묶음. 그날 칸이 비어 있는 첫 줄에 넣고, 없으면 줄을 늘린다.
  const groups = new Map<string, { workerId: string; workerName: string; service: string; lines: (CareRosterShift | null)[][] }>();
  for (const entry of relevant) {
    const key = `${entry.service}\u0000${entry.workerId}`;
    const group = groups.get(key) ?? { workerId: entry.workerId, workerName: entry.workerName, service: entry.service, lines: [] };
    groups.set(key, group);
    const day = Number(entry.date.slice(8, 10)) - 1;
    const shift: CareRosterShift = {
      date: entry.date,
      code: careCodeOf(entry.basicHours, { holiday: holidaySet.has(entry.date), night: entry.nightBonusHours > 0 }, template),
      hours: entry.basicHours,
      startTime: entry.startTime,
      endTime: entry.endTime,
      breakHours: entry.breakHours,
      nightHours: roundHours(entry.nightBonusHours * 2),
    };
    let line = group.lines.find((l) => l[day] === null);
    if (!line) {
      line = Array.from({ length: daysInMonth }, () => null);
      group.lines.push(line);
    }
    line[day] = shift;
  }

  const sortedGroups = [...groups.values()].sort((a, b) =>
    serviceOrder.indexOf(a.service) - serviceOrder.indexOf(b.service)
    || a.workerName.localeCompare(b.workerName, "ko")
    || a.workerId.localeCompare(b.workerId));

  const rows: CareRosterRow[] = sortedGroups.flatMap((group) => group.lines.map((days, lineIndex) => ({
    workerId: group.workerId,
    workerName: group.workerName,
    service: group.service,
    label: template.serviceLabels[group.service],
    lineIndex,
    days,
    pay: calcCareRowPay(days.filter((d): d is CareRosterShift => d !== null), rateFor(group.workerId), template),
  })));

  // 범례: 사람마다 쓴 코드를 시간과 함께 한 번씩.
  const legendByWorker = new Map<string, { name: string; parts: string[] }>();
  for (const row of rows) {
    const item = legendByWorker.get(row.workerId) ?? { name: row.workerName, parts: [] };
    legendByWorker.set(row.workerId, item);
    for (const shift of row.days) {
      if (!shift) continue;
      const part = legendPart(shift);
      if (!item.parts.includes(part)) item.parts.push(part);
    }
  }

  const total = rows.reduce<CareRoster["total"]>((acc, row) => ({
    workDays: acc.workDays + row.pay.workDays,
    hours: roundHours(acc.hours + row.pay.hours),
    nightHours: roundHours(acc.nightHours + row.pay.nightHours),
    basePay: acc.basePay + row.pay.basePay,
    overtimePay: acc.overtimePay + row.pay.overtimePay,
    nightPay: acc.nightPay + row.pay.nightPay,
    holidayPay: acc.holidayPay + row.pay.holidayPay,
    total: acc.total + row.pay.total,
  }), { workDays: 0, hours: 0, nightHours: 0, basePay: 0, overtimePay: 0, nightPay: 0, holidayPay: 0, total: 0 });

  return {
    year,
    month,
    daysInMonth,
    holidayDays,
    rows,
    codes: buildCareCodeTable(rows.flatMap((row) => row.days.flatMap((d) => (d ? [d.code] : []))), template),
    legend: [...legendByWorker.values()].map((item) => `${item.name} ${item.parts.join(", ")}`),
    total,
  };
}
