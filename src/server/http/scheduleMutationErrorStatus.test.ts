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
