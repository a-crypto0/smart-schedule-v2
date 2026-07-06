import { describe, expect, it } from "vitest";
import { apiErrorStatus } from "./apiErrorStatus";

describe("apiErrorStatus", () => {
  it("maps auth and role errors", () => {
    expect(apiErrorStatus("missing-token")).toBe(401);
    expect(apiErrorStatus("admin-required")).toBe(403);
    expect(apiErrorStatus("editor-required")).toBe(403);
    expect(apiErrorStatus("active-user-required")).toBe(403);
    expect(apiErrorStatus("unassigned-client")).toBe(403);
    expect(apiErrorStatus("admin-role-forbidden")).toBe(403);
  });

  it("maps rate limits to 429", () => {
    expect(apiErrorStatus("rate-limit-exceeded")).toBe(429);
    expect(apiErrorStatus("schedule-rate-limit-exceeded")).toBe(429);
  });

  it("maps domain codes by suffix conventions", () => {
    expect(apiErrorStatus("pattern-not-found")).toBe(404);
    expect(apiErrorStatus("client-not-found")).toBe(404);
    expect(apiErrorStatus("house-coach-shift-overlap")).toBe(409);
    expect(apiErrorStatus("client-has-records")).toBe(409);
    expect(apiErrorStatus("login-id-taken")).toBe(409);
    expect(apiErrorStatus("signup-not-pending")).toBe(409);
  });

  it("maps validation errors to 400", () => {
    expect(apiErrorStatus("invalid-schedule-input")).toBe(400);
    expect(apiErrorStatus("invalid-confirmation")).toBe(400);
    expect(apiErrorStatus("cannot-remove-own-admin")).toBe(400);
  });

  it("defaults to 500 for unknown messages", () => {
    expect(apiErrorStatus("Internal server error")).toBe(500);
    expect(apiErrorStatus("boom")).toBe(500);
  });
});
