// src/services/signup.service.ts
// 회원가입 신청 — 무인증 공개 API. 성공하면 관리자 승인 대기 상태가 된다.
// 역할은 보내지 않는다 — 서버가 항상 지원인력(worker)으로 생성하고 관리자가 승인 시 조정한다.

export async function requestSignup(input: {
  loginId: string;
  password: string;
  name: string;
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
