// src/domain/schedule/monthlyAttribution.test.ts
import { describe, expect, it } from "vitest";
import {
  buildMonthPrefix,
  crossesMonthBoundary,
  getBonusHoursForMonthPrefix,
  getHoursForMonthPrefix,
  getHoursForYearPrefix,
  monthPrefixOf,
  splitBonusHoursByMonth,
  splitHoursByMonth,
} from "@/domain/schedule/monthlyAttribution";

describe("monthPrefixOf / buildMonthPrefix", () => {
  it("extracts the yyyy-MM- prefix from a date string", () => {
    expect(monthPrefixOf("2026-07-31")).toBe("2026-07-");
  });

  it("builds a zero-padded month prefix", () => {
    expect(buildMonthPrefix(2026, 7)).toBe("2026-07-");
    expect(buildMonthPrefix(2026, 11)).toBe("2026-11-");
  });
});

describe("crossesMonthBoundary", () => {
  it("is false for same-day work", () => {
    expect(crossesMonthBoundary({ date: "2026-07-31", startTime: "09:00", endTime: "17:00" })).toBe(false);
  });

  it("is false for overnight work inside the same month", () => {
    expect(crossesMonthBoundary({
      date: "2026-07-30", startTime: "22:00", endTime: "08:00", isOvernightEnd: true,
    })).toBe(false);
  });

  it("is true for overnight work on the last day of the month", () => {
    expect(crossesMonthBoundary({
      date: "2026-07-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true,
    })).toBe(true);
  });

  it("is true across the year boundary", () => {
    expect(crossesMonthBoundary({
      date: "2026-12-31", startTime: "23:00", endTime: "01:00", isOvernightEnd: true,
    })).toBe(true);
  });
});

describe("splitHoursByMonth", () => {
  it("keeps all hours in the start month when no boundary is crossed", () => {
    expect(splitHoursByMonth({
      date: "2026-07-15", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10,
    })).toEqual([{ monthPrefix: "2026-07-", hours: 10 }]);
  });

  it("splits month-end overnight hours at midnight", () => {
    // 7/31 22:00 ~ 8/1 08:00 (10h) → 7월 2h + 8월 8h
    expect(splitHoursByMonth({
      date: "2026-07-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10,
    })).toEqual([
      { monthPrefix: "2026-07-", hours: 2 },
      { monthPrefix: "2026-08-", hours: 8 },
    ]);
  });

  it("splits half-hour boundaries exactly", () => {
    // 6/30 22:30 ~ 7/1 08:00 (9.5h) → 6월 1.5h + 7월 8h
    expect(splitHoursByMonth({
      date: "2026-06-30", startTime: "22:30", endTime: "08:00", isOvernightEnd: true, hours: 9.5,
    })).toEqual([
      { monthPrefix: "2026-06-", hours: 1.5 },
      { monthPrefix: "2026-07-", hours: 8 },
    ]);
  });

  it("prorates deducted hours so the two parts always sum to the stored hours", () => {
    // 휴게 공제가 있는 서비스: raw 10h, 저장 hours 9h → 비율 안분(1.8h + 7.2h)
    const parts = splitHoursByMonth({
      date: "2026-07-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 9,
    });
    expect(parts[0].hours + parts[1].hours).toBe(9);
    expect(parts[0]).toEqual({ monthPrefix: "2026-07-", hours: 1.8 });
    expect(parts[1]).toEqual({ monthPrefix: "2026-08-", hours: 7.2 });
  });

  it("attributes zero hours to the next month when work ends exactly at midnight", () => {
    expect(splitHoursByMonth({
      date: "2026-07-31", startTime: "20:00", endTime: "00:00", isOvernightEnd: true, hours: 4,
    })).toEqual([
      { monthPrefix: "2026-07-", hours: 4 },
      { monthPrefix: "2026-08-", hours: 0 },
    ]);
  });
});

describe("getHoursForMonthPrefix", () => {
  const monthEndShift = {
    date: "2026-07-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10,
  };

  it("returns the start-month portion for the start month", () => {
    expect(getHoursForMonthPrefix(monthEndShift, "2026-07-")).toBe(2);
  });

  it("returns the spill-over portion for the next month", () => {
    expect(getHoursForMonthPrefix(monthEndShift, "2026-08-")).toBe(8);
  });

  it("returns zero for unrelated months", () => {
    expect(getHoursForMonthPrefix(monthEndShift, "2026-09-")).toBe(0);
  });

  it("returns full hours for a normal shift in its own month", () => {
    expect(getHoursForMonthPrefix(
      { date: "2026-07-10", startTime: "09:00", endTime: "17:00", hours: 8 },
      "2026-07-",
    )).toBe(8);
  });
});

describe("splitBonusHoursByMonth / getBonusHoursForMonthPrefix", () => {
  const shift = {
    date: "2026-07-31",
    startTime: "22:00",
    endTime: "08:00",
    isOvernightEnd: true,
    service: "활동지원",
    hours: 10,
    bonusHours: 4,
  };

  it("splits stored bonus by the actual bonus generated before and after midnight", () => {
    // 평일 야간: 22~24 가산 1h, 00~06 가산 3h.
    expect(splitBonusHoursByMonth(shift, new Set())).toEqual([
      { monthPrefix: "2026-07-", hours: 1 },
      { monthPrefix: "2026-08-", hours: 3 },
    ]);
  });

  it("preserves a capped stored total while using holiday-aware segment weights", () => {
    // 8/1이 공휴일이면 발생 비중은 1:4지만 저장된 일 캡 총합 4h는 그대로 유지한다.
    const parts = splitBonusHoursByMonth(shift, new Set(["2026-08-01"]));
    expect(parts).toEqual([
      { monthPrefix: "2026-07-", hours: 0.8 },
      { monthPrefix: "2026-08-", hours: 3.2 },
    ]);
    expect(parts.reduce((sum, part) => sum + part.hours, 0)).toBe(4);
  });

  it("returns each month portion and zero for unrelated months", () => {
    expect(getBonusHoursForMonthPrefix(shift, "2026-07-", new Set())).toBe(1);
    expect(getBonusHoursForMonthPrefix(shift, "2026-08-", new Set())).toBe(3);
    expect(getBonusHoursForMonthPrefix(shift, "2026-09-", new Set())).toBe(0);
  });
});

describe("getHoursForYearPrefix", () => {
  it("splits year-end overnight work between the two years", () => {
    const shift = {
      date: "2026-12-31", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 8,
    };
    expect(getHoursForYearPrefix(shift, "2026-")).toBe(2);
    expect(getHoursForYearPrefix(shift, "2027-")).toBe(6);
  });
});
