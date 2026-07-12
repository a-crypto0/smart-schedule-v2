import { describe, expect, it } from "vitest";
import { getCalendarPdfFileName } from "@/components/calendar/helpers/calendar-print";

describe("calendar print helpers", () => {
  it("builds a zero-padded monthly PDF filename", () => {
    expect(getCalendarPdfFileName(2026, 6)).toBe("schedule_2026-06.pdf");
    expect(getCalendarPdfFileName(2026, 12)).toBe("schedule_2026-12.pdf");
  });
});
