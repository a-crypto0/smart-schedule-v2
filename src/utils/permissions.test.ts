import { describe, expect, it } from "vitest";
import type { AppUser, Client, Schedule } from "@/types";
import {
  canEditSchedule,
  getAssignedClients,
  getDefaultClientScope,
  getVisibleClientScope,
  historicalCacheKey,
  isAssignedToClient,
} from "./permissions";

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
});
