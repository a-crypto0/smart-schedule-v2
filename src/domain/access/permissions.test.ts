import { describe, expect, it } from "vitest";
import type { AppUser, Client, Schedule } from "@/types";
import {
  canEditSchedule,
  canViewClient,
  getAssignedClients,
  getCalendarSelectAllClientIds,
  getDefaultClientScope,
  getVisibleClientScope,
  historicalCacheKey,
  isAssignedToClient,
} from "@/domain/access/permissions";

const admin = { uid: "admin-1", role: "admin" } as AppUser;
const staff = { uid: "staff-1", role: "staff" } as AppUser;
const worker = { uid: "worker-1", role: "worker" } as AppUser;
const clients = [
  { id: "assigned", assignedStaffIds: ["staff-1", "worker-1"] },
  { id: "other", assignedStaffIds: [] },
] as Client[];

describe("permission helpers", () => {
  it("allows administrators to edit clients without assignment", () => {
    const schedule = { clientId: "other" } as Schedule;
    expect(isAssignedToClient(admin, "other", clients)).toBe(true);
    expect(canEditSchedule(admin, schedule, clients)).toBe(true);
    expect(getAssignedClients(admin, clients)).toEqual(clients);
  });

  it("keys historical schedule caches by user and role", () => {
    expect(historicalCacheKey(admin, 2026, 6)).not.toBe(historicalCacheKey(worker, 2026, 6));
  });

  it("keeps staff subscriptions assigned by default but allows explicit read scope", () => {
    expect(getDefaultClientScope(staff, clients)).toEqual(["assigned"]);
    expect(getVisibleClientScope(staff, clients, ["other"])).toEqual(["other"]);
    expect(getDefaultClientScope(admin, clients)).toBeNull();
  });

  it("treats a coach+worker as a full-scope reader (coach grant wins)", () => {
    const coachWorker = { uid: "worker-1", role: "coach", roles: ["coach", "worker"] } as AppUser;
    // coach 권한으로 전체 조회 (담당으로 한정되지 않음)
    expect(getDefaultClientScope(coachWorker, clients)).toBeNull();
    expect(canViewClient(coachWorker, "other", clients)).toBe(true);
    // 그러나 편집 권한(admin/staff)은 없음
    const schedule = { clientId: "assigned" } as Schedule;
    expect(canEditSchedule(coachWorker, schedule, clients)).toBe(false);
  });

  it("treats a staff+worker as an editor scoped to assigned clients", () => {
    const staffWorker = { uid: "staff-1", role: "staff", roles: ["staff", "worker"] } as AppUser;
    expect(canEditSchedule(staffWorker, { clientId: "assigned" } as Schedule, clients)).toBe(true);
    expect(canEditSchedule(staffWorker, { clientId: "other" } as Schedule, clients)).toBe(false);
  });

  it("limits calendar select-all to a social worker's assigned clients", () => {
    expect(getCalendarSelectAllClientIds(staff, clients)).toEqual(["assigned"]);
    expect(getCalendarSelectAllClientIds(admin, clients)).toEqual(["assigned", "other"]);
  });

  it("keeps administrator scope when an administrator also has the staff role", () => {
    const adminStaff = { uid: "admin-1", role: "admin", roles: ["admin", "staff"] } as AppUser;
    expect(getCalendarSelectAllClientIds(adminStaff, clients)).toEqual(["assigned", "other"]);
  });
});
