// src/services/signup.service.ts
// 회원가입 신청 — 무인증 공개 API. 성공하면 관리자 승인 대기 상태가 된다.
import type { UserRole } from "@/types";

export async function requestSignup(input: {
  loginId: string;
  password: string;
  name: string;
  roles: UserRole[];
}): Promise<void> {
  const response = await fetch("/api/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "signup-failed");
  }
}
