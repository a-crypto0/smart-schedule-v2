// src/domain/access/roles.test.ts
import { describe, expect, it } from "vitest";
import type { UserRole } from "@/types";
import {
  canEditScheduling,
  canReadAllClients,
  canStaffManageWorkerAccount,
  getUserRoles,
  hasAnyRole,
  hasRole,
  isActiveAdmin,
  isCenterViewer,
  isWorkerOnlyUser,
  normalizeRoles,
  parseRolesInput,
  primaryRole,
  readsAsWorkerOnly,
  ROLE_SHAPES_NEEDING_REVIEW,
  rolesShape,
  readsOwnSchedulesOnly,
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

// 서버 방향(B5-023 · 설계 D3-02) — rules와 다르게 보는 모양에서도 서버는 옛 role로 폴백한다. 폴백은 role 사본을 지울 때 함께 없앤다.
describe("getUserRoles — rules와 갈리는 모양은 옛 role로", () => {
  it.each<[string, unknown]>([
    ["빈 배열", []],
    ["모르는 값뿐인 배열", ["houseCoach", "owner"]],
    ["문자열", "admin"],
    ["맵", { admin: true }],
  ])("%s → role", (_label, roles) => {
    expect(getUserRoles({ role: "worker", roles } as never)).toEqual(["worker"]);
  });

  it("아는 값이 섞이면 아는 값만(role은 보지 않는다)", () => {
    expect(getUserRoles({ role: "admin", roles: ["worker", "bogus"] } as never)).toEqual(["worker"]);
  });
});

describe("rolesShape — 사람이 확인할 모양을 가른다", () => {
  it.each<[unknown, string]>([
    [undefined, "missing"],
    [[], "empty"],
    [["bogus"], "unknown-only"],
    ["admin", "not-array"],
    [{ admin: true }, "not-array"],
    [["worker", "bogus"], "mixed"],
    [["coach", "worker"], "valid"],
  ])("%j → %s", (roles, shape) => {
    expect(rolesShape(roles)).toBe(shape);
  });

  it("사람이 확인할 모양은 rules와 서버가 갈리는 셋이다", () => {
    expect(ROLE_SHAPES_NEEDING_REVIEW).toEqual(["empty", "unknown-only", "not-array"]);
  });
});

describe("parseRolesInput — 요청 본문의 역할(설계 D5-04)", () => {
  it("아는 역할만 담긴 배열을 정규화한다", () => {
    expect(parseRolesInput(["worker", "coach", "worker"])).toEqual(["coach", "worker"]);
  });

  it.each<[unknown]>([[[]], [["bogus"]], [["worker", "bogus"]], ["worker"], [null], [undefined]])("%j → invalid-roles", (input) => {
    expect(() => parseRolesInput(input)).toThrow("invalid-roles");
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

  it("reads schedules on the own-worker axis unless admin/staff (rules의 worker 분기만 남는 사용자)", () => {
    // 주거코치는 schedules를 읽지 못하므로 코치를 겸해도 본인 근무 축이다 — isWorkerOnlyUser와 다르다(A6-004).
    expect(readsOwnSchedulesOnly(coachWorker)).toBe(true);
    expect(readsOwnSchedulesOnly(legacyWorker)).toBe(true);
    expect(readsOwnSchedulesOnly(staffWorker)).toBe(false);
    expect(readsOwnSchedulesOnly({ role: "admin", roles: ["admin", "worker"] })).toBe(false);
    // worker가 없으면 직접 읽을 근무가 없다(주거코치 전용은 서버 경계로만 본다).
    expect(readsOwnSchedulesOnly(pureCoach)).toBe(false);
    expect(readsOwnSchedulesOnly(pureStaff)).toBe(false);
    expect(readsOwnSchedulesOnly(null)).toBe(false);
  });

  it("names the worker-branch-only reader for clients and todos too (B5-011·B5-013)", () => {
    // 대상자 요약(/api/clients/mine)과 공개 할 일 조건을 고르는 술어 — 근무 축과 같은 사람들이다.
    for (const user of [coachWorker, legacyWorker, staffWorker, pureCoach, pureStaff, null]) {
      expect(readsAsWorkerOnly(user)).toBe(readsOwnSchedulesOnly(user));
    }
    expect(readsAsWorkerOnly(coachWorker)).toBe(true);
    expect(readsAsWorkerOnly({ role: "admin", roles: ["admin", "worker"] })).toBe(false);
  });

  it("lets staff manage only worker-only accounts (겸직 탈취 방지)", () => {
    // worker를 겸한 계정은 hasRole(worker)가 참이지만 사회복지사가 건드리면 안 된다(A3-001).
    expect(canStaffManageWorkerAccount({ role: "admin", roles: ["admin", "worker"] })).toBe(false);
    expect(canStaffManageWorkerAccount(staffWorker)).toBe(false);
    expect(canStaffManageWorkerAccount({ role: "admin", roles: ["admin", "staff", "worker"] })).toBe(false);
    // 주거코치 겸직도 막는다 — 탈취하면 staff에게 막아 둔 전 대상자 검색·근무 열람을 얻는다.
    expect(canStaffManageWorkerAccount(coachWorker)).toBe(false);
    expect(canStaffManageWorkerAccount({ role: "admin", roles: ["admin"] })).toBe(false);
    expect(canStaffManageWorkerAccount(pureStaff)).toBe(false);
    expect(canStaffManageWorkerAccount(pureCoach)).toBe(false);
    expect(canStaffManageWorkerAccount(null)).toBe(false);
    expect(canStaffManageWorkerAccount({})).toBe(false);
    expect(canStaffManageWorkerAccount({ role: "worker", roles: ["worker"] })).toBe(true);
    expect(canStaffManageWorkerAccount(legacyWorker)).toBe(true);
    // roles가 우선이다 — 레거시 role이 worker여도 roles에 다른 역할이 있으면 막는다.
    expect(canStaffManageWorkerAccount({ role: "worker", roles: ["worker", "admin"] })).toBe(false);
    expect(canStaffManageWorkerAccount({ role: "worker", roles: ["worker", "coach"] })).toBe(false);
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

describe("isActiveAdmin — 마지막 활성 관리자 보호가 세는 계정(B5-015)", () => {
  it.each([
    ["활성 관리자", { roles: ["admin"], isActive: true }, true],
    ["관리자가 뒤에 있는 겸직", { role: "staff", roles: ["staff", "admin"], isActive: true }, true],
    ["옛 문서(role만)", { role: "admin", isActive: true }, true],
    ["사용 중지된 관리자", { roles: ["admin"], isActive: false }, false],
    ["활성 표시가 없는 문서", { roles: ["admin"] }, false],
    ["관리자 아님", { roles: ["staff"], isActive: true }, false],
    ["없음", undefined, false],
  ] as const)("%s → %s", (_label, user, expected) => {
    expect(isActiveAdmin(user as Parameters<typeof isActiveAdmin>[0])).toBe(expected);
  });
});
