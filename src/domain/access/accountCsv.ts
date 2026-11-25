// src/domain/access/accountCsv.ts
// 계정 CSV — 이름·아이디·비밀번호·역할.
import { ALL_ROLES, normalizeRoles } from "@/domain/access/roles";
import type { UserRole } from "@/types";
import { parseCSV, resolveHeaderIndexOrError, type ParseError } from "@/domain/shared/csv/core";

export interface ParsedAccount {
  lineNumber: number;
  name: string;
  loginId: string;
  password: string;
  roles: UserRole[];
}

/** 화면에 쓰는 한글 역할명도 CSV에서 그대로 받는다 (영문 코드와 혼용 가능) */
const ROLE_ALIASES: Record<string, UserRole> = {
  admin: "admin", 관리자: "admin",
  staff: "staff", 사회복지사: "staff",
  worker: "worker", 지원인력: "worker",
  coach: "coach", 주거코치: "coach",
};

/** 오류 목록에서 가린 칸 — 적은 값은 옮기지 않는다(B5-019). */
const MASKED = "(가림)";

/** 계정 CSV가 읽는 열 — 템플릿 순서. */
const ACCOUNT_COLUMNS = ["이름", "아이디", "비밀번호", "역할"];

/** 빈 칸은 비어 있다는 것 자체가 오류 이유일 수 있어 그대로 두고, 적힌 칸만 가린다. */
function mask(value: string): string {
  return value.length > 0 ? MASKED : "";
}

/**
 * 머리줄 오류의 `content` — 열 이름으로 알아본 칸만 보이고 나머지는 가린다(B5-019).
 * 엑셀로 직접 만든 명단은 머리줄 없이 계정부터 적는 일이 많다. 그러면 첫 줄이 곧 계정이라
 * 원래 줄을 옮기면 첫 사람의 비밀번호가 오류 목록에 남는다.
 */
function maskedHeaderContent(header: string[]): string {
  return header.map((cell) => (ACCOUNT_COLUMNS.includes(cell.trim()) ? cell : mask(cell))).join(",");
}

/**
 * 오류 줄의 `content` — 원래 줄을 잇지 않고, 열 이름으로 읽은 값만 템플릿 순서(이름·아이디·비밀번호·역할)로 쓴다.
 * 오류 목록은 파일로 내려받아 PC·공유 폴더에 남으므로 임시 비밀번호를 옮기지 않는다(B5-019).
 * - 비밀번호 칸은 늘 가린다. 머리줄에 없는 칸(비고, 같은 이름의 두 번째 열, 머리줄보다 많은 칸)은 옮기지 않는다.
 * - 역할 칸이 올바른 역할이 아니면 아이디·역할도 가린다 — 이름에 쉼표가 들어가 칸이 밀리거나 빈 칸을 지워 당겨지면
 *   비밀번호가 역할·아이디 자리로 옮겨 온다. 역할은 템플릿 마지막 열이라 칸이 밀리면 거의 늘 틀린다.
 */
function maskedRowContent(
  cells: { name: string; loginId: string; password: string; role: string },
  roleIsValid: boolean,
): string {
  return [
    cells.name,
    roleIsValid ? cells.loginId : mask(cells.loginId),
    mask(cells.password),
    roleIsValid ? cells.role : mask(cells.role),
  ].join(",");
}

/**
 * 계정 CSV 파싱 및 검증
 * 수식 무해화 `'`는 떼지 않는다(`keepFormulaGuard`) — 계정 CSV는 앱이 내보내는 형식이 아니고 비밀번호는 적은 글자 그대로다.
 */
export function parseAccountsFromCSV(
  csvText: string,
  existingLoginIds: string[]
): { valid: ParsedAccount[]; errors: ParseError[] } {
  const lines = parseCSV(csvText, { keepFormulaGuard: true });
  const valid: ParsedAccount[] = [];
  const errors: ParseError[] = [];

  // 헤더 확인 — 열 순서는 무관, 필수 열 이름만 있으면 됨
  const header = resolveHeaderIndexOrError(lines, ACCOUNT_COLUMNS);
  if (header.error) {
    return { valid: [], errors: [{ ...header.error, content: maskedHeaderContent(lines[0] ?? []) }] };
  }
  const { col } = header;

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
    const roleIsValid = roleTokens.length > 0 && invalidTokens.length === 0;
    if (!roleIsValid) {
      lineErrors.push(
        "역할이 올바르지 않습니다. (관리자/사회복지사/지원인력/주거코치 또는 admin/staff/worker/coach, 여러 개는 '/'로 구분)",
      );
    }

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: maskedRowContent({ name, loginId, password, role }, roleIsValid), errors: lineErrors });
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

/** 계정 CSV 화면 안내 — 템플릿의 비밀번호 칸은 자리값이라 직접 적어야 한다(B5-019). */
export const ACCOUNT_CSV_HELP =
  "비밀번호 칸은 6자 이상으로 직접 적어 주세요. 템플릿의 예시 줄은 그대로 올리면 등록되지 않습니다.";

/** 템플릿 예시 줄의 비밀번호 칸 — 6자보다 짧아 그대로 올리면 그 줄은 오류가 된다(B5-019). */
const ACCOUNT_TEMPLATE_PASSWORD_PLACEHOLDER = "직접입력";

/**
 * CSV 템플릿 생성 (다운로드용)
 * UTF-8 BOM 추가하여 Excel에서 한글이 제대로 표시되도록 함.
 * 예시 줄에는 누구나 아는 비밀번호도 관리자 줄도 두지 않는다 — 템플릿을 고치지 않고 올리면 알려진 비밀번호의
 * 계정(관리자 포함)이 생겼다(B5-019). 비밀번호 칸은 자리값이라 그대로 올리면 모든 줄이 오류다.
 */
export function generateAccountTemplate(): string {
  const bom = "\uFEFF"; // UTF-8 BOM
  const pw = ACCOUNT_TEMPLATE_PASSWORD_PLACEHOLDER;
  return (
    bom +
    `이름,아이디,비밀번호,역할
김철수,kim123,${pw},사회복지사
이영희,lee456,${pw},지원인력
박준호,park789,${pw},주거코치/지원인력`
  );
}
