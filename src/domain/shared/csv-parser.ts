import { SERVICES } from "@/constants";
import { ALL_ROLES, normalizeRoles } from "@/domain/access/roles";
import type { UserRole, Client, Worker, HouseCoachDayType, HouseCoachShiftPreset } from "@/types";

export interface ParsedAccount {
  lineNumber: number;
  name: string;
  loginId: string;
  password: string;
  roles: UserRole[];
}

export interface ParsedClient {
  lineNumber: number;
  name: string;
}

export interface ParseError {
  lineNumber: number;
  content: string;
  errors: string[];
}

/**
 * 헤더 이름 → 열 위치 매핑 (열 순서 무관)
 * 엑셀에서 열 순서를 바꾸거나 열을 추가해도 이름이 맞으면 읽는다.
 */
function buildHeaderIndex(
  header: string[],
  required: string[],
): { index: Map<string, number>; missing: string[] } {
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    const key = h.trim();
    if (key && !index.has(key)) index.set(key, i);
  });
  const missing = required.filter((h) => !index.has(h));
  return { index, missing };
}

/** 화면에 쓰는 한글 역할명도 CSV에서 그대로 받는다 (영문 코드와 혼용 가능) */
const ROLE_ALIASES: Record<string, UserRole> = {
  admin: "admin", 관리자: "admin",
  staff: "staff", 사회복지사: "staff",
  worker: "worker", 지원인력: "worker",
  coach: "coach", 주거코치: "coach",
};

/**
 * 검증 오류 전체를 CSV 리포트로 생성 (다운로드용)
 * 화면에는 일부만 보여도 전체 목록은 파일로 확인할 수 있게 한다.
 */
export function generateParseErrorReport(errors: ParseError[]): string {
  const bom = "﻿";
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = errors.map((e) =>
    [String(e.lineNumber), quote(e.content), quote(e.errors.join(" / "))].join(","),
  );
  return bom + ["줄번호,내용,오류", ...rows].join("\n");
}

/**
 * CSV 문자열을 파싱 (RFC 4180 준수)
 * - 큰따옴표로 감싼 필드 지원: 필드 안의 쉼표, 줄바꿈, 이스케이프된 따옴표("")를 보존
 * - 따옴표 없는 필드는 앞뒤 공백 제거
 * - CRLF / LF 모두 처리, BOM 제거, 완전히 빈 행 제외
 */
export function parseCSV(csvText: string): string[][] {
  // UTF-8 BOM 제거
  const text = csvText.startsWith("\uFEFF") ? csvText.slice(1) : csvText;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldWasQuoted = false;

  const pushField = () => {
    // 따옴표로 감싼 필드는 내용 그대로, 그 외에는 앞뒤 공백 제거
    row.push(fieldWasQuoted ? field : field.trim());
    field = "";
    fieldWasQuoted = false;
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'; // 이스케이프된 따옴표
          i++;
        } else {
          inQuotes = false; // 따옴표 닫기
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      fieldWasQuoted = true;
    } else if (ch === ",") {
      pushField();
    } else if (ch === "\r") {
      // CRLF의 CR은 무시 (다음 LF에서 행 종료)
    } else if (ch === "\n") {
      pushRow();
    } else {
      field += ch;
    }
  }

  // 마지막 필드/행 처리 (파일 끝에 줄바꿈이 없을 때)
  if (field.length > 0 || row.length > 0 || fieldWasQuoted) {
    pushRow();
  }

  // 모든 셀이 빈 문자열인 행 제거
  return rows.filter((r) => r.some((cell) => cell.length > 0));
}

/**
 * 계정 CSV 파싱 및 검증
 */
