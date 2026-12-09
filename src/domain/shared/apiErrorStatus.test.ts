// src/domain/shared/apiErrorStatus.test.ts
import { describe, expect, it } from "vitest";
import { apiErrorStatus } from "@/domain/shared/apiErrorStatus";

describe("apiErrorStatus", () => {
  it("maps auth and role errors", () => {
    expect(apiErrorStatus("missing-token")).toBe(401);
    expect(apiErrorStatus("invalid-token")).toBe(401);
    expect(apiErrorStatus("admin-required")).toBe(403);
    expect(apiErrorStatus("editor-required")).toBe(403);
    expect(apiErrorStatus("active-user-required")).toBe(403);
    expect(apiErrorStatus("unassigned-client")).toBe(403);
    expect(apiErrorStatus("maintenance-mode")).toBe(503);
    // 임시 비밀번호 미변경·오래된 로그인은 인증 실패(401)가 아니라 거부(403)다 — 다시 로그인해도
    // 비밀번호를 바꾸기 전에는 같은 답이어야 화면이 로그인 반복에 빠지지 않는다(B5-005).
    expect(apiErrorStatus("must-change-password")).toBe(403);
    expect(apiErrorStatus("recent-login-required")).toBe(403);
  });

  it("maps rate limits to 429", () => {
    expect(apiErrorStatus("rate-limit-exceeded")).toBe(429);
    expect(apiErrorStatus("schedule-rate-limit-exceeded")).toBe(429);
    // 가입 대기·일일 상한은 서버 오류가 아니라 한도다(500으로 떨어지면 오류 모니터링이 오염된다).
    expect(apiErrorStatus("signup-paused")).toBe(429);
    expect(apiErrorStatus("signup-daily-limit")).toBe(429);
  });

  it("maps domain codes", () => {
    expect(apiErrorStatus("pattern-not-found")).toBe(404);
    expect(apiErrorStatus("client-not-found")).toBe(404);
    expect(apiErrorStatus("house-coach-shift-overlap")).toBe(409);
    expect(apiErrorStatus("client-has-records")).toBe(409);
    expect(apiErrorStatus("login-id-taken")).toBe(409);
    expect(apiErrorStatus("signup-not-pending")).toBe(409);
    expect(apiErrorStatus("data-reset-in-progress")).toBe(409);
    expect(apiErrorStatus("scenario-month-mismatch")).toBe(409);
    // 락 경합(근무·주거코치 근무 공통) — 서버 오류(500)가 아니라 다시 시도할 충돌이다.
    expect(apiErrorStatus("schedule-busy")).toBe(409);
    // 주거코치 주 52시간 초과는 업무 규칙 거부다 — 예전에는 500(서버 오류)으로 나갔다(A2-042).
    expect(apiErrorStatus("coach-weekly-hour-limit-exceeded")).toBe(409);
  });

  it("maps Gemini provider failures without treating quota as a server error", () => {
    expect(apiErrorStatus("ai-provider-quota-exceeded")).toBe(429);
    expect(apiErrorStatus("ai-provider-unavailable")).toBe(503);
    expect(apiErrorStatus("ai-provider-timeout")).toBe(504);
    expect(apiErrorStatus("ai-provider-key-invalid")).toBe(502);
    for (const code of ["ai-provider-request-invalid", "ai-provider-permission-denied", "ai-provider-precondition-failed", "ai-provider-model-unavailable"]) {
      expect(apiErrorStatus(code)).toBe(502);
    }
  });

  it("maps validation errors to 400", () => {
    expect(apiErrorStatus("invalid-schedule-input")).toBe(400);
    expect(apiErrorStatus("invalid-confirmation")).toBe(400);
    expect(apiErrorStatus("invalid-json")).toBe(400);
    expect(apiErrorStatus("request-too-large")).toBe(413);
    expect(apiErrorStatus("cannot-remove-own-admin")).toBe(400);
    // 관리자 안전장치(B5-015) — 본인 사용 중지는 요청이 틀렸고(400), 마지막 활성 관리자는 지금 상태와 부딪힌다(409). 경로 uid 형식은 400.
    expect(apiErrorStatus("cannot-deactivate-self")).toBe(400);
    expect(apiErrorStatus("cannot-remove-last-admin")).toBe(409);
    expect(apiErrorStatus("invalid-uid")).toBe(400);
  });

  // 업무 거부는 서버 오류(500)가 아니다 — 근무 경로 밖(할 일·패턴·공용 경로)에서도 같은 상태다(설계 D5-05 — 예전 500).
  it("업무 거부 코드는 공용 매핑에서도 409", () => {
    for (const code of ["inactive-client", "daily-limit-exceeded", "annual-limit-exceeded", "pair-support-capacity-exceeded", "schedule-batch-writes-exceeded", "setup-completed", "setup-in-progress"]) {
      expect(apiErrorStatus(code), code).toBe(409);
    }
  });

  it("AI 거부·형식 오류는 502, 설정 안 됨은 503", () => {
    for (const code of ["ai-parse-refused", "ai-parse-invalid-output", "ai-roster-refused", "ai-roster-invalid-output"]) {
      expect(apiErrorStatus(code), code).toBe(502);
    }
    expect(apiErrorStatus("ai-not-configured")).toBe(503);
  });

  // 코드가 아닌 영어 본문 11곳을 코드로 바꿨다 — 상태는 예전 그대로(설계 D5-05).
  it("최초 설정·공휴일·계정의 옛 영어 본문 자리는 같은 상태의 코드다", () => {
    expect(apiErrorStatus("setup-unavailable")).toBe(404);
    expect(apiErrorStatus("setup-not-configured")).toBe(503);
    expect(apiErrorStatus("setup-forbidden")).toBe(403);
    expect(apiErrorStatus("invalid-holiday-period")).toBe(400);
    expect(apiErrorStatus("holiday-api-key-missing")).toBe(400);
    expect(apiErrorStatus("holiday-api-failed")).toBe(502);
    expect(apiErrorStatus("invalid-active-state")).toBe(400);
  });

  it("defaults to 500 for unknown messages", () => {
    expect(apiErrorStatus("Internal server error")).toBe(500);
    expect(apiErrorStatus("boom")).toBe(500);
  });
});
