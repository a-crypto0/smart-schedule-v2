// src/features/settings/components/account/accountParts.tsx
// AccountList에서 분리한 공용 상수 + 활성 토글 스위치(행·모달·목록이 공유).
"use client";
import { PASSWORD_MIN_LENGTH } from "@/domain/access/signup";
import type { AppUser, UserRole } from "@/types";

export const ROLES: UserRole[] = ["admin", "staff", "coach", "worker"];

export const ROLE_BADGES: Record<UserRole, string> = {
  admin: "bg-red-100 text-red-700 border-red-200",
  staff: "bg-blue-100 text-blue-700 border-blue-200",
  coach: "bg-purple-100 text-purple-700 border-purple-200",
  worker: "bg-emerald-100 text-emerald-700 border-emerald-200",
};

/** 계정 수정·사용 중지·가입 승인 실패 → 문구. 서버는 코드만 보낸다 — 영문 코드가 그대로 보이지 않게(B5-015 관리자 안전장치 포함). */
export const UPDATE_ERROR_LABELS: Record<string, string> = {
  "cannot-remove-own-admin": "본인 계정의 관리자 역할은 제거할 수 없습니다.",
  "cannot-deactivate-self": "본인 계정은 사용 중지할 수 없습니다.",
  "cannot-remove-last-admin": "남은 관리자가 없게 되어 바꿀 수 없습니다. 다른 관리자 계정을 먼저 켜 주세요.",
  "signup-not-pending": "이미 처리된 가입 신청입니다. 화면을 새로 고쳐 주세요.",
  "invalid-name": "이름이 올바르지 않습니다.",
  "invalid-roles": "역할을 1개 이상 선택해주세요.",
};

/** 계정 수정·사용 중지·가입 승인 실패 → 문구. 아는 코드는 우리말로, 나머지는 `fallback`. */
export function accountErrorMessage(error: unknown, fallback: string): string {
  return UPDATE_ERROR_LABELS[error instanceof Error ? error.message : ""] ?? fallback;
}

/** 가입 승인 대기(회원가입 신청) 계정. */
export const isPendingSignup = (account: AppUser): boolean => account.approvalStatus === "pending";

/**
 * 이 계정과 이름이 같은 다른 계정(띄어쓰기 무시) — 승인 화면이 신청마다 보인다(B5-015). 실제 인력 이름으로 신청해 아이디를 먼저 잡는
 * 경우를 승인 전에 알아보게 한다. 신청서에는 이름·아이디·신청 시각만 있다(가입이 그것만 받는다).
 */
export function sameNameAccounts(accounts: readonly AppUser[], account: AppUser): AppUser[] {
  const key = (account.name ?? "").replace(/\s+/g, "");
  return key ? accounts.filter((other) => other.uid !== account.uid && (other.name ?? "").replace(/\s+/g, "") === key) : [];
}

const CREATE_ERROR_LABELS: Record<string, string> = {
  "login-id-taken": "이미 사용 중인 아이디입니다.",
  "invalid-login-id": "아이디는 영문+숫자 3~20자여야 합니다.",
  "invalid-password": `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`,
  "invalid-name": "이름이 올바르지 않습니다.",
  "invalid-roles": "역할을 1개 이상 선택해주세요.",
  "rate-limit-exceeded": "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.",
};

/**
 * 계정 추가 실패 → 토스트 문구. 서버는 오류 코드(또는 원문을 지운 "Internal server error")만 보내므로
 * 그대로 띄우면 영문 코드가 보인다 — 아는 코드는 우리말로, 나머지는 일반 문구로 바꾼다.
 */
export function accountCreateErrorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  return CREATE_ERROR_LABELS[code] ?? "계정을 만들지 못했습니다. 잠시 후 다시 시도해주세요.";
}

/** 활성/비활성 토글 스위치 — 켜짐(초록)=활성. */
export function ActiveSwitch({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={checked ? "계정 비활성화" : "계정 활성화"}
      title={checked ? "활성 — 클릭하면 비활성화" : "비활성 — 클릭하면 활성화"}
      onClick={onToggle}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
        checked ? "bg-emerald-500" : "bg-gray-300"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}
