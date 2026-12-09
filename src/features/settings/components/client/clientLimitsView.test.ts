// src/features/settings/components/client/clientLimitsView.test.ts
import { describe, expect, it } from "vitest";
import { getClientLimitChips } from "@/features/settings/components/client/clientLimitsView";
import type { Client } from "@/types";

const baseClient: Client = {
  id: "c1",
  name: "대상자",
  assignedStaffIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("getClientLimitChips", () => {
  it("returns chips for set limits in SERVICE_NAMES order with correct units", () => {
    const client: Client = {
      ...baseClient,
      serviceLimits: { 주간활동: 20, 활동지원: 40, 시니어: 12, 방문요양: 30 },
    };

    const chips = getClientLimitChips(client);

    // SERVICE_NAMES 순서: 활동지원 → 방문요양 → 주간활동 → ... → 시니어
    expect(chips.map((c) => c.service)).toEqual(["활동지원", "방문요양", "주간활동", "시니어"]);
    expect(chips.find((c) => c.service === "시니어")?.unit).toBe("회");
    expect(chips.find((c) => c.service === "활동지원")).toEqual({ service: "활동지원", value: 40, unit: "h" });
  });

  it("excludes zero/negative/undefined and handles no limits", () => {
    expect(getClientLimitChips(baseClient)).toEqual([]);
    const client: Client = {
      ...baseClient,
      serviceLimits: { 활동지원: 0, 주간활동: 15 },
    };
    expect(getClientLimitChips(client).map((c) => c.service)).toEqual(["주간활동"]);
  });
});
