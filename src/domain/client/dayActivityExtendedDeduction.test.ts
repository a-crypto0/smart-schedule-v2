// src/domain/client/dayActivityExtendedDeduction.test.ts
// 확장형 차감 시간의 연도 조회 규칙 — 표에 없는 해를 어떻게 다루는지 고정한다.
import { describe, expect, it } from "vitest";
import {
  DAY_ACTIVITY_EXTENDED_DEDUCTION_HOURS_BY_YEAR,
  getDayActivityExtendedDeductionHours,
} from "@/domain/client/dayActivityExtendedDeduction";

describe("getDayActivityExtendedDeductionHours", () => {
  it("uses 20h for 2026 (업무 결정 2026-11-10)", () => {
    expect(DAY_ACTIVITY_EXTENDED_DEDUCTION_HOURS_BY_YEAR[2026]).toBe(20);
    expect(getDayActivityExtendedDeductionHours(2026)).toBe(20);
  });

  it("keeps the latest known year's value for a year not yet added (새 해 값을 넣기 전 1월)", () => {
    expect(getDayActivityExtendedDeductionHours(2027)).toBe(20);
  });

  it("picks the most recent year not after the target, and the earliest year before the table", () => {
    const table = { 2026: 20, 2028: 25 };
    expect(getDayActivityExtendedDeductionHours(2025, table)).toBe(20); // 표보다 이른 해 — 첫 해 값
    expect(getDayActivityExtendedDeductionHours(2026, table)).toBe(20);
    expect(getDayActivityExtendedDeductionHours(2027, table)).toBe(20); // 2028 값을 앞당기지 않는다
    expect(getDayActivityExtendedDeductionHours(2028, table)).toBe(25);
    expect(getDayActivityExtendedDeductionHours(2031, table)).toBe(25);
  });

  it("returns 0 for an empty table", () => {
    expect(getDayActivityExtendedDeductionHours(2026, {})).toBe(0);
  });
});
