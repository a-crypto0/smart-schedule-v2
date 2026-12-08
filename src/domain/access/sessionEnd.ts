// src/domain/access/sessionEnd.ts
// 로그인이 끝난 세션을 알아보는 표 — "다시 로그인해야만 풀리는" 실패와 보통 실패를 가른다(사용자 결정 2026-11-18, A4-012).
//
// 끝난 세션은 두 가지다.
//  - `expired`: 토큰이 만료·폐기됐다. 관리자가 비밀번호를 초기화하면 서버가 `revokeRefreshTokens`로 세션 갱신을 끊는다 —
//    민감 경로(`checkRevoked`)는 바로 401 `invalid-token`, 나머지는 ID 토큰이 끝나는 1시간 안에 웹 SDK가 갱신에 실패한다.
//  - `inactive`: 계정이 사용 중지됐다. 사용자 문서 `isActive`가 꺼지면 서버가 403 `active-user-required`를 내고,
//    Auth 계정도 비활성이라 웹 SDK는 갱신 때 `auth/user-disabled`를 낸다.
//
// ⚠️ 보통 권한 거부(`admin-required`·`editor-required` 등 403)는 세션이 살아 있으므로 여기에 넣지 않는다. 임시 비밀번호
// (`must-change-password`)·최근 로그인(`recent-login-required`)도 각자 화면이 안내하므로 넣지 않는다.

import { API_ERROR_CODES } from "@/domain/shared/apiErrorCodes";

export type SessionEndReason = "expired" | "inactive";

/**
 * 서버가 이 토큰으로는 안 된다고 답한 코드(401) — 서버 `requireActiveUser`가 SDK 원문을 이 둘로 정규화한다.
 * ⚠️ 끝난 세션의 **후보**일 뿐이다 — 서버가 공개키·사용자 조회에 실패해도 같은 코드다. api-client는 토큰을 새로 받아 확인한 뒤 올린다.
 */
const EXPIRED_API_CODES: ReadonlySet<string> = new Set(["missing-token", "invalid-token"]);
/** 계정이 쓸 수 없는 상태라는 코드(403) — 사용자 문서가 비활성·없음·역할 없음, 또는 Auth 계정 비활성. */
const INACTIVE_API_CODE = "active-user-required" as const;

/**
 * 서버 오류 응답(상태 + 본문 코드)이 끝난 세션인가. 상태와 코드가 함께 맞아야 한다 — 다른 403·401은 보통 실패다.
 * `inactive`(403)는 서버가 사용자 문서를 읽고 낸 답이라 확정이고, `expired`(401)는 확인이 필요한 후보다(`lib/session-end`의 `probeSessionEnd`).
 */
export function sessionEndReasonFromApi(status: number, code: unknown): SessionEndReason | null {
  if (typeof code !== "string") return null;
  if (status === 401 && EXPIRED_API_CODES.has(code)) return "expired";
  if (status === 403 && code === INACTIVE_API_CODE) return "inactive";
  return null;
}

/**
 * Firebase Auth 웹 SDK가 토큰을 받다 낸 오류가 끝난 세션인가. 웹 SDK는 이 경우 스스로 로그아웃도 한다
 * (`auth/user-token-expired` — 폐기·만료·계정 삭제, `auth/user-disabled` — 사용 중지). 망 오류 등은 null — 세션이 끝났다고 볼 수 없다.
 */
export function sessionEndReasonFromAuthError(error: unknown): SessionEndReason | null {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  if (code === "auth/user-disabled") return "inactive";
  if (code === "auth/user-token-expired" || code === "auth/invalid-user-token") return "expired";
  return null;
}

/** 끝난 세션을 화면 쪽 서버 코드로 — 세션 안내 뒤에도 각 화면의 오류 문구가 영어 SDK 원문 대신 이것을 번역한다. */
export function apiCodeForSessionEnd(reason: SessionEndReason): string {
  return reason === "inactive" ? INACTIVE_API_CODE : "invalid-token";
}

/** 안내 문구 — 알림과 로그인 화면이 같은 문장을 쓴다. 각 화면의 오류 문구와도 같다(오류 코드표의 그 코드 문구). */
export const SESSION_END_MESSAGES: Record<SessionEndReason, string> = {
  expired: API_ERROR_CODES["invalid-token"].message,
  inactive: API_ERROR_CODES[INACTIVE_API_CODE].message,
};

/** 로그인 화면 주소에 이유를 싣는 이름(`/login?session=expired`). 로그아웃은 새로 고침으로 화면을 다시 띄우므로 주소로 넘긴다. */
export const SESSION_END_QUERY_KEY = "session";

export function loginPathForSessionEnd(reason: SessionEndReason): string {
  return `/login?${SESSION_END_QUERY_KEY}=${reason}`;
}

/** 로그인 화면 주소의 쿼리(`?session=…`)에서 이유를 읽는다. 모르는 값이면 null. */
export function sessionEndReasonFromSearch(search: string): SessionEndReason | null {
  const value = new URLSearchParams(search).get(SESSION_END_QUERY_KEY);
  return value === "expired" || value === "inactive" ? value : null;
}
