// src/domain/shared/holidayIndex.test.ts
import { describe, expect, it } from "vitest";
import {
  buildHolidayIndexDates,
  isCompleteHolidayIndex,
  holidayIndexToHolidays,
  holidayIndexYearId,
  holidayIndexYearIdOfDate,
  parseRebuildHolidayYears,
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

describe("isCompleteHolidayIndex — 조각 문서 방어", () => {
  it("증분 갱신이 만든 조각(표시 없음)은 채택하지 않는다", () => {
    // /api/holidays가 merge로 쓰면 문서가 없어도 만들어진다 — 공휴일 1건만 담긴 조각이다.
    // 이걸 전체로 믿으면 나머지 공휴일이 조용히 사라지고 패턴 적용 날짜가 틀어진다.
    expect(isCompleteHolidayIndex({ dates: { "2026-01-01": "신정" } })).toBe(false);
    expect(isCompleteHolidayIndex(undefined)).toBe(false);
    expect(isCompleteHolidayIndex({})).toBe(false);
    expect(isCompleteHolidayIndex({ complete: "true" })).toBe(false);
  });

  it("원본 전체에서 만든 문서만 채택한다", () => {
    expect(isCompleteHolidayIndex({ dates: {}, complete: true })).toBe(true);
    // 공휴일이 하나도 없는 해도 완전할 수 있다 — 그래야 "미생성"과 구분된다.
    expect(holidayIndexToHolidays({ dates: {} })).toEqual([]);
  });
});

describe("parseRebuildHolidayYears — 재생성이 완전성을 볼 해(설계 D2-03)", () => {
  it("비었으면 빈 목록, 중복은 지우고 정렬한다", () => {
    expect(parseRebuildHolidayYears(null, 2026)).toEqual([]);
    expect(parseRebuildHolidayYears("", 2026)).toEqual([]);
    expect(parseRebuildHolidayYears("2026,2025,2026", 2026)).toEqual([2025, 2026]);
  });

  it("형식·개수·범위가 틀리면 null — 누구나 부르는 경로라 색인 문서를 마구 만들지 못하게", () => {
    expect(parseRebuildHolidayYears("26", 2026)).toBeNull();
    expect(parseRebuildHolidayYears("2025,", 2026)).toBeNull();
    expect(parseRebuildHolidayYears("2021,2022,2023,2024,2025", 2026)).toBeNull();
    expect(parseRebuildHolidayYears("2015", 2026)).toBeNull();
    expect(parseRebuildHolidayYears("2016,2036", 2026)).toEqual([2016, 2036]);
  });
});
