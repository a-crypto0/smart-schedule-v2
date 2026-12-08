// src/server/http/scheduleMutationErrorStatus.test.ts
import { describe, expect, it } from "vitest";
import { apiErrorStatus } from "@/domain/shared/apiErrorStatus";
import { getScheduleMutationErrorStatus, normalizeScheduleMutationError } from "@/server/http/scheduleMutationErrorStatus";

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
  // 저장·삭제 경로가 실제로 던지는 코드와 그 상태. 공용 매핑(오류 코드표)과 갈라지는 곳은 `*-not-found` 400 하나뿐이고
  // 나머지는 표를 따른다(A3-024·설계 D5-05).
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
    // 사회복지사가 지운(비활성)·없는 대상자의 근무를 옮기거나 지웠다 — 이 경로의 `*-not-found` 계약(사용자 결정 2026-11-25).
    ["client-not-found", 400],
    // 대상자 문서의 연간 한도 값이 숫자가 아니다.
    ["invalid-client-limit", 400],
    // 같은 id가 두 번 오거나 DELETE id가 잘못됐다(A3-042).
    ["invalid-schedule-ids", 400],
    ["schedule-overlap", 409],
    ["inactive-client", 409],
    ["pair-support-capacity-exceeded", 409],
    ["daily-limit-exceeded", 409],
    ["annual-limit-exceeded", 409],
    ["schedule-batch-writes-exceeded", 409],
    // 공용 매핑과 같아야 하는데 500으로 갈라져 있던 것(A3-024) — 점검 중·본문 초과는 서버 오류가 아니다.
    ["maintenance-mode", 503],
    ["request-too-large", 413],
    // 락 경합이 SDK 재시도를 넘긴 것 — 원문(`10 ABORTED…`) 500 대신 다시 시도하라는 409(A3-024).
    ["schedule-busy", 409],
    ["Internal server error", 500],
  ];

  it.each(ROUTE_CODES)("%s → %i", (code, status) => {
    expect(getScheduleMutationErrorStatus(code)).toBe(status);
  });
});

describe("getScheduleMutationErrorStatus — 이 경로만의 계약 밖은 공용 매핑과 같다(A3-024)", () => {
  it.each([
    "admin-required", "worker-required", "rate-limit-exceeded", "ai-provider-timeout", "data-reset-in-progress",
    "client-has-records", "house-coach-shift-overlap", "schedule-busy", "invalid-anything", "unknown-code", "",
  ])("%s", (code) => {
    expect(getScheduleMutationErrorStatus(code)).toBe(apiErrorStatus(code));
  });

  it("이 경로만의 계약 — 없는 문서는 400(공용 404). 한도 초과·비활성 대상자는 공용에서도 409다(설계 D5-05 — 예전 500)", () => {
    expect([getScheduleMutationErrorStatus("schedule-not-found"), apiErrorStatus("schedule-not-found")]).toEqual([400, 404]);
    expect([getScheduleMutationErrorStatus("client-not-found"), apiErrorStatus("client-not-found")]).toEqual([400, 404]);
    expect([getScheduleMutationErrorStatus("daily-limit-exceeded"), apiErrorStatus("daily-limit-exceeded")]).toEqual([409, 409]);
    expect([getScheduleMutationErrorStatus("inactive-client"), apiErrorStatus("inactive-client")]).toEqual([409, 409]);
  });
});

describe("normalizeScheduleMutationError — 락 경합(ABORTED)을 코드로", () => {
  it("SDK가 재시도를 다 쓰고 던진 ABORTED(gRPC 10)는 schedule-busy", () => {
    const aborted = Object.assign(new Error("10 ABORTED: Too much contention on these documents. Please try again."), { code: 10 });
    expect((normalizeScheduleMutationError(aborted) as Error).message).toBe("schedule-busy");
  });

  it("그 밖의 오류는 그대로 돌려준다", () => {
    const other = Object.assign(new Error("9 FAILED_PRECONDITION: index"), { code: 9 });
    expect(normalizeScheduleMutationError(other)).toBe(other);
    const coded = new Error("schedule-overlap");
    expect(normalizeScheduleMutationError(coded)).toBe(coded);
    expect(normalizeScheduleMutationError("x")).toBe("x");
  });
});