export function parseAccountsFromCSV(
  csvText: string,
  existingLoginIds: string[]
): { valid: ParsedAccount[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedAccount[] = [];
  const errors: ParseError[] = [];

  // 헤더 확인 — 열 순서는 무관, 필수 열 이름만 있으면 됨
  if (lines.length === 0) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const expectedHeaders = ["이름", "아이디", "비밀번호", "역할"];
  const { index: headerIndex, missing } = buildHeaderIndex(lines[0], expectedHeaders);
  if (missing.length > 0) {
    return {
      valid: [],
      errors: [{
        lineNumber: 1,
        content: lines[0].join(","),
        errors: [`필수 열이 없습니다: ${missing.join(", ")} (열 순서는 상관없습니다)`],
      }],
    };
  }
  const col = (line: string[], name: string) => line[headerIndex.get(name)!]?.trim() ?? "";

  // 데이터 행 처리
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const name = col(line, "이름");
    const loginId = col(line, "아이디");
    const password = col(line, "비밀번호");
    const role = col(line, "역할");
    if (!name && !loginId && !password && !role) continue; // 빈 줄 무시

    const lineErrors: string[] = [];

    // 검증
    if (!name || name.length === 0) lineErrors.push("이름은 필수입니다.");
    if (!loginId || loginId.length === 0) lineErrors.push("아이디는 필수입니다.");
    else if (!/^[a-zA-Z0-9]{3,}$/.test(loginId)) lineErrors.push("아이디는 영문+숫자 3자 이상이어야 합니다.");
    else if (existingLoginIds.includes(loginId)) lineErrors.push("이미 존재하는 아이디입니다.");

    if (!password || password.length < 6) lineErrors.push("비밀번호는 6자 이상이어야 합니다.");

    // 역할은 여러 개 가능 — 공백/슬래시/플러스/쉼표(따옴표 시)로 구분 (예: "coach/worker")
    // 한글 역할명(관리자/사회복지사/지원인력/주거코치)도 그대로 허용한다.
    const roleTokens = (role ?? "").split(/[\s/|+,]+/).map((t) => t.trim()).filter(Boolean);
    const mappedTokens = roleTokens.map((t) => ROLE_ALIASES[t] ?? t);
    const invalidTokens = mappedTokens.filter((t) => !(ALL_ROLES as readonly string[]).includes(t));
    const roles = normalizeRoles(mappedTokens);
    if (roleTokens.length === 0 || invalidTokens.length > 0) {
      lineErrors.push(
        "역할이 올바르지 않습니다. (관리자/사회복지사/지원인력/주거코치 또는 admin/staff/worker/coach, 여러 개는 '/'로 구분)",
      );
    }

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({
        lineNumber,
        name,
        loginId,
        password,
        roles,
      });
    }
  }

  return { valid, errors };
}

/**
 * 대상자 CSV 파싱 및 검증
 */
export function parseClientsFromCSV(
  csvText: string,
  existingClientNames: string[]
): { valid: ParsedClient[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedClient[] = [];
  const errors: ParseError[] = [];

  // 헤더 확인 — '이름' 열이 어느 위치에 있든 찾아서 사용
  if (lines.length === 0 || lines[0].length < 1) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const { index: headerIndex, missing } = buildHeaderIndex(lines[0], ["이름"]);
  if (missing.length > 0) {
    return {
      valid: [],
      errors: [{
        lineNumber: 1,
        content: lines[0].join(","),
        errors: ["'이름' 열이 필요합니다. (열 순서는 상관없습니다)"],
      }],
    };
  }
  const nameCol = headerIndex.get("이름")!;

  // 데이터 행 처리
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const name = line[nameCol]?.trim() ?? "";
    if (!name) continue; // 빈 줄 무시

    const lineErrors: string[] = [];

    // 검증
    if (!name || name.length === 0) {
      lineErrors.push("이름은 필수입니다.");
    } else if (existingClientNames.includes(name)) {
      lineErrors.push("이미 존재하는 대상자입니다.");
    }

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({ lineNumber, name });
    }
  }

  return { valid, errors };
}

/**
 * CSV 템플릿 생성 (다운로드용)
 * UTF-8 BOM 추가하여 Excel에서 한글이 제대로 표시되도록 함
 */
export function generateAccountTemplate(): string {
  const bom = "\uFEFF"; // UTF-8 BOM
  return (
    bom +
    `이름,아이디,비밀번호,역할
김철수,kim123,password123,staff
이영희,lee456,password456,worker
박준호,park789,password789,coach/worker
정미영,jung000,password000,admin`
  );
}

export function generateClientTemplate(): string {
  const bom = "\uFEFF"; // UTF-8 BOM
  return (
    bom +
    `이름
김영희
박철수
이준호
정미영
이순신`
  );
}

// ─── 패턴 CSV ────────────────────────────────────────────────

const DAY_CHAR_MAP: Record<string, number> = {
  일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6,
};

