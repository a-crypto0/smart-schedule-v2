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

/** 오류 목록에 남기는 비밀번호 자리 — 적은 값은 옮기지 않는다(B5-019). */
const MASKED_PASSWORD = "(가림)";

/**
 * 오류 줄의 `content` — 원래 줄을 쉼표로 잇되 '비밀번호' 열(같은 이름 열이 여럿이면 모두)은 가린다.
 * 오류 목록은 파일로 내려받아 PC·공유 폴더에 남으므로 임시 비밀번호를 옮기지 않는다(B5-019).
 * 빈 칸은 비어 있다는 것 자체가 오류 이유일 수 있어 그대로 둔다.
 */
function maskedLine(header: string[], line: string[]): string {
  return line
    .map((cell, i) => (header[i]?.trim() === "비밀번호" && cell.length > 0 ? MASKED_PASSWORD : cell))
    .join(",");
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
  const header = resolveHeaderIndexOrError(lines, ["이름", "아이디", "비밀번호", "역할"]);
  if (header.error) return { valid: [], errors: [header.error] };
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
    if (roleTokens.length === 0 || invalidTokens.length > 0) {
      lineErrors.push(
        "역할이 올바르지 않습니다. (관리자/사회복지사/지원인력/주거코치 또는 admin/staff/worker/coach, 여러 개는 '/'로 구분)",
      );
    }

    if (lineErrors.length > 0) {
      errors.push({ lineNumber, content: maskedLine(lines[0], line), errors: lineErrors });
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
