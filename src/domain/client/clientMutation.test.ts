// src/domain/client/clientMutation.test.ts
import { describe, expect, it } from "vitest";
import {
  assertClientCarryoverYear,
  assertClientMutationAllowed,
  assertStaffCanMutateClient,
  normalizeClientMutationInput,
} from "@/domain/client/clientMutation";
import type { Client } from "@/types";

const assignedClient: Client = {
  id: "client-1",
  name: "Client",
  assigneeIds: ["staff-1"],
  isActive: true,
  createdAt: "2026-06-06T00:00:00.000Z",
};

describe("client mutation validation", () => {
  it("requires a year for new or changed initial carryover without rejecting legacy edits", () => {
    const legacy = { ...assignedClient, activitySupportInitialCarryover: 20 };
    expect(() => assertClientCarryoverYear(undefined, { activitySupportInitialCarryover: 20 }, [])).toThrow("invalid-client-input");
    expect(() => assertClientCarryoverYear(legacy, { name: "Changed" }, [])).not.toThrow();
    expect(() => assertClientCarryoverYear(legacy, { activitySupportInitialCarryover: 25 }, [])).toThrow("invalid-client-input");
    expect(() => assertClientCarryoverYear(legacy, { activitySupportInitialCarryover: 25,
      activitySupportCarryoverStartYear: 2026 }, [])).not.toThrow();
  });
  it("normalizes service setting updates and explicit delete fields", () => {
    expect(normalizeClientMutationInput({
      id: "client-1",
      data: {
        serviceLimits: { "활동지원": 40, "돌봄코치": 12 },
        activitySupportCarryoverStartMonth: 3,
        careCoachAnnualLimit: 240,
      },
      deleteFields: ["longTermCareGrade", "longTermCareDaycareBonus"],
    })).toEqual({
      id: "client-1",
      data: {
        serviceLimits: { "활동지원": 40, "돌봄코치": 12 },
        activitySupportCarryoverStartMonth: 3,
        careCoachAnnualLimit: 240,
      },
      deleteFields: ["longTermCareGrade", "longTermCareDaycareBonus"],
    });
  });

  it("rejects negative or non-finite client limits", () => {
    expect(() => normalizeClientMutationInput({
      id: "client-1",
      data: { careCoachAnnualLimit: -1 },
    })).toThrow("invalid-client-input");

    expect(() => normalizeClientMutationInput({
      id: "client-1",
      data: { serviceLimits: { "활동지원": Number.POSITIVE_INFINITY } },
    })).toThrow("invalid-client-input");
  });

  it("accepts dayActivityExtendedHours as a staff-editable service setting", () => {
    const input = normalizeClientMutationInput({
      id: "client-1",
      data: { dayActivityExtendedHours: 10.5 },
    });
    expect(input.data.dayActivityExtendedHours).toBe(10.5);
    expect(() => assertClientMutationAllowed(input, "staff")).not.toThrow();

    const removal = normalizeClientMutationInput({
      id: "client-1",
      data: {},
      deleteFields: ["dayActivityExtendedHours"],
    });
    expect(() => assertClientMutationAllowed(removal, "staff")).not.toThrow();
  });

  it("rejects invalid dayActivityExtendedHours values", () => {
    expect(() => normalizeClientMutationInput({
      id: "client-1",
      data: { dayActivityExtendedHours: -2 },
    })).toThrow("invalid-client-input");

    expect(() => normalizeClientMutationInput({
      id: "client-1",
      data: { dayActivityExtendedHours: "10" },
    })).toThrow("invalid-client-input");
  });

  // 데이케어 가산은 true만 저장한다(해제 = 키 삭제). 대상자별 월 한도액은 없다 — 단가표의 등급별 한도액이다(사용자 결정 2026-12-16).
  it("데이케어 가산은 true만 받고, 옛 대상자별 월 한도액(longTermCareMonthlyAmount)은 모르는 필드다", () => {
    expect(normalizeClientMutationInput({ id: "client-1", data: { longTermCareDaycareBonus: true } }).data)
      .toEqual({ longTermCareDaycareBonus: true });
    for (const value of [false, "true", 1]) {
      expect(() => normalizeClientMutationInput({ id: "client-1", data: { longTermCareDaycareBonus: value } as never }))
        .toThrow("invalid-client-input");
    }
    expect(() => normalizeClientMutationInput({ id: "client-1", data: { longTermCareMonthlyAmount: 1_500_000 } as never }))
      .toThrow("invalid-client-field");
  });

  it("allows staff service settings but rejects assignment changes", () => {
    const serviceSettings = normalizeClientMutationInput({
      id: "client-1",
      data: { serviceLimits: { "활동지원": 40 } },
      deleteFields: ["activitySupportInitialCarryover"],
    });
    expect(() => assertClientMutationAllowed(serviceSettings, "staff")).not.toThrow();

    const assignmentChange = normalizeClientMutationInput({
      id: "client-1",
      data: { assigneeIds: ["staff-2"] },
    });
    expect(() => assertClientMutationAllowed(assignmentChange, "staff")).toThrow("invalid-client-field");
  });

  it("requires staff users to be assigned to the target client", () => {
    expect(() => assertStaffCanMutateClient({ uid: "staff-1", role: "staff" }, assignedClient)).not.toThrow();
    expect(() => assertStaffCanMutateClient({ uid: "staff-2", role: "staff" }, assignedClient)).toThrow("unassigned-client");
    expect(() => assertStaffCanMutateClient({ uid: "admin-1", role: "admin" }, assignedClient)).not.toThrow();
  });

  it("사회복지사에게 지운(비활성) 담당 대상자는 없는 대상자다 — client-not-found, 범위 밖은 지웠든 없든 unassigned-client(설계 D3-05), 관리자는 고친다", () => {
    const deleted = { ...assignedClient, isActive: false };
    expect(() => assertStaffCanMutateClient({ uid: "staff-1", role: "staff" }, deleted)).toThrow("client-not-found");
    expect(() => assertStaffCanMutateClient({ uid: "staff-1", role: "staff" }, undefined)).toThrow("unassigned-client");
    expect(() => assertStaffCanMutateClient({ uid: "staff-2", role: "staff" }, deleted)).toThrow("unassigned-client");
    expect(() => assertStaffCanMutateClient({ uid: "admin-1", role: "admin" }, deleted)).not.toThrow();
    expect(() => assertStaffCanMutateClient({ uid: "admin-1", role: "admin" }, undefined)).toThrow("client-not-found");
  });
});
