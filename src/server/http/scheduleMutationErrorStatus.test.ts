// src/server/http/scheduleMutationErrorStatus.test.ts
import { describe, expect, it } from "vitest";
import { getScheduleMutationErrorStatus } from "@/server/http/scheduleMutationErrorStatus";

describe("getScheduleMutationErrorStatus", () => {
  it("maps schedule mutation rate limit failures to HTTP 429", () => {
    expect(getScheduleMutationErrorStatus("schedule-rate-limit-exceeded")).toBe(429);
    expect(getScheduleMutationErrorStatus("invalid-token")).toBe(401);
    expect(getScheduleMutationErrorStatus("invalid-schedule-input")).toBe(400);
    expect(getScheduleMutationErrorStatus("schedule-overlap")).toBe(409);
    // 근무 저장도 임시 비밀번호 계정은 403이다(공용 매핑과 같은 계약, B5-005) — 500이면 서버 오류로 보인다.
    expect(getScheduleMutationErrorStatus("must-change-password")).toBe(403);
  });

  it("쓰기 상한 초과는 429가 아니라 409로 매핑된다 (한도 초과 계열)", () => {
    expect(getScheduleMutationErrorStatus("schedule-batch-writes-exceeded")).toBe(409);
  });
});

describe("getScheduleMutationErrorStatus — /api/schedules가 던지는 코드 전부(공용 매핑과 대조)", () => {
  // 저장·삭제 경로가 실제로 던지는 코드와 그 상태. 공용 매핑과 갈라지는 곳은 일부러 둔 계약이다(A3-024).
  const ROUTE_CODES: Array<[string, number]> = [
    ["missing-token", 401],
    ["invalid-token", 401],
    ["editor-required", 403],
    ["active-user-required", 403],
    ["must-change-password", 403],
    ["unassigned-client", 403],
    ["schedule-rate-limit-exceeded", 429],
    ["invalid-json", 400],
    ["invalid-schedule-input", 400],
    ["invalid-time-range", 400],
    ["invalid-pair-support", 400],
    ["invalid-assignment", 400],
    ["invalid-schedule-batch-size", 400],
    ["invalid-schedule-batch-span", 400],
    ["schedule-not-found", 400],
    ["schedule-overlap", 409],
    ["inactive-client", 409],
    ["pair-support-capacity-exceeded", 409],
    ["daily-limit-exceeded", 409],
    ["annual-limit-exceeded", 409],
    ["schedule-batch-writes-exceeded", 409],
    ["maintenance-mode", 500],
    ["request-too-large", 500],
    ["Internal server error", 500],
  ];

  it.each(ROUTE_CODES)("%s → %i", (code, status) => {
    expect(getScheduleMutationErrorStatus(code)).toBe(status);
  });
});
