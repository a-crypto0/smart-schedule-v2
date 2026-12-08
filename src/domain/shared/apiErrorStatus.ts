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
  // 주거코치 근무가 같은 주(월~일) 52시간을 넘는다 — 업무 규칙 거부다. 예전에는 500(서버 오류)으로 나갔다(A2-042).
  "coach-weekly-hour-limit-exceeded",
  "scenario-month-mismatch",
  // 마지막 활성 관리자를 끄거나 관리자 역할을 빼려 했다 — 지금 상태(남은 관리자 수)와 부딪힌다(B5-015). 본인 사용 중지는 400.
  "cannot-remove-last-admin",
  // 같은 날짜를 여럿이 동시에 저장해 락 경합이 SDK 재시도를 넘겼다 — 근무(/api/schedules)와 주거코치 근무
  // (/api/house-coach-shifts)가 같은 date-* 락을 잡으므로 두 경로가 함께 낸다(A3-024, 사용자 결정 2026-11-18).
  "schedule-busy",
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
  if (message.startsWith("invalid-") || message === "cannot-remove-own-admin" || message === "cannot-deactivate-self") return 400;
  return 500;
}
