import { describe, expect, it } from "vitest";
import { getActivitySupportEffectiveLimit, getDayActivityExtendedHours } from "./clientLimits";
import type { Client } from "@/types";

function client(overrides: Partial<Client>): Client {
  return {
    id: "c1",
    name: "대상자",
    assignedStaffIds: [],
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("getDayActivityExtendedHours", () => {
  it("returns 0 when unset", () => {
    expect(getDayActivityExtendedHours(client({}))).toBe(0);
  });

  it("returns configured hours", () => {
    expect(getDayActivityExtendedHours(client({ 주간활동ExtendedHours: 10 }))).toBe(10);
  });

  it("treats invalid values as 0", () => {
    expect(getDayActivityExtendedHours(client({ 주간활동ExtendedHours: -3 }))).toBe(0);
    expect(getDayActivityExtendedHours(client({ 주간활동ExtendedHours: Number.NaN }))).toBe(0);
  });
});

describe("getActivitySupportEffectiveLimit", () => {
  it("deducts extended hours from the 활동지원 limit", () => {
    const c = client({ serviceLimits: { 활동지원: 400 }, 주간활동ExtendedHours: 10 });
    expect(getActivitySupportEffectiveLimit(c)).toBe(390);
  });

  it("returns the base limit when 확장형 is unused", () => {
    const c = client({ serviceLimits: { 활동지원: 400 } });
    expect(getActivitySupportEffectiveLimit(c)).toBe(400);
  });

  it("returns undefined when 활동지원 limit is unset", () => {
    expect(getActivitySupportEffectiveLimit(client({ 주간활동ExtendedHours: 10 }))).toBeUndefined();
  });

  it("clamps at 0 when deduction exceeds the limit", () => {
    const c = client({ serviceLimits: { 활동지원: 5 }, 주간활동ExtendedHours: 10 });
    expect(getActivitySupportEffectiveLimit(c)).toBe(0);
  });
});
