// src/features/calendar/components/helpers/dateSelection.test.ts
import { describe, expect, it } from "vitest";
import {
  mergeDateRange,
  resolveDateRange,
  toggleDateSelection,
} from "@/features/calendar/components/helpers/dateSelection";

// 2026년 6월 1~10일
const monthDates = Array.from({ length: 10 }, (_, i) => `2026-06-${String(i + 1).padStart(2, "0")}`);

describe("toggleDateSelection", () => {
  it("adds a date and keeps the list sorted", () => {
    expect(toggleDateSelection(["2026-06-05"], "2026-06-02")).toEqual(["2026-06-02", "2026-06-05"]);
  });

  it("removes a date that was already selected", () => {
    expect(toggleDateSelection(["2026-06-02", "2026-06-05"], "2026-06-02")).toEqual(["2026-06-05"]);
  });

  it("returns a new array rather than mutating the input", () => {
    const selected = ["2026-06-02"];
    expect(toggleDateSelection(selected, "2026-06-03")).not.toBe(selected);
    expect(selected).toEqual(["2026-06-02"]);
  });
});

describe("resolveDateRange", () => {
  it("includes both ends of the range", () => {
    expect(resolveDateRange("2026-06-03", "2026-06-06", monthDates)).toEqual([
      "2026-06-03", "2026-06-04", "2026-06-05", "2026-06-06",
    ]);
  });

  it("works the same when the anchor is after the target", () => {
    expect(resolveDateRange("2026-06-06", "2026-06-03", monthDates)).toEqual([
      "2026-06-03", "2026-06-04", "2026-06-05", "2026-06-06",
    ]);
  });

  it("returns a single date when anchor and target are the same", () => {
    expect(resolveDateRange("2026-06-03", "2026-06-03", monthDates)).toEqual(["2026-06-03"]);
  });

  it("spans weeks in date order, not as a grid rectangle", () => {
    // 달력 격자로 사각형을 잡으면 요일별로 끊기지만, 근무표는 연속 날짜를 원한다.
    expect(resolveDateRange("2026-06-01", "2026-06-09", monthDates)).toHaveLength(9);
  });

  it("falls back to the target alone when the anchor is outside this month", () => {
    // 지난달 셀이 anchor로 남아 있는 상황(달 이동 직후) 방어.
    expect(resolveDateRange("2026-05-31", "2026-06-04", monthDates)).toEqual(["2026-06-04"]);
  });

  it("returns nothing when the target is outside this month either", () => {
    expect(resolveDateRange("2026-05-31", "2026-07-01", monthDates)).toEqual([]);
  });
});

describe("mergeDateRange", () => {
  it("unions the range into the existing selection without duplicates", () => {
    expect(mergeDateRange(["2026-06-01", "2026-06-04"], ["2026-06-04", "2026-06-05"])).toEqual([
      "2026-06-01", "2026-06-04", "2026-06-05",
    ]);
  });

  it("keeps earlier selections so several ranges can be stitched together", () => {
    const first = mergeDateRange([], resolveDateRange("2026-06-01", "2026-06-02", monthDates));
    const second = mergeDateRange(first, resolveDateRange("2026-06-08", "2026-06-09", monthDates));
    expect(second).toEqual(["2026-06-01", "2026-06-02", "2026-06-08", "2026-06-09"]);
  });
});
