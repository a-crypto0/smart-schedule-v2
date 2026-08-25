// src/domain/shared/holidayIndex.test.ts
import { describe, expect, it } from "vitest";
import {
  buildHolidayIndexDates,
  holidayIndexToHolidays,
  holidayIndexYearId,
  holidayIndexYearIdOfDate,
} from "@/domain/shared/holidayIndex";

describe("holidayIndex", () => {
  it("maps a year and a date to the same document id", () => {
    expect(holidayIndexYearId(2026)).toBe("2026");
    expect(holidayIndexYearIdOfDate("2026-01-01")).toBe("2026");
    // 연말 자정 넘김 근무의 가산 귀속 때문에 전년도 색인도 함께 읽는다.
    expect(holidayIndexYearIdOfDate("2025-12-31")).toBe("2025");
  });

  it("round-trips the source list through the index shape", () => {
    const source = [
      { date: "2026-01-01", name: "신정" },
      { date: "2026-05-01", name: "근로자의날" },
    ];
    const restored = holidayIndexToHolidays({ dates: buildHolidayIndexDates(source) });
    expect(restored.sort((a, b) => a.date.localeCompare(b.date))).toEqual(source);
  });

  it("treats a missing or malformed document as no holidays", () => {
    // ⚠️ 여기서 던지면 달력 전체가 죽는다 — 색인이 없으면 서비스가 원본으로 폴백한다.
    expect(holidayIndexToHolidays(undefined)).toEqual([]);
    expect(holidayIndexToHolidays({})).toEqual([]);
    expect(holidayIndexToHolidays({ dates: "손상됨" })).toEqual([]);
    // 값이 문자열이 아닌 항목은 버린다(이름 없는 공휴일은 표시할 것이 없다).
    expect(holidayIndexToHolidays({ dates: { "2026-01-01": 1 } })).toEqual([]);
  });
});
