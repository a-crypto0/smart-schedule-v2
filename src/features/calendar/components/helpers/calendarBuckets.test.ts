import { describe, expect, it } from "vitest";
import { bucketItemsByDate, getDateBucket } from "@/features/calendar/components/helpers/calendarBuckets";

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
});
