// src/services/account.service.ts
// 계정 관리 API — 생성·수정·활성 전환·비밀번호(본인 변경·관리자 재설정)·가입 승인, 데이터 초기화.
// (예전 `settings.service.ts`에서 계정 쓰기만 떼어 냈다 — B1-002.)
import type { AccountConsistencyIssue } from "@/domain/admin/accountConsistency";
import type { UserRole } from "@/types";
import { apiJson, apiSend } from "./api-client";

export async function createAccount(
  loginId: string,
  password: string,
  name: string,
  roles: UserRole[],
  profile?: { organizations?: string[]; memo?: string },
): Promise<void> {
  await apiSend("/api/admin/accounts", {
    method: "POST",
    json: { loginId, password, name, roles, ...profile },
    fallback: "Failed to create account",
  });
}

export async function updateAccount(
  uid: string,
  data: { name?: string; roles?: UserRole[]; teams?: string[]; organizations?: string[]; memo?: string },
): Promise<void> {
  await apiSend(`/api/admin/users/${uid}`, { method: "PATCH", json: data, fallback: "Failed to update account" });
}

export async function changeOwnPassword(newPassword: string): Promise<void> {
  await apiSend("/api/account/password", { method: "POST", json: { newPassword }, fallback: "Failed to change password" });
}

// 회원가입 신청 승인/거절 — admin 전용. reject는 Auth 계정과 문서를 삭제한다.
// approve 시 roles를 함께 보내면 승인하면서 역할을 조정한다(생략 시 신청 역할 유지).
export async function resolveSignupRequest(
  uid: string,
  action: "approve" | "reject",
  roles?: UserRole[],
): Promise<void> {
  await apiSend(`/api/admin/users/${uid}/approval`, {
    method: "POST",
    json: { action, ...(roles && { roles }) },
    fallback: "Failed to resolve signup request",
  });
}

export async function toggleUserActive(uid: string, isActive: boolean): Promise<void> {
  await apiSend(`/api/admin/users/${uid}/active`, { method: "PATCH", json: { isActive }, fallback: "Failed to update account" });
}

export async function resetAccountPassword(uid: string): Promise<string> {
  const data = await apiJson<{ newPassword: string }>("/api/admin/reset-password", {
    method: "POST",
    json: { uid },
    fallback: "Failed to reset password",
  });
  return data.newPassword;
}

export async function resetApplicationData(confirmText: string): Promise<void> {
  await apiSend("/api/admin/data-reset", { method: "POST", json: { confirmText }, fallback: "data-reset-failed" });
}

/** 초기화 작업 상태 — `systemOperations/data-reset` 문서 그대로(없으면 null). 데이터 관리 화면을 열 때 1읽기(설계 E19). */
export async function fetchDataResetState(): Promise<unknown> {
  const data = await apiJson<{ state?: unknown }>("/api/admin/data-reset", { fallback: "data-reset-state-failed" });
  return data.state ?? null;
}

/** Auth 계정과 사용자 문서의 어긋남(관리 › 데이터 '계정 점검' — 누를 때만, 사용자 전부 + Auth 목록을 읽는다, 설계 D9-04). */
export async function checkAccountConsistency(): Promise<{ consistent: boolean; issues: AccountConsistencyIssue[] }> {
  return apiJson("/api/admin/accounts", { fallback: "account-check-failed" });
}
