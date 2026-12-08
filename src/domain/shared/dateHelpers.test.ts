// src/domain/shared/dateHelpers.test.ts
import { describe, expect, it } from "vitest";
import { daysInMonth, getMonthRange, isSundayDate, shiftDate, occupiedDates, weekKey } from "./dateHelpers";

describe("isSundayDate", () => {
  it("detects Sunday", () => {
    expect(isSundayDate("2026-06-07")).toBe(true);  // 일
    expect(isSundayDate("2026-06-08")).toBe(false); // 월
  });
});

describe("getMonthRange", () => {
  it("returns first and last day of the month", () => {
    expect(getMonthRange(2026, 2)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(getMonthRange(2024, 2)).toEqual({ from: "2024-02-01", to: "2024-02-29" }); // 윤년
    expect(getMonthRange(2026, 12)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
});

describe("shiftDate", () => {
  it("shifts by day count", () => {
    expect(shiftDate("2026-07-11", 1)).toBe("2026-07-12");
    expect(shiftDate("2026-07-11", -1)).toBe("2026-07-10");
  });

  it("crosses month and year boundaries", () => {
    expect(shiftDate("2026-07-31", 1)).toBe("2026-08-01");
    expect(shiftDate("2026-01-01", -1)).toBe("2025-12-31");
    expect(shiftDate("2024-02-28", 1)).toBe("2024-02-29"); // 윤년
  });
});

describe("occupiedDates", () => {
  it("returns just the date when not overnight", () => {
    expect(occupiedDates({ date: "2026-07-11" })).toEqual(["2026-07-11"]);
    expect(occupiedDates({ date: "2026-07-11", isOvernightEnd: false })).toEqual(["2026-07-11"]);
  });

  it("returns start day + next day when overnight", () => {
    expect(occupiedDates({ date: "2026-07-11", isOvernightEnd: true })).toEqual(["2026-07-11", "2026-07-12"]);
    expect(occupiedDates({ date: "2026-07-31", isOvernightEnd: true })).toEqual(["2026-07-31", "2026-08-01"]);
  });
});

describe("daysInMonth", () => {
  it("그 달의 날 수를 준다(윤년 포함)", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 9)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});

describe("weekKey", () => {
  it("월~일 주 기준으로 같은 주는 같은 월요일 키를 반환한다", () => {
    // 2026-06-01(월) ~ 06-07(일) 은 모두 06-01
    expect(weekKey("2026-06-01")).toBe("2026-06-01");
    expect(weekKey("2026-06-07")).toBe("2026-06-01");
    expect(weekKey("2026-06-08")).toBe("2026-06-08");
  });
});
