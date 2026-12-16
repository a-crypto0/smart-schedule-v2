// src/domain/client/clientLimits.test.ts
import { describe, expect, it } from "vitest";
import {
  getActivitySupportEffectiveLimit,
  getDayActivityExtendedDeduction,
  getDayActivityExtendedHours,
  getSeniorSessionLimit,
  getSeoulHolidayExtraHours,
  getWelfareAllocationAfterExtended,
  isDayActivityExtended,
  isMyeongjeolMonth,
} from "@/domain/client/clientLimits";
import type { Client } from "@/types";

function client(overrides: Partial<Client>): Client {
  return {
    id: "c1",
    name: "대상자",
    assigneeIds: [],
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
    expect(getDayActivityExtendedHours(client({ dayActivityExtendedHours: 10 }))).toBe(10);
  });

  it("treats invalid values as 0", () => {
    expect(getDayActivityExtendedHours(client({ dayActivityExtendedHours: -3 }))).toBe(0);
    expect(getDayActivityExtendedHours(client({ dayActivityExtendedHours: Number.NaN }))).toBe(0);
  });
});

describe("isDayActivityExtended", () => {
  // 편집 화면의 체크 상태 = 키가 있느냐(체크 해제는 키 삭제). 이용 시간 값은 차감과 무관하다.
  it("is checked whenever a valid usage-hours value is stored, including 0", () => {
    expect(isDayActivityExtended(client({ dayActivityExtendedHours: 10 }))).toBe(true);
    expect(isDayActivityExtended(client({ dayActivityExtendedHours: 0 }))).toBe(true);
  });

  it("is unchecked when the key is missing or invalid", () => {
    expect(isDayActivityExtended(client({}))).toBe(false);
    expect(isDayActivityExtended(client({ dayActivityExtendedHours: -3 }))).toBe(false);
    expect(isDayActivityExtended(client({ dayActivityExtendedHours: Number.NaN }))).toBe(false);
  });
});

describe("확장형 차감 — 복지부에서 그 해의 시간을 뺀다 (A2-002)", () => {
  // 2026년 차감 시간은 20h(업무 결정 2026-11-10). 입력한 이용 시간(6·10)은 차감과 무관하다.
  it("deducts the year's fixed hours from 복지부, not the entered usage hours", () => {
    const c = client({ serviceLimits: { 활동지원: 100 }, activitySupportVoucher: { national: 100 }, dayActivityExtendedHours: 6 });
    expect(getDayActivityExtendedDeduction(c, 2026)).toBe(20);
    expect(getWelfareAllocationAfterExtended(c, 100, 2026)).toBe(80);
    expect(getActivitySupportEffectiveLimit(c, 2026)).toBe(80);
  });

  it("takes the deduction only from 복지부 for mixed funding — 서울시·지역구 stay whole", () => {
    const c = client({
      serviceLimits: { 활동지원: 100 },
      activitySupportVoucher: { national: 50, metro: 30, district: 20 },
      dayActivityExtendedHours: 10,
    });
    expect(getDayActivityExtendedDeduction(c, 2026)).toBe(20);
    expect(getWelfareAllocationAfterExtended(c, 50, 2026)).toBe(30); // 이월의 월 배정
    expect(getActivitySupportEffectiveLimit(c, 2026)).toBe(80);     // 30 + 서울시 30 + 지역구 20
  });

  it("clamps at 0 when 복지부 is smaller than the deduction — the rest is not taken from 서울시", () => {
    // 예전에는 한도 전체(60)에서 입력 시간을 빼 서울시 몫까지 줄였다.
    const c = client({
      serviceLimits: { 활동지원: 60 }, activitySupportVoucher: { national: 10, metro: 50 }, dayActivityExtendedHours: 10,
    });
    expect(getDayActivityExtendedDeduction(c, 2026)).toBe(10);
    expect(getWelfareAllocationAfterExtended(c, 10, 2026)).toBe(0);
    expect(getActivitySupportEffectiveLimit(c, 2026)).toBe(50); // 서울시 50은 그대로
  });

  it("deducts nothing when the voucher has no 복지부 at all", () => {
    const c = client({ serviceLimits: { 활동지원: 40 }, activitySupportVoucher: { metro: 40 }, dayActivityExtendedHours: 10 });
    expect(getDayActivityExtendedDeduction(c, 2026)).toBe(0);
    expect(getActivitySupportEffectiveLimit(c, 2026)).toBe(40);
  });

  it("keeps legacy documents without a funding split deducting from the whole limit", () => {
    // 재원 구분이 없으면 복지부 몫을 모른다 — 차감을 없애 한도를 부풀리지 않고 종전처럼 한도 전체에서 뺀다.
    expect(getActivitySupportEffectiveLimit(client({ serviceLimits: { 활동지원: 400 }, dayActivityExtendedHours: 10 }), 2026))
      .toBe(380);
    expect(getActivitySupportEffectiveLimit(client({ serviceLimits: { 활동지원: 5 }, dayActivityExtendedHours: 10 }), 2026))
      .toBe(0);
  });

  it("leaves everything untouched when 확장형 is not checked", () => {
    const c = client({ serviceLimits: { 활동지원: 400 }, activitySupportVoucher: { national: 400 } });
    expect(getDayActivityExtendedDeduction(c, 2026)).toBe(0);
    expect(getWelfareAllocationAfterExtended(c, 400, 2026)).toBe(400);
    expect(getActivitySupportEffectiveLimit(c, 2026)).toBe(400);
  });

  it("returns undefined when 활동지원 limit is unset", () => {
    expect(getActivitySupportEffectiveLimit(client({ dayActivityExtendedHours: 10 }), 2026)).toBeUndefined();
  });
});

describe("getSeniorSessionLimit", () => {
  // 정본은 편집 화면이 쓰는 serviceLimits.시니어다. 옛 필드만 읽던 시절에는 편집값이 무시됐다(A2-004).
  it("reads the edited serviceLimits.시니어", () => {
    expect(getSeniorSessionLimit(client({ serviceLimits: { 시니어: 15 } }))).toBe(15);
  });

  it("keeps an explicit 0 instead of the default", () => {
    expect(getSeniorSessionLimit(client({ serviceLimits: { 시니어: 0 } }))).toBe(0);
  });

  it("defaults to 20 when serviceLimits has no 시니어", () => {
    expect(getSeniorSessionLimit(client({ serviceLimits: { 활동지원: 40 } }))).toBe(20);
  });

  it("defaults to 20 when nothing is set", () => {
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
    expect(getSeoulHolidayExtraHours(client({ activitySupportLunarHolidayExtraHours: 20 }))).toBe(20);
  });

  it("treats invalid values as 0", () => {
    expect(getSeoulHolidayExtraHours(client({ activitySupportLunarHolidayExtraHours: -5 }))).toBe(0);
    expect(getSeoulHolidayExtraHours(client({ activitySupportLunarHolidayExtraHours: Number.NaN }))).toBe(0);
  });
});
