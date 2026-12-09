// src/domain/access/signup.ts
// 회원가입(자가 가입) 입력 검증 — 순수 로직 (서버 라우트 /api/signup 이 소비).
//
// 가입 시 역할은 선택할 수 없다. 서버가 항상 지원인력(worker)으로 생성하고,
// 관리자가 승인하면서 필요 시 역할을 조정한다(/api/admin/users/[uid]/approval).
// 요청 본문의 역할 입력은 아예 받지 않으므로 admin 자가 가입은 구조적으로 불가능하다.

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/domain/shared/inputLimits";

export const LOGIN_ID_PATTERN = /^[a-zA-Z0-9]{3,20}$/;
const NAME_MAX_LENGTH = 30;

/**
 * 비밀번호 길이 규칙(6~128자) — 가입·본인 변경(`/api/account/password`)이 같은 규칙을 쓴다.
 * 변경 경로가 리터럴 6·128을 따로 들고 있었다(A3-056).
 */
export function isValidPasswordLength(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH;
}

interface SignupInput {
  loginId: string;
  password: string;
  name: string;
}

/**
 * 가입 요청 본문을 검증·정규화한다. 실패 시 아래 코드로 throw:
 * - `invalid-login-id` : 영문+숫자 3~20자가 아님
 * - `invalid-password` : 6자 미만
 * - `invalid-name`     : 비어 있거나 30자 초과
 */
export function validateSignupInput(body: unknown): SignupInput {
  const raw = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;

  const loginId = typeof raw.loginId === "string" ? raw.loginId.trim() : "";
  if (!LOGIN_ID_PATTERN.test(loginId)) throw new Error("invalid-login-id");

  const password = typeof raw.password === "string" ? raw.password : "";
  if (!isValidPasswordLength(password)) throw new Error("invalid-password");

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length === 0 || name.length > NAME_MAX_LENGTH) throw new Error("invalid-name");

  return { loginId, password, name };
}
