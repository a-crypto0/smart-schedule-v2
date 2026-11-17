// src/server/http/scheduleMutationErrorStatus.ts
// /api/schedules 전용 오류 코드 → HTTP 상태. 다른 라우트는 공용 `domain/shared/apiErrorStatus.ts`를 쓴다.
//
// 서버만 쓰는 매핑이라 `domain/schedule/scheduleMutation.ts`에서 옮겼다(B1-004). 공용 매핑과 갈라진 곳
// (`*-not-found`는 404가 아니라 400, `request-too-large`·`maintenance-mode`는 413·503이 아니라 500)을 합치는 일은
// B1 2-B(A3-024)가 따로 다룬다 — 여기서는 옮기기만 했다.

export function getScheduleMutationErrorStatus(message: string): number {
  if (message === "missing-token" || message === "invalid-token") return 401;
  if (
    message === "editor-required" ||
    message === "active-user-required" ||
    message === "must-change-password" ||
    message === "unassigned-client"
  ) return 403;
  if (message === "schedule-rate-limit-exceeded") return 429;
  if (message.startsWith("invalid-") || message.endsWith("-not-found")) return 400;
  if (message.endsWith("-exceeded") || message === "schedule-overlap" || message === "inactive-client") return 409;
  return 500;
}
