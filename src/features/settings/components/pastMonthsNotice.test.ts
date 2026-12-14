// src/features/settings/components/pastMonthsNotice.test.ts
// 지난 달 알림 문구(설계 D6-02) — 지난 달이 있을 때만 묻는다.
import { describe, expect, it } from "vitest";
import { pastMonthsOf, unitPriceChangeNotice } from "./pastMonthsNotice";

const DEC_9 = new Date(2026, 11, 9);

describe("pastMonthsOf", () => {
  it.each([
    [2025, DEC_9, "2025년 모든 달"],
    [2026, DEC_9, "2026년 1~11월"],
    [2026, new Date(2026, 1, 3), "2026년 1월"],
    [2026, new Date(2026, 0, 20), null],
    [2027, DEC_9, null],
  ])("%i년을 %s에 바꾸면 → %s", (year, today, expected) => {
    expect(pastMonthsOf(year, today)).toBe(expected);
  });
});

describe("unitPriceChangeNotice", () => {
  it("지난 달이 있으면 그 달 금액도 바뀐다고 알린다", () => {
    expect(unitPriceChangeNotice(2026, DEC_9)).toContain("2026년 1~11월의 장기요양 금액도 바뀐 단가로 다시 계산됩니다");
  });

  it("지난 달이 없으면 묻지 않는다", () => {
    expect(unitPriceChangeNotice(2027, DEC_9)).toBeNull();
  });
});
