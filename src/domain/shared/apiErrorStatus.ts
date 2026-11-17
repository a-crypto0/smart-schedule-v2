// src/domain/shared/apiErrorStatus.ts
// API 라우트 공용 오류 코드 → HTTP status 매핑.
// 각 라우트가 복붙하던 statusFor를 통합한 것으로, 기존 라우트별 매핑의 상위집합이다.
// /api/schedules는 이 매핑을 따르되 자기 계약(예: schedule-not-found → 400, 한도 초과 → 409)만 덮어쓴다
// — getScheduleMutationErrorStatus(server/http/scheduleMutationErrorStatus).

const FORBIDDEN_CODES = new Set([
  "admin-required",
  "editor-required",
  "active-user-required",
  "unassigned-client",
  "worker-target-required",
  // 지원인력 전용 요약(`/api/clients/mine`)을 다른 역할이 부를 때.
  "worker-required",
  "scenario-forbidden",
  // 임시 비밀번호를 아직 안 바꾼 계정 — 비밀번호 변경 경로 말고는 막는다(B5-005).
  "must-change-password",
  // 비밀번호 변경은 최근(10분) 로그인한 세션만 — `domain/access/recentLogin.ts`.
  "recent-login-required",
]);

const CONFLICT_CODES = new Set([
  "client-has-records",
  "login-id-taken",
  "signup-not-pending",
  "house-coach-day-conflict",
  "scenario-month-mismatch",
]);

export function apiErrorStatus(message: string): number {
  if (message === "missing-token" || message === "invalid-token") return 401;
  if (message === "request-too-large") return 413;
  if (message === "maintenance-mode") return 503;
  if (message === "ai-provider-unavailable") return 503;
  if (message === "ai-provider-timeout") return 504;
  if (message === "ai-provider-key-invalid") return 502;
  if (["ai-provider-request-invalid", "ai-provider-permission-denied", "ai-provider-precondition-failed", "ai-provider-model-unavailable"].includes(message)) return 502;
  if (FORBIDDEN_CODES.has(message)) return 403;
  if (message === "rate-limit-exceeded" || message === "schedule-rate-limit-exceeded" || message === "ai-provider-quota-exceeded") return 429;
  if (message === "signup-paused" || message === "signup-daily-limit") return 429;
  if (message.endsWith("-not-found")) return 404;
  if (message.endsWith("-overlap") || CONFLICT_CODES.has(message)) return 409;
  if (message === "data-reset-in-progress") return 409;
  if (message.startsWith("invalid-") || message === "cannot-remove-own-admin") return 400;
  return 500;
}
