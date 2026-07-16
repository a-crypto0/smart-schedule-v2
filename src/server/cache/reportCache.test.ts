import { describe, expect, it } from "vitest";
import {
  monthKeysFromCurrentAndPrevious,
  monthKeysFromDates,
  yearKeysFromDates,
} from "@/server/cache/reportCache";

describe("report cache source keys", () => {
  it("deduplicates month and year keys", () => {
    expect(monthKeysFromDates(["2026-06-01", "2026-06-30", "2026-07-01"]))
      .toEqual(["2026-06", "2026-07"]);
    expect(yearKeysFromDates(["2026-12-31", "2027-01-01"]))
      .toEqual(["2026", "2027"]);
  });

  it("invalidates both previous and current months when a shift moves", () => {
    expect(monthKeysFromCurrentAndPrevious(["2026-07-01"], ["2026-06-30"]))
      .toEqual(["2026-07", "2026-06"]);
  });
});
