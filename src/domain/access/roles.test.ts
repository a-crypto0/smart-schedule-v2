import { describe, expect, it } from "vitest";
import type { UserRole } from "@/types";
import {
  canEditScheduling,
  canManageAccounts,
  canReadAllClients,
  getUserRoles,
  hasAnyRole,
  hasRole,
  isCenterViewer,
  isWorkerOnlyUser,
  normalizeRoles,
  primaryRole,
} from "@/domain/access/roles";

type Bearer = { role?: UserRole; roles?: UserRole[] };

const coachWorker: Bearer = { role: "coach", roles: ["coach", "worker"] };
const staffWorker: Bearer = { role: "staff", roles: ["staff", "worker"] };
const pureStaff: Bearer = { role: "staff", roles: ["staff"] };
const pureCoach: Bearer = { role: "coach", roles: ["coach"] };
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
  it("does not give coach+worker a full read (검색으로 하나씩 열 뿐)", () => {
    // 주거코치는 대상자 전체 명단을 가질 수 없다 — rules에서 clients·schedules·todos를 뺐고
    // 열람은 /api/clients/search · /api/schedules/by-clients 서버 경계를 거친다.
    expect(canReadAllClients(coachWorker)).toBe(false);
    expect(canEditScheduling(coachWorker)).toBe(false);  // admin/staff 아님
    expect(canManageAccounts(coachWorker)).toBe(false);
  });

  it("treats staff+worker as an editor", () => {
    expect(canEditScheduling(staffWorker)).toBe(true);
    expect(hasRole(staffWorker, "worker")).toBe(true);
  });

  it("limits the full-client read to admin (staff는 담당, coach는 검색)", () => {
    expect(canReadAllClients(pureStaff)).toBe(false);
    expect(canReadAllClients(staffWorker)).toBe(false);
    expect(canReadAllClients(pureCoach)).toBe(false);
    expect(canReadAllClients({ role: "admin", roles: ["admin"] })).toBe(true);
  });

  it("treats admin/staff/coach as center viewers (worker-only UI가 아님)", () => {
    expect(isCenterViewer(pureStaff)).toBe(true);
    expect(isCenterViewer(staffWorker)).toBe(true);
    expect(isCenterViewer(pureCoach)).toBe(true);
    expect(isCenterViewer(legacyWorker)).toBe(false);
    expect(isCenterViewer(null)).toBe(false);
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
