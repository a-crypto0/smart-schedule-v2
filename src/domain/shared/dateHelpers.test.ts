import { describe, expect, it } from "vitest";
import { getMonthRange, shiftDate, occupiedDates } from "./dateHelpers";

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
