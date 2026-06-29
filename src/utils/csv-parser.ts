import { SERVICES, HOUSE_COACH_ENABLED } from "@/constants";
import { ALL_ROLES, normalizeRoles } from "@/utils/roles";
import type { UserRole, Client, Worker } from "@/types";

// 주거코치 숨김: CSV 일괄 등록에서도 coach 역할을 받지 않는다(HOUSE_COACH_ENABLED=true로 복원).
const SELECTABLE_ROLE_TOKENS: readonly string[] = HOUSE_COACH_ENABLED
  ? ALL_ROLES
  : ALL_ROLES.filter((r) => r !== "coach");
const ROLE_ERROR_MESSAGE = HOUSE_COACH_ENABLED
  ? "역할이 올바르지 않습니다. (admin/staff/worker/coach, 여러 개는 '/'로 구분)"
  : "역할이 올바르지 않습니다. (admin/staff/worker, 여러 개는 '/'로 구분)";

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

  // 헤더 확인
  if (lines.length === 0 || lines[0].length < 4) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const header = lines[0];
  const expectedHeaders = ["이름", "아이디", "비밀번호", "역할"];
  const headerMismatch = header.some((h, i) => h !== expectedHeaders[i]);
  if (headerMismatch) {
    errors.push({
      lineNumber: 1,
      content: header.join(","),
      errors: [`헤더가 올바르지 않습니다. 예: ${expectedHeaders.join(", ")}`],
    });
  }

  // 데이터 행 처리
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    if (line.length < 4) continue; // 빈 줄 무시

    const [name, loginId, password, role] = line;
    const lineErrors: string[] = [];

    // 검증
    if (!name || name.length === 0) lineErrors.push("이름은 필수입니다.");
    if (!loginId || loginId.length === 0) lineErrors.push("아이디는 필수입니다.");
    else if (!/^[a-zA-Z0-9]{3,}$/.test(loginId)) lineErrors.push("아이디는 영문+숫자 3자 이상이어야 합니다.");
    else if (existingLoginIds.includes(loginId)) lineErrors.push("이미 존재하는 아이디입니다.");

    if (!password || password.length < 6) lineErrors.push("비밀번호는 6자 이상이어야 합니다.");

    // 역할은 여러 개 가능 — 공백/슬래시/플러스/쉼표(따옴표 시)로 구분 (예: "staff/worker")
    const roleTokens = (role ?? "").split(/[\s/|+,]+/).map((t) => t.trim()).filter(Boolean);
    // 주거코치 숨김: coach 토큰은 허용 목록에서 빠져 있어 무효 토큰으로 처리된다.
    const invalidTokens = roleTokens.filter((t) => !SELECTABLE_ROLE_TOKENS.includes(t));
    const roles = normalizeRoles(roleTokens).filter((r) => HOUSE_COACH_ENABLED || r !== "coach");
    if (roleTokens.length === 0 || invalidTokens.length > 0) {
      lineErrors.push(ROLE_ERROR_MESSAGE);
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

  // 헤더 확인
  if (lines.length === 0 || lines[0].length < 1) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const header = lines[0];
  if (header[0] !== "이름") {
    errors.push({
      lineNumber: 1,
      content: header.join(","),
      errors: ["헤더는 '이름'으로 시작해야 합니다."],
    });
  }

  // 데이터 행 처리
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    if (line.length === 0 || !line[0]) continue; // 빈 줄 무시

    const name = line[0];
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
박준호,park789,password789,${HOUSE_COACH_ENABLED ? "coach/worker" : "staff/worker"}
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

  if (lines.length === 0 || lines[0].length < 9) {
    return { valid: [], errors: [{ lineNumber: 1, content: "", errors: ["CSV 형식이 잘못되었습니다."] }] };
  }

  const expectedHeaders = ["대상자", "요일", "서비스", "지원인력", "시작", "종료", "공휴일제외", "야간근무", "메모"];
  const headerMismatch = expectedHeaders.some((h, i) => lines[0][i] !== h);
  if (headerMismatch) {
    errors.push({
      lineNumber: 1,
      content: lines[0].join(","),
      errors: [`헤더가 올바르지 않습니다. 예: ${expectedHeaders.join(", ")}`],
    });
  }

  const clientNames = clients.map((c) => c.name);
  const workerNames = workers.map((w) => w.name);
  const serviceSet = new Set<string>(SERVICES);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    if (line.length < 8 || !line[0]) continue;

    const [clientName, dayStr, service, workerName, startTime, endTime, skipHolidaysStr, isOvernightStr] = line;
    const note = line[8]?.trim() ?? "";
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