export interface ParsedPattern {
  lineNumber: number;
  clientName: string;
  dayOfWeek: number[];
  service: string;
  workerName: string;
  startTime: string;
  endTime: string;
  skipHolidays: boolean;
  isOvernightEnd: boolean;
  note: string;
}

function parseTimeField(value: string): boolean {
  return /^\d{2}:\d{2}$/.test(value);
}

function parseDays(value: string): number[] | null {
  if (!value) return null;
  const days: number[] = [];
  for (const ch of value) {
    if (!(ch in DAY_CHAR_MAP)) return null;
    const n = DAY_CHAR_MAP[ch];
    if (!days.includes(n)) days.push(n);
  }
  return days.length > 0 ? days.sort() : null;
}

function parseBool(value: string): boolean | null {
  if (value === "예") return true;
  if (value === "아니오") return false;
  return null;
}

export function parsePatternsFromCSV(
  csvText: string,
  clients: Client[],
  workers: Worker[]
): { valid: ParsedPattern[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedPattern[] = [];
  const errors: ParseError[] = [];

  if (lines.length === 0) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  // 열 순서 무관 — 필수 열 이름만 있으면 됨 (메모는 선택)
  const requiredHeaders = ["대상자", "요일", "서비스", "지원인력", "시작", "종료", "공휴일제외", "야간근무"];
  const { index: headerIndex, missing } = buildHeaderIndex(lines[0], requiredHeaders);
  if (missing.length > 0) {
    return {
      valid: [],
      errors: [{
        lineNumber: 1,
        content: lines[0].join(","),
        errors: [`필수 열이 없습니다: ${missing.join(", ")} (열 순서는 상관없습니다)`],
      }],
    };
  }
  const col = (line: string[], name: string) => {
    const idx = headerIndex.get(name);
    return idx === undefined ? "" : line[idx]?.trim() ?? "";
  };

  const clientNames = clients.map((c) => c.name);
  const workerNames = workers.map((w) => w.name);
  const serviceSet = new Set<string>(SERVICES);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const clientName = col(line, "대상자");
    if (!clientName) continue;

    const dayStr = col(line, "요일");
    const service = col(line, "서비스");
    const workerName = col(line, "지원인력");
    const startTime = col(line, "시작");
    const endTime = col(line, "종료");
    const skipHolidaysStr = col(line, "공휴일제외");
    const isOvernightStr = col(line, "야간근무");
    const note = col(line, "메모");
    const lineErrors: string[] = [];

    if (!clientNames.includes(clientName)) lineErrors.push(`대상자 '${clientName}'을(를) 찾을 수 없습니다.`);
    if (!workerNames.includes(workerName)) lineErrors.push(`지원인력 '${workerName}'을(를) 찾을 수 없습니다.`);
    if (!serviceSet.has(service)) lineErrors.push(`서비스 '${service}'이(가) 올바르지 않습니다.`);

    const days = parseDays(dayStr);
    if (!days) lineErrors.push("요일은 한글 요일 문자 조합이어야 합니다. 예: 월화수목금");

    if (!parseTimeField(startTime)) lineErrors.push("시작 시간 형식이 올바르지 않습니다. 예: 09:00");
    if (!parseTimeField(endTime)) lineErrors.push("종료 시간 형식이 올바르지 않습니다. 예: 18:00");

    const skipHolidays = parseBool(skipHolidaysStr);
    if (skipHolidays === null) lineErrors.push("공휴일제외는 '예' 또는 '아니오'여야 합니다.");

    const isOvernightEnd = parseBool(isOvernightStr);
    if (isOvernightEnd === null) lineErrors.push("야간근무는 '예' 또는 '아니오'여야 합니다.");

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({
        lineNumber,
        clientName,
        dayOfWeek: days!,
        service,
        workerName,
        startTime,
        endTime,
        skipHolidays: skipHolidays!,
        isOvernightEnd: isOvernightEnd!,
        note,
      });
    }
  }

  return { valid, errors };
}

export function generatePatternTemplate(): string {
  const bom = "﻿";
  return (
    bom +
    `대상자,요일,서비스,지원인력,시작,종료,공휴일제외,야간근무,메모
김영희,월화수목금,활동지원,박철수,09:00,12:00,아니오,아니오,오전 서비스
이철수,화목,방문요양,이영희,14:00,17:00,예,아니오,`
  );
}

// ─── 근무 CSV (단발 근무 일괄 등록) ────────────────────────────

