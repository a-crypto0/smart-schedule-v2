// src/domain/shared/csv/accounts.ts
// 계정 CSV — 이름·아이디·비밀번호·역할.
import { ALL_ROLES, normalizeRoles } from "@/domain/access/roles";
import type { UserRole } from "@/types";
import { buildHeaderIndex, parseCSV, type ParseError } from "@/domain/shared/csv/core";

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
