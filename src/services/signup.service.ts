// src/services/signup.service.ts
// 회원가입 신청 — 무인증 공개 API. 성공하면 관리자 승인 대기 상태가 된다.
// 역할은 보내지 않는다 — 서버가 항상 지원인력(worker)으로 생성하고 관리자가 승인 시 조정한다.
import { apiSend } from "./api-client";

export async function requestSignup(input: {
  loginId: string;
  password: string;
  name: string;
}): Promise<void> {
  // 로그인 전 화면이라 인증 헤더를 싣지 않는다(`auth: false`).
  await apiSend("/api/signup", { method: "POST", json: input, auth: false, fallback: "signup-failed" });
}