export interface ParsedScheduleRow {
  lineNumber: number;
  date: string; // YYYY-MM-DD
  clientId: string;
  clientName: string;
  service: string;
  workerId: string;
  workerName: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  note: string;
}

/** 엑셀 관용 날짜 표기(2026-7-3, 2026.07.03, 2026/7/3)를 YYYY-MM-DD로 정규화. 실제 달력 날짜가 아니면 null. */
function normalizeDateField(value: string): string | null {
  const m = value.trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 9:00 → 09:00 정규화. 형식이 아니면 null. */
function normalizeTimeField(value: string): string | null {
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${m[2]}`;
}

/**
 * 근무 CSV 파싱 및 검증 — 엑셀에서 만든 근무표를 그대로 일괄 등록하기 위한 파서.
 * 열 순서 무관, 야간근무·메모는 선택(빈 값 = 아니오/빈 메모).
 * 대상자·지원인력·서비스는 시스템에 등록된 이름과 일치해야 한다.
 */
export function parseSchedulesFromCSV(
  csvText: string,
  clients: Client[],
  workers: Worker[],
): { valid: ParsedScheduleRow[]; errors: ParseError[] } {
  const lines = parseCSV(csvText);
  const valid: ParsedScheduleRow[] = [];
  const errors: ParseError[] = [];

  if (lines.length === 0) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const requiredHeaders = ["날짜", "대상자", "서비스", "지원인력", "시작", "종료"];
  const { index: headerIndex, missing } = buildHeaderIndex(lines[0], requiredHeaders);
  if (missing.length > 0) {
    return {
      valid: [],
      errors: [{
        lineNumber: 1,
        content: lines[0].join(","),
        errors: [`필수 열이 없습니다: ${missing.join(", ")} (열 순서는 상관없습니다)`],
      }],
    };
  }
  const col = (line: string[], name: string) => {
    const idx = headerIndex.get(name);
    return idx === undefined ? "" : line[idx]?.trim() ?? "";
  };

  const clientByName = new Map(clients.map((c) => [c.name, c]));
  const workerByName = new Map(workers.map((w) => [w.name, w]));
  const serviceSet = new Set<string>(SERVICES);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    const dateRaw = col(line, "날짜");
    const clientName = col(line, "대상자");
    if (!dateRaw && !clientName) continue; // 빈 줄 무시

    const service = col(line, "서비스");
    const workerName = col(line, "지원인력");
    const startRaw = col(line, "시작");
    const endRaw = col(line, "종료");
    const overnightRaw = col(line, "야간근무");
    const note = col(line, "메모");
    const lineErrors: string[] = [];

    const date = normalizeDateField(dateRaw);
    if (!date) lineErrors.push("날짜 형식이 올바르지 않습니다. 예: 2026-07-06");

    const client = clientByName.get(clientName);
    if (!client) lineErrors.push(`대상자 '${clientName}'을(를) 찾을 수 없습니다.`);
    const worker = workerByName.get(workerName);
    if (!worker) lineErrors.push(`지원인력 '${workerName}'을(를) 찾을 수 없습니다.`);
    if (!serviceSet.has(service)) lineErrors.push(`서비스 '${service}'이(가) 올바르지 않습니다.`);

    const startTime = normalizeTimeField(startRaw);
    if (!startTime) lineErrors.push("시작 시간 형식이 올바르지 않습니다. 예: 09:00");
    const endTime = normalizeTimeField(endRaw);
    if (!endTime) lineErrors.push("종료 시간 형식이 올바르지 않습니다. 예: 18:00");

    let isOvernightEnd = false;
    if (overnightRaw === "예") isOvernightEnd = true;
    else if (overnightRaw !== "" && overnightRaw !== "아니오") {
      lineErrors.push("야간근무는 '예' 또는 '아니오'(비워두면 아니오)여야 합니다.");
    }

    if (startTime && endTime && !isOvernightEnd && startTime >= endTime) {
      lineErrors.push("종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 야간근무를 '예'로 적어주세요.");
    }

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({
        lineNumber,
        date: date!,
        clientId: client!.id,
        clientName: client!.name,
        service,
        workerId: worker!.id,
        workerName: worker!.name,
        startTime: startTime!,
        endTime: endTime!,
        isOvernightEnd,
        note,
      });
    }
  }

  return { valid, errors };
}

export function generateScheduleTemplate(): string {
  const bom = "﻿";
  return (
    bom +
    `날짜,대상자,서비스,지원인력,시작,종료,야간근무,메모
2026-07-06,김영희,활동지원,박철수,09:00,12:00,아니오,
2026-07-07,이철수,방문요양,이영희,14:00,17:00,,오후 방문`
  );
}

// ─── 주거코치 근무표 (엑셀 그리드: 행=코치, 열=날짜) ───────────────────────────
// 화면 근무표와 같은 배치로 한 달을 통째로 올린다. 셀에는 근무 코드(N10 등),
// 주휴/연차 마커, 또는 교육 시간(교육3 = 3시간)을 적는다. 빈 칸은 건너뛴다.

const WEEKDAY_CHARS = ["일", "월", "화", "수", "목", "금", "토"];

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

function pad2Str(value: number): string {
  return String(value).padStart(2, "0");
}

/** 셀 하나를 해석. 빈 칸은 null, 알 수 없는 값은 error 문자열을 돌려준다. */
function interpretRosterCell(
  raw: string,
  presetByCode: Map<string, HouseCoachShiftPreset>,
): { kind: HouseCoachDayType; preset?: HouseCoachShiftPreset; educationMinutes?: number } | null | { error: string } {
  const value = raw.trim();
  if (!value) return null;

  // 주휴/연차 마커 (표시용 별칭 포함)
  if (value === "주휴" || value === "주휴일") return { kind: "weeklyRest" };
  if (value === "연차" || value === "연차휴가" || value === "연가") return { kind: "annualLeave" };

  // 교육·회의 N시간 (교육3, 교육 3h, 회의1.5시간 …)
  const eduMatch = value.match(/^(?:교육|회의)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:시간|h)?$/i);
  if (eduMatch) {
    const hours = Number(eduMatch[1]);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
      return { error: "교육 시간은 0보다 크고 24시간 이하여야 합니다. 예: 교육3" };
    }
    return { kind: "education", educationMinutes: Math.round(hours * 60) };
  }
  if (/^(?:교육|회의)/.test(value)) {
    return { error: "교육·회의는 시간을 함께 적어주세요. 예: 교육3" };
  }

  // 근무 코드 — 표시용 "공"(공휴일) 접두사가 붙어 있으면 떼고 매칭한다
  const codeKey = (value.startsWith("공") ? value.slice(1) : value).trim().toLowerCase();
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

  const daysInMonth = new Date(year, month, 0).getDate();
  const header = lines[0];
  // 열 위치 → 날짜(일). 첫 열은 코치명이라 건너뛰고, 나머지는 앞의 정수를 날짜로 읽는다.
  const colToDay = new Map<number, number>();
  for (let c = 1; c < header.length; c++) {
    const m = header[c].trim().match(/^(\d{1,2})/);
    if (!m) continue;
    const day = Number(m[1]);
    if (day >= 1 && day <= daysInMonth) colToDay.set(c, day);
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

  const coachByName = new Map(coaches.map((w) => [w.name, w]));
  const presetByCode = new Map(presets.map((p) => [p.code.trim().toLowerCase(), p]));

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;
    const coachName = (line[0] ?? "").trim();
    if (!coachName) continue; // 빈 줄 무시

    const coach = coachByName.get(coachName);
    if (!coach) {
      errors.push({ lineNumber, content: coachName, errors: [`주거코치 '${coachName}'을(를) 찾을 수 없습니다.`] });
      continue;
    }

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
        date: `${year}-${pad2Str(month)}-${pad2Str(day)}`,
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
 */
export function generateHouseCoachRosterTemplate(
  coaches: Worker[],
  year: number,
  month: number,
): string {
  const bom = "﻿";
  const daysInMonth = new Date(year, month, 0).getDate();
  const dayHeaders = Array.from({ length: daysInMonth }, (_, i) => {
    const day = i + 1;
    const weekday = new Date(year, month - 1, day).getDay();
    return `${day}(${WEEKDAY_CHARS[weekday]})`;
  });
  const headerRow = ["코치", ...dayHeaders].join(",");
  const rows = coaches.map((c) => [c.name, ...Array.from({ length: daysInMonth }, () => "")].join(","));
  const body = rows.length > 0 ? rows : ["코치이름을_여기에"];
  return bom + [headerRow, ...body].join("\n");
}
