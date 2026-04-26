import type { UserRole } from "@/types";

export interface ParsedAccount {
  lineNumber: number;
  name: string;
  loginId: string;
  password: string;
  role: UserRole;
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
 * CSV 문자열을 파싱 (일반)
 */
export function parseCSV(csvText: string): string[][] {
  // UTF-8 BOM 제거
  let text = csvText.startsWith("\uFEFF") ? csvText.slice(1) : csvText;

  const lines = text.trim().split("\n");
  return lines.map((line) => {
    // 간단한 CSV 파싱 (따옴표 처리 기본)
    return line.split(",").map((cell) => cell.trim());
  });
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

    const validRoles: UserRole[] = ["admin", "staff", "worker", "houseCoach"];
    if (!role || !validRoles.includes(role as UserRole)) lineErrors.push("역할이 올바르지 않습니다. (admin/staff/worker/houseCoach)");

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: line.join(","), errors: lineErrors });
    } else {
      valid.push({
        lineNumber,
        name,
        loginId,
        password,
        role: role as UserRole,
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
박준호,park789,password789,houseCoach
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
