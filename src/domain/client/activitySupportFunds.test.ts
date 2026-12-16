// src/domain/client/activitySupportFunds.test.ts
import { describe, expect, it } from "vitest";
import {
  ACTIVITY_SUPPORT_FUND_TABLE,
  ACTIVITY_SUPPORT_FUNDS,
  activitySupportFundLabel,
  activitySupportVoucherTotal,
  isActivitySupportFund,
} from "@/domain/client/activitySupportFunds";

describe("활동지원 재원 코드표", () => {
  it("코드·순서·라벨·이월 여부 — 국비만 이월한다", () => {
    expect(ACTIVITY_SUPPORT_FUNDS).toEqual(["national", "metro", "district"]);
    expect(ACTIVITY_SUPPORT_FUNDS.map(activitySupportFundLabel)).toEqual(["복지부", "서울시", "지역구"]);
    expect(ACTIVITY_SUPPORT_FUNDS.filter((fund) => ACTIVITY_SUPPORT_FUND_TABLE[fund].carriesOver)).toEqual(["national"]);
  });

  it("표 밖 키(옛 한글 키 포함)는 재원이 아니다", () => {
    expect(isActivitySupportFund("national")).toBe(true);
    expect(isActivitySupportFund("복지부")).toBe(false);
    expect(isActivitySupportFund("toString")).toBe(false);
    expect(isActivitySupportFund(undefined)).toBe(false);
  });

  it("재원 합계 — 빠진 재원은 0, 재원 구분이 없으면 0", () => {
    expect(activitySupportVoucherTotal({ national: 100, metro: 20, district: 5 })).toBe(125);
    expect(activitySupportVoucherTotal({ metro: 20 })).toBe(20);
    expect(activitySupportVoucherTotal(undefined)).toBe(0);
  });
});
