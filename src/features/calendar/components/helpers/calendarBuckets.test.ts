// src/features/calendar/components/helpers/calendarBuckets.test.ts
import { describe, expect, it } from "vitest";
import { bucketItemsByDate, bucketSchedulesByCalendarDate, getDateBucket } from "@/features/calendar/components/helpers/calendarBuckets";

interface DatedItem {
  id: string;
  date: string;
  startTime: string;
}

describe("calendar date buckets", () => {
  it("groups items by date and sorts each date without mutating the source array", () => {
    const items: DatedItem[] = [
      { id: "late", date: "2026-06-05", startTime: "14:00" },
      { id: "tomorrow", date: "2026-06-06", startTime: "09:00" },
      { id: "early", date: "2026-06-05", startTime: "09:00" },
    ];

    const buckets = bucketItemsByDate(items, (a, b) => a.startTime.localeCompare(b.startTime));

    expect(getDateBucket(buckets, "2026-06-05").map((item) => item.id)).toEqual(["early", "late"]);
    expect(getDateBucket(buckets, "2026-06-06").map((item) => item.id)).toEqual(["tomorrow"]);
    expect(getDateBucket(buckets, "2026-06-07")).toEqual([]);
    expect(items.map((item) => item.id)).toEqual(["late", "tomorrow", "early"]);
  });

  it("shows a month-end overnight shift on the next month's first day without cloning it", () => {
    const shift = {
      id: "month-end",
      date: "2026-07-31",
      startTime: "22:00",
      endTime: "08:00",
      isOvernightEnd: true,
    };
    const buckets = bucketSchedulesByCalendarDate([shift]);

    expect(getDateBucket(buckets, "2026-07-31")).toEqual([shift]);
    expect(getDateBucket(buckets, "2026-08-01")).toEqual([shift]);
    expect(getDateBucket(buckets, "2026-08-01")[0]).toBe(shift);
  });

  it("does not duplicate same-month overnight or midnight-ending shifts", () => {
    const buckets = bucketSchedulesByCalendarDate([
      { id: "same-month", date: "2026-07-30", startTime: "22:00", endTime: "08:00", isOvernightEnd: true },
      { id: "midnight", date: "2026-07-31", startTime: "20:00", endTime: "00:00", isOvernightEnd: true },
    ]);

    expect(getDateBucket(buckets, "2026-07-31").map((item) => item.id)).toEqual(["midnight"]);
    expect(getDateBucket(buckets, "2026-08-01")).toEqual([]);
  });
});
