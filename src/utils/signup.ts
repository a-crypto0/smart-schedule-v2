// src/utils/signup.ts
// 회원가입(자가 가입) 입력 검증 — 순수 로직 (서버 라우트 /api/signup 이 소비).
//
// 관리자(admin) 역할은 자가 가입이 절대 불가능하다. admin 을 포함해 요청하면
// 조용히 걸러내지 않고 `admin-role-forbidden` 으로 명시적으로 거부한다
// (악의적 요청을 감사 가능하게 실패시키기 위함).

import { normalizeRoles } from "@/utils/roles";
import type { UserRole } from "@/types";

/** 자가 가입으로 신청 가능한 역할 — admin 제외. 승인 시 관리자가 역할을 조정할 수 있다. */
export const SIGNUP_ALLOWED_ROLES: readonly UserRole[] = ["staff", "coach", "worker"] as const;

export const LOGIN_ID_PATTERN = /^[a-zA-Z0-9]{3,20}$/;
export const PASSWORD_MIN_LENGTH = 6;
export const NAME_MAX_LENGTH = 30;

export interface SignupInput {
  loginId: string;
  password: string;
  name: string;
  roles: UserRole[];
}

/**
 * 가입 요청 본문을 검증·정규화한다. 실패 시 아래 코드로 throw:
 * - `invalid-login-id`  : 영문+숫자 3~20자가 아님
 * - `invalid-password`  : 6자 미만
 * - `invalid-name`      : 비어 있거나 30자 초과
 * - `admin-role-forbidden` : admin 역할을 요청함 (절대 불가)
 * - `invalid-roles`     : 유효한 역할이 없음
 */
export function validateSignupInput(body: unknown): SignupInput {
  const raw = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;

  const loginId = typeof raw.loginId === "string" ? raw.loginId.trim() : "";
  if (!LOGIN_ID_PATTERN.test(loginId)) throw new Error("invalid-login-id");

  const password = typeof raw.password === "string" ? raw.password : "";
  if (password.length < PASSWORD_MIN_LENGTH) throw new Error("invalid-password");

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length === 0 || name.length > NAME_MAX_LENGTH) throw new Error("invalid-name");

  const roles = normalizeRoles(raw.roles);
  if (roles.includes("admin")) throw new Error("admin-role-forbidden");
  if (roles.length === 0 || !roles.every((role) => SIGNUP_ALLOWED_ROLES.includes(role))) {
    throw new Error("invalid-roles");
  }

  return { loginId, password, name, roles };
}
