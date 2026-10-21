import { describe, expect, it } from "vitest";
import { getBottomTabs } from "@/utils/navigation";
import type { AppUser, UserRole } from "@/types";

function user(roles: UserRole[]): AppUser {
  return {
    uid: "u1",
    loginId: "user1",
    name: "사용자",
    role: roles[0],
    roles,
    email: "user1@center.local",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("getBottomTabs", () => {
  it("gives worker and coach the two base tabs", () => {
    expect(getBottomTabs(user(["worker"])).map((t) => t.href)).toEqual(["/dashboard", "/calendar"]);
    expect(getBottomTabs(user(["coach"])).map((t) => t.href)).toEqual(["/dashboard", "/calendar"]);
  });

  it("adds 관리 for staff and admin", () => {
    expect(getBottomTabs(user(["staff"])).map((t) => t.href)).toEqual(["/dashboard", "/calendar", "/settings"]);
    expect(getBottomTabs(user(["admin"])).map((t) => t.href)).toEqual(["/dashboard", "/calendar", "/settings"]);
  });

  it("uses role union for multi-role users", () => {
    expect(getBottomTabs(user(["worker", "staff"])).map((t) => t.href)).toContain("/settings");
    expect(getBottomTabs(user(["coach", "worker"])).map((t) => t.href)).not.toContain("/settings");
  });

  it("uses the same names as the desktop menu", () => {
    expect(getBottomTabs(user(["staff"])).map((t) => t.label)).toEqual(["홈", "근무표", "관리"]);
  });

  it("returns base tabs for null user", () => {
    expect(getBottomTabs(null).map((t) => t.href)).toEqual(["/dashboard", "/calendar"]);
  });
});
