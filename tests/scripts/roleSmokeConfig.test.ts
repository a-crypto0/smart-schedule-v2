// tests/scripts/roleSmokeConfig.test.ts
import { describe, expect, it } from "vitest";
import roleSmokeCore from "../../scripts/role-smoke-core.js";

const { collectRoleCredentials, normalizeBaseUrl, getExpectedApiChecks } = roleSmokeCore as {
  collectRoleCredentials: (env: Record<string, string | undefined>) => {
    roles: Array<{ role: string; loginId: string; password: string }>;
    missing: string[];
  };
  normalizeBaseUrl: (value: string | undefined) => string | null;
  getExpectedApiChecks: () => Array<{
    method: string;
    path: string;
    body: unknown;
    expectedStatusByRole: Record<string, number>;
  }>;
};

describe("role smoke configuration", () => {
  it("normalizes preview base URLs", () => {
    expect(normalizeBaseUrl("https://example.vercel.app/")).toBe("https://example.vercel.app");
    expect(normalizeBaseUrl("")).toBeNull();
    expect(normalizeBaseUrl(undefined)).toBeNull();
  });

  it("collects role credentials and reports missing env names", () => {
    const config = collectRoleCredentials({
      SMOKE_ADMIN_LOGIN_ID: "admin",
      SMOKE_ADMIN_PASSWORD: "pw",
      SMOKE_STAFF_LOGIN_ID: "staff",
      SMOKE_WORKER_PASSWORD: "pw",
    });

    expect(config.roles).toEqual([{ role: "admin", loginId: "admin", password: "pw" }]);
    expect(config.missing).toContain("SMOKE_STAFF_PASSWORD");
    expect(config.missing).toContain("SMOKE_COACH_LOGIN_ID");
    expect(config.missing).toContain("SMOKE_WORKER_LOGIN_ID");
  });

  it("defines non-mutating API checks for every role", () => {
    const checks = getExpectedApiChecks();

    expect(checks).toHaveLength(3);
    expect(checks.every((check) => check.method === "POST")).toBe(true);
    expect(checks.find((check) => check.path === "/api/admin/accounts")?.expectedStatusByRole).toMatchObject({
      admin: 400,
      staff: 403,
      coach: 403,
      worker: 403,
    });
    expect(checks.find((check) => check.path === "/api/schedules")?.body).toEqual({ items: [] });
  });
});
