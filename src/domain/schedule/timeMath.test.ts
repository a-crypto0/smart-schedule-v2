// src/domain/schedule/timeMath.test.ts
import { describe, expect, it } from "vitest";
import {
  minuteOverlap,
  nightMinutes,
  nightMinutesOnSpan,
  splitAtMidnight,
  toMinutes,
} from "@/domain/schedule/timeMath";

describe("toMinutes", () => {
  it("converts HH:MM to minutes from midnight", () => {
    expect(toMinutes("00:00")).toBe(0);
    expect(toMinutes("09:30")).toBe(570);
    expect(toMinutes("24:00")).toBe(1440);
  });
});

describe("minuteOverlap", () => {
  it("returns the intersection length, or 0 when disjoint", () => {
    expect(minuteOverlap(0, 100, 50, 200)).toBe(50);
    expect(minuteOverlap(0, 50, 50, 200)).toBe(0); // 맞닿기만 하면 겹침 아님
    expect(minuteOverlap(0, 50, 100, 200)).toBe(0);
  });
});

describe("nightMinutes", () => {
  it("counts 22:00-24:00 and 00:00-06:00 only", () => {
    expect(nightMinutes(toMinutes("09:00"), toMinutes("18:00"))).toBe(0);
    expect(nightMinutes(toMinutes("21:00"), toMinutes("24:00"))).toBe(120);
    expect(nightMinutes(0, toMinutes("08:00"))).toBe(360);
    // 하루를 통째로 근무하면 야간대는 2h + 6h = 8h
    expect(nightMinutes(0, 1440)).toBe(480);
  });
});

describe("nightMinutesOnSpan", () => {
  it("counts the night band on a continuous axis that runs past midnight", () => {
    // 20:00 ~ 익일 08:00 → 22~24시 2h + 0~6시 6h
    expect(nightMinutesOnSpan(toMinutes("20:00"), 1440 + toMinutes("08:00"))).toBe(480);
    // 같은 날 03:00 ~ 07:00 → 3h, 익일 06시 이후는 세지 않는다
    expect(nightMinutesOnSpan(toMinutes("03:00"), toMinutes("07:00"))).toBe(180);
    expect(nightMinutesOnSpan(toMinutes("23:30"), 1440 + toMinutes("23:00"))).toBe(30 + 360);
  });
});

describe("splitAtMidnight", () => {
  it("returns a single segment for a same-day shift", () => {
    expect(splitAtMidnight("2026-06-08", "09:00", "12:00", false)).toEqual([
      { date: "2026-06-08", startMin: 540, endMin: 720, rawMinutes: 180 },
    ]);
  });

  it("splits an overnight shift at the calendar boundary", () => {
    expect(splitAtMidnight("2026-06-08", "22:00", "06:00", true)).toEqual([
      { date: "2026-06-08", startMin: 1320, endMin: 1440, rawMinutes: 120 },
      { date: "2026-06-09", startMin: 0, endMin: 360, rawMinutes: 360 },
    ]);
  });

  it("crosses month and year boundaries", () => {
    expect(splitAtMidnight("2026-06-30", "23:00", "01:00", true)[1].date).toBe("2026-07-01");
    expect(splitAtMidnight("2026-12-31", "23:00", "01:00", true)[1].date).toBe("2027-01-01");
  });

  it("drops empty segments at the edges", () => {
    // 자정 정각에 시작하면 시작일 구간이 없다.
    expect(splitAtMidnight("2026-06-08", "00:00", "06:00", true)).toEqual([
      { date: "2026-06-08", startMin: 0, endMin: 1440, rawMinutes: 1440 },
      { date: "2026-06-09", startMin: 0, endMin: 360, rawMinutes: 360 },
    ]);
    // 자정 정각에 끝나면 익일 구간이 없다.
    expect(splitAtMidnight("2026-06-08", "22:00", "00:00", true)).toEqual([
      { date: "2026-06-08", startMin: 1320, endMin: 1440, rawMinutes: 120 },
    ]);
  });
});
