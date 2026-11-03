import { describe, expect, it } from "vitest";
import {
  getActivitySupportEffectiveLimit,
  getActivitySupportHolidayBonus,
  getDayActivityExtendedHours,
  getSeniorSessionLimit,
  getSeoulHolidayExtraHours,
  isMyeongjeolMonth,
} from "@/domain/client/clientLimits";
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

describe("getSeniorSessionLimit", () => {
  // 정본은 편집 화면이 쓰는 serviceLimits.시니어다. 옛 필드만 읽던 시절에는 편집값이 무시됐다(A2-004).
  it("reads the edited serviceLimits.시니어", () => {
    expect(getSeniorSessionLimit(client({ serviceLimits: { 시니어: 15 } }))).toBe(15);
  });

  it("prefers serviceLimits.시니어 over the legacy 시니어SessionLimit", () => {
    expect(getSeniorSessionLimit(client({ serviceLimits: { 시니어: 12 }, 시니어SessionLimit: 20 }))).toBe(12);
  });

  it("keeps an explicit 0 instead of falling back", () => {
    expect(getSeniorSessionLimit(client({ serviceLimits: { 시니어: 0 }, 시니어SessionLimit: 20 }))).toBe(0);
  });

  it("falls back to the legacy 시니어SessionLimit when serviceLimits has no 시니어", () => {
    expect(getSeniorSessionLimit(client({ serviceLimits: { 활동지원: 40 }, 시니어SessionLimit: 18 }))).toBe(18);
  });

  it("defaults to 20 when neither is set", () => {
    expect(getSeniorSessionLimit(client({}))).toBe(20);
  });
});

describe("isMyeongjeolMonth", () => {
  it("detects 설날/추석 (대체공휴일 명칭 포함)", () => {
    expect(isMyeongjeolMonth(["설날"])).toBe(true);
    expect(isMyeongjeolMonth(["추석", "추석 다음날"])).toBe(true);
    expect(isMyeongjeolMonth(["설날 다음날"])).toBe(true);
  });

  it("returns false for non-명절 holidays or empty months", () => {
    expect(isMyeongjeolMonth([])).toBe(false);
    expect(isMyeongjeolMonth(["삼일절", "어린이날", "현충일"])).toBe(false);
  });
});

describe("getSeoulHolidayExtraHours", () => {
  it("returns 0 when unset", () => {
    expect(getSeoulHolidayExtraHours(client({}))).toBe(0);
  });

  it("returns the configured hours", () => {
    expect(getSeoulHolidayExtraHours(client({ 활동지원명절추가시간: 20 }))).toBe(20);
  });

  it("treats invalid values as 0", () => {
    expect(getSeoulHolidayExtraHours(client({ 활동지원명절추가시간: -5 }))).toBe(0);
    expect(getSeoulHolidayExtraHours(client({ 활동지원명절추가시간: Number.NaN }))).toBe(0);
  });
});

describe("getActivitySupportHolidayBonus", () => {
  const seoulClient = client({ 활동지원명절추가시간: 20 });

  it("adds the extra hours only in 명절 months", () => {
    expect(getActivitySupportHolidayBonus(seoulClient, ["추석"])).toBe(20);
  });

  it("returns 0 in non-명절 months even when configured", () => {
    expect(getActivitySupportHolidayBonus(seoulClient, ["어린이날"])).toBe(0);
    expect(getActivitySupportHolidayBonus(seoulClient, [])).toBe(0);
  });

  it("returns 0 when the client has no extra hours configured", () => {
    expect(getActivitySupportHolidayBonus(client({}), ["설날"])).toBe(0);
  });
});
