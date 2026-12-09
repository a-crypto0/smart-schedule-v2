// src/domain/shared/csv/houseCoachRoster.ts
// 주거코치 근무표 그리드 CSV — 행=코치, 열=날짜. 화면 근무표와 같은 모양을 그대로 받는다.
import type { HouseCoachDayType, HouseCoachShiftPreset, Worker } from "@/types";
import { buildNameMatcher, csvRow, homonymError, parseCSV, type ParseError } from "@/domain/shared/csv/core";
import { daysInMonth, pad2 } from "@/domain/shared/dateHelpers";
import { HOUSE_COACH_DAY_TYPE_TABLE, WEEKDAY_LABELS } from "@/constants";


export interface ParsedCoachShiftCell {
  lineNumber: number;
  coachId: string;
  coachName: string;
  date: string; // YYYY-MM-DD
  raw: string;
  kind: HouseCoachDayType;
  preset?: HouseCoachShiftPreset; // kind === "work"
  educationMinutes?: number;      // kind === "education"
}

/** 주휴·연차 칸 글자 — 코드표 라벨과 엑셀에서 흔한 별칭. */
const MARKER_ALIASES: Record<string, HouseCoachDayType> = {
  [HOUSE_COACH_DAY_TYPE_TABLE.weeklyRest.label]: "weeklyRest",
  주휴일: "weeklyRest",
  [HOUSE_COACH_DAY_TYPE_TABLE.annualLeave.label]: "annualLeave",
  연차휴가: "annualLeave",
  연가: "annualLeave",
};

/** 표시용 공휴일 접두사 — 칸의 "공A"는 근무 코드 A다. */
const HOLIDAY_PREFIX = "공";
const EDUCATION_PREFIX = /^(?:교육|회의)/;

/** 근무 코드를 칸에서 찾는 열쇠 — 앞뒤 공백·대소문자를 무시한다. */
export const rosterCodeKey = (code: string): string => code.trim().toLowerCase();

/**
 * 근무 코드로 쓸 수 없는 글자인가 — 근무표 칸이 근무 코드보다 먼저 다르게 읽는 글자다: 주휴·연차 표시(별칭 포함),
 * '교육'·'회의'로 시작(교육 시간), '공'으로 시작(공휴일 표시 접두사로 떼어 읽는다). 서버 설정 저장과 화면이 같이 쓴다(설계 D5-04).
 */
export function isReservedRosterCode(code: string): boolean {
  const value = code.trim();
  return Object.hasOwn(MARKER_ALIASES, value) || EDUCATION_PREFIX.test(value) || value.startsWith(HOLIDAY_PREFIX);
}

/**
 * 셀 하나를 해석. 셀에는 근무 코드, 주휴/연차 마커, 또는 교육 시간(교육3 = 3시간)을 적는다.
 * 빈 칸은 null(건너뜀), 알 수 없는 값은 error 문자열을 돌려준다.
 */
function interpretRosterCell(
  raw: string,
  presetByCode: Map<string, HouseCoachShiftPreset>,
): { kind: HouseCoachDayType; preset?: HouseCoachShiftPreset; educationMinutes?: number } | null | { error: string } {
  const value = raw.trim();
  if (!value) return null;

  const marker = MARKER_ALIASES[value];
  if (marker) return { kind: marker };

  // 교육·회의 N시간 (교육3, 교육 3h, 회의1.5시간 …)
  const eduMatch = value.match(/^(?:교육|회의)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:시간|h)?$/i);
  if (eduMatch) {
    const hours = Number(eduMatch[1]);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
      return { error: "교육 시간은 0보다 크고 24시간 이하여야 합니다. 예: 교육3" };
    }
    return { kind: "education", educationMinutes: Math.round(hours * 60) };
  }
  if (EDUCATION_PREFIX.test(value)) {
    return { error: "교육·회의는 시간을 함께 적어주세요. 예: 교육3" };
  }

  // 근무 코드 — 표시용 "공"(공휴일) 접두사가 붙어 있으면 떼고 매칭한다
  const codeKey = rosterCodeKey(value.startsWith(HOLIDAY_PREFIX) ? value.slice(HOLIDAY_PREFIX.length) : value);
  const preset = presetByCode.get(codeKey);
  if (preset) return { kind: "work", preset };

  return {
    error: `알 수 없는 값 '${value}'. 근무 코드·주휴·연차·교육N 중 하나여야 합니다.`,
  };
}

