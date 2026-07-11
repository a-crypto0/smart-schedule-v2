import { describe, expect, it } from "vitest";
import type { UserRole } from "@/types";
import {
  canEditScheduling,
  canManageAccounts,
  canReadAllClients,
  getUserRoles,
  hasAnyRole,
  hasRole,
  isWorkerOnlyUser,
  normalizeRoles,
  primaryRole,
} from "@/domain/access/roles";

type Bearer = { role?: UserRole; roles?: UserRole[] };

const coachWorker: Bearer = { role: "coach", roles: ["coach", "worker"] };
const staffWorker: Bearer = { role: "staff", roles: ["staff", "worker"] };
const legacyWorker: Bearer = { role: "worker" };

describe("getUserRoles", () => {
  it("returns the roles array when present", () => {
    expect(getUserRoles(coachWorker)).toEqual(["coach", "worker"]);
  });

  it("falls back to the legacy single role", () => {
    expect(getUserRoles(legacyWorker)).toEqual(["worker"]);
  });

  it("dedupes and ignores invalid entries", () => {
    expect(getUserRoles({ roles: ["worker", "worker", "bogus"] as unknown as UserRole[] })).toEqual(["worker"]);
  });

  it("returns an empty array for null/empty", () => {
    expect(getUserRoles(null)).toEqual([]);
    expect(getUserRoles({})).toEqual([]);
  });
});

describe("hasRole / hasAnyRole", () => {
  it("matches any owned role (union semantics)", () => {
    expect(hasRole(coachWorker, "coach")).toBe(true);
    expect(hasRole(coachWorker, "worker")).toBe(true);
    expect(hasRole(coachWorker, "admin")).toBe(false);
    expect(hasAnyRole(coachWorker, ["admin", "worker"])).toBe(true);
    expect(hasAnyRole(coachWorker, ["admin", "staff"])).toBe(false);
  });

  it("works on legacy single-role docs", () => {
    expect(hasRole(legacyWorker, "worker")).toBe(true);
    expect(hasRole(legacyWorker, "coach")).toBe(false);
  });
});

describe("capability helpers", () => {
  it("treats coach+worker as a full reader but not an editor", () => {
    expect(canReadAllClients(coachWorker)).toBe(true);   // coach 권한
    expect(canEditScheduling(coachWorker)).toBe(false);  // admin/staff 아님
    expect(canManageAccounts(coachWorker)).toBe(false);
  });

  it("treats staff+worker as an editor", () => {
    expect(canEditScheduling(staffWorker)).toBe(true);
    expect(hasRole(staffWorker, "worker")).toBe(true);
  });

  it("identifies worker-only users (no full-read roles)", () => {
    expect(isWorkerOnlyUser(legacyWorker)).toBe(true);
    expect(isWorkerOnlyUser(coachWorker)).toBe(false);
    expect(isWorkerOnlyUser(staffWorker)).toBe(false);
    expect(isWorkerOnlyUser(null)).toBe(false);
    expect(isWorkerOnlyUser({})).toBe(false);
  });
});

describe("primaryRole / normalizeRoles", () => {
  it("picks the highest-privilege role as primary", () => {
    expect(primaryRole({ roles: ["worker", "coach"] })).toBe("coach");
    expect(primaryRole({ roles: ["worker", "staff"] })).toBe("staff");
    expect(primaryRole({ roles: ["worker", "admin"] })).toBe("admin");
  });

  it("normalizes arbitrary input to a deduped, ordered, valid role array", () => {
    expect(normalizeRoles(["worker", "coach", "worker"])).toEqual(["coach", "worker"]);
    expect(normalizeRoles("staff")).toEqual(["staff"]);
    expect(normalizeRoles(["bogus", "admin"])).toEqual(["admin"]);
    expect(normalizeRoles([])).toEqual([]);
    expect(normalizeRoles(undefined)).toEqual([]);
  });
});