/**
 * 주거코치 근무표 그리드 CSV 파싱 및 검증.
 * 첫 행: "코치" + 날짜(1~말일, "1" 또는 "1(수)" 형태 허용). 이후 각 행: 코치명 + 셀 값.
 * 코치명은 활성 주거코치와, 근무 코드는 등록된 프리셋과 일치해야 한다.
 * 같은 이름의 코치가 둘 이상이면(동명이인) 그 행 전체가 오류다(A2-001).
 */
export function parseHouseCoachRosterCSV(
  csvText: string,
  coaches: Worker[],
  presets: HouseCoachShiftPreset[],
  year: number,
  month: number,
): { valid: ParsedCoachShiftCell[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedCoachShiftCell[] = [];
  const errors: ParseError[] = [];

  if (lines.length === 0) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const dayCount = daysInMonth(year, month);
  const header = lines[0];
  // 열 위치 → 날짜(일). 첫 열은 코치명이라 건너뛰고, 나머지는 앞의 정수를 날짜로 읽는다.
  const colToDay = new Map<number, number>();
  for (let c = 1; c < header.length; c++) {
    const m = header[c].trim().match(/^(\d{1,2})/);
    if (!m) continue;
    const day = Number(m[1]);
    if (day >= 1 && day <= dayCount) colToDay.set(c, day);
  }
  if (colToDay.size === 0) {
    return {
      valid: [],
      errors: [{
        lineNumber: 1,
        content: header.join(","),
        errors: ["첫 행에 날짜(1~말일) 열이 필요합니다. 템플릿을 내려받아 사용하세요."],
      }],
    };
  }

  const matchCoach = buildNameMatcher(coaches);
  const presetByCode = new Map(presets.map((p) => [rosterCodeKey(p.code), p]));

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;
    const coachName = (line[0] ?? "").trim();
    if (!coachName) continue; // 빈 줄 무시

    const coachMatch = matchCoach(coachName);
    if (coachMatch.kind === "missing") {
      errors.push({ lineNumber, content: coachName, errors: [`주거코치 '${coachName}'을(를) 찾을 수 없습니다.`] });
      continue;
    }
    if (coachMatch.kind === "ambiguous") {
      errors.push({ lineNumber, content: coachName, errors: [homonymError("주거코치", coachName, coachMatch.count)] });
      continue;
    }
    const coach = coachMatch.item;

    const cellErrors: string[] = [];
    for (const [col, day] of colToDay) {
      const raw = line[col] ?? "";
      const result = interpretRosterCell(raw, presetByCode);
      if (result === null) continue;
      if ("error" in result) {
        cellErrors.push(`${day}일: ${result.error}`);
        continue;
      }
      valid.push({
        lineNumber,
        coachId: coach.id,
        coachName: coach.name,
        date: `${year}-${pad2(month)}-${pad2(day)}`,
        raw: raw.trim(),
        kind: result.kind,
        ...(result.preset && { preset: result.preset }),
        ...(result.educationMinutes !== undefined && { educationMinutes: result.educationMinutes }),
      });
    }
    if (cellErrors.length > 0) {
      errors.push({ lineNumber, content: coachName, errors: cellErrors });
    }
  }

  return { valid, errors };
}

/**
 * 주거코치 근무표 그리드 템플릿 — 코치 이름과 해당 월의 날짜(요일 포함) 열을 미리 채워
 * 관리자는 칸만 입력하면 된다. UTF-8 BOM으로 엑셀 한글 표시를 보장한다.
 * 이름 칸은 `csvRow`로 쓴다 — 쉼표가 든 이름은 감싸고, 수식 글자로 시작하는 이름은 `'`를 붙인다(B5-008).
 * 받을 때 `parseCSV`가 그 `'`를 떼므로 내려받은 템플릿을 그대로 채워 올리면 이름이 맞는다.
 */
export function generateHouseCoachRosterTemplate(
  coaches: Worker[],
  year: number,
  month: number,
): string {
  const bom = "\uFEFF";
  const dayCount = daysInMonth(year, month);
  const dayHeaders = Array.from({ length: dayCount }, (_, i) => {
    const day = i + 1;
    const weekday = new Date(year, month - 1, day).getDay();
    return `${day}(${WEEKDAY_LABELS[weekday]})`;
  });
  const headerRow = csvRow(["코치", ...dayHeaders]);
  const rows = coaches.map((c) => csvRow([c.name, ...Array.from({ length: dayCount }, () => "")]));
  const body = rows.length > 0 ? rows : ["코치이름을_여기에"];
  return bom + [headerRow, ...body].join("\n");
}
