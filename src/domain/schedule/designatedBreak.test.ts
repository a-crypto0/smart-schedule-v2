// src/domain/schedule/designatedBreak.test.ts
// "휴게시간 추가"(지정 휴게) — 적은 시각대로 실근무·야간·휴일에서 뺀다.
import { describe, expect, it } from "vitest";
import { resolveBreakWindow } from "@/domain/schedule/timeMath";
import { calcShiftBreakMinutes, calcWork, splitShiftWork } from "@/domain/schedule/workCalculation";
import { calcPayrollEntryFromSchedule } from "@/domain/payroll/payroll";
import type { Schedule } from "@/types";

const NO_HOLIDAYS = new Set<string>();

function schedule(partial: Partial<Schedule>): Schedule {
  return {
    id: "s1", date: "2026-01-08", clientId: "c1", clientName: "대상자", service: "돌봄코치",
    workerId: "w1", workerName: "N", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
    hours: 0, note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...partial,
  };
}

describe("resolveBreakWindow", () => {
  it("places early-morning break times on the next day of an overnight shift", () => {
    expect(resolveBreakWindow("21:00", "06:00", true, "01:00", "03:00")).toEqual({ startMin: 1500, endMin: 1620 });
    expect(resolveBreakWindow("21:00", "06:00", true, "23:30", "00:30")).toEqual({ startMin: 1410, endMin: 1470 });
    expect(resolveBreakWindow("09:00", "18:00", false, "12:00", "13:00")).toEqual({ startMin: 720, endMin: 780 });
  });

  it("rejects a break outside the shift or with no length", () => {
    expect(resolveBreakWindow("09:00", "18:00", false, "08:00", "09:30")).toBeNull();
    expect(resolveBreakWindow("09:00", "18:00", false, "17:30", "18:30")).toBeNull();
    expect(resolveBreakWindow("09:00", "18:00", false, "12:00", "12:00")).toBeNull();
    expect(resolveBreakWindow("21:00", "06:00", true, "05:30", "06:30")).toBeNull();
  });
});

describe("designated break", () => {
  it("matches the spreadsheet's K7: 21:00~06:00 with 01:00~03:00 break → 7h work, 6h night", () => {
    const input = { date: "2026-01-08", startTime: "21:00", endTime: "06:00", service: "돌봄코치", isOvernightEnd: true, breakStart: "01:00", breakEnd: "03:00" };
    const work = calcWork(input, NO_HOLIDAYS);
    expect(work.breakMinutes).toBe(120);
    expect(work.effectiveHours).toBe(7);
    // 야간 6h × 0.5 = 3h 가산
    expect(work.bonusHours).toBe(3);
    const nights = splitShiftWork(input).reduce((s, seg) => s + seg.nightMinutes, 0);
    expect(nights).toBe(360);

    const entry = calcPayrollEntryFromSchedule(schedule({ hours: 7, breakStart: "01:00", breakEnd: "03:00" }), NO_HOLIDAYS);
    expect(entry?.breakHours).toBe(2);
    expect(entry?.nightBonusHours).toBe(3);
  });

  it("keeps the statutory break when the designated one is shorter", () => {
    // 9h 근무의 법정 휴게 60분 — 30분만 적어도 60분을 뺀다.
    const input = { date: "2026-01-08", startTime: "21:00", endTime: "06:00", service: "돌봄코치", isOvernightEnd: true, breakStart: "02:00", breakEnd: "02:30" };
    expect(calcShiftBreakMinutes(540, input)).toBe(60);
    expect(calcWork(input, NO_HOLIDAYS).effectiveHours).toBe(8);
    // 적은 30분만 야간에서 빠지고 모자란 30분은 시각이 없어 야간에서 빼지 않는다.
    expect(splitShiftWork(input).reduce((s, seg) => s + seg.nightMinutes, 0)).toBe(450);
  });

  it("is ignored for services without statutory break deduction", () => {
    const input = { date: "2026-01-08", startTime: "09:00", endTime: "18:00", service: "활동지원", isOvernightEnd: false, breakStart: "12:00", breakEnd: "13:00" };
    expect(calcWork(input, NO_HOLIDAYS).breakMinutes).toBe(0);
  });

  it("takes holiday premium off only the part of the break that falls on the holiday", () => {
    // 1/8 → 1/9가 공휴일. 01:00~03:00 휴게는 전부 공휴일 구간에 있다.
    const holidays = new Set(["2026-01-09"]);
    const input = { date: "2026-01-08", startTime: "21:00", endTime: "06:00", service: "돌봄코치", isOvernightEnd: true, breakStart: "01:00", breakEnd: "03:00" };
    const segs = splitShiftWork(input);
    expect(segs.map((s) => s.effectiveMinutes)).toEqual([180, 240]);
    // 야간 6h×0.5 + 공휴일 실근로 4h×0.5 = 5h
    expect(calcWork(input, holidays).bonusHours).toBe(5);
  });

  it("leaves shifts without a designated break unchanged", () => {
    const input = { date: "2026-01-08", startTime: "21:00", endTime: "06:00", service: "돌봄코치", isOvernightEnd: true };
    const work = calcWork(input, NO_HOLIDAYS);
    expect(work.effectiveHours).toBe(8);
    expect(work.bonusHours).toBe(4);
  });
});

describe("designated break across a month boundary", () => {
  it("attributes the break to the month it actually falls in", async () => {
    const { splitHoursByMonth } = await import("@/domain/schedule/monthlyAttribution");
    // 1/31 21:00 ~ 2/1 06:00, 휴게 01:00~03:00(2월) → 1월 3h · 2월 4h
    const parts = splitHoursByMonth({
      date: "2026-01-31", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
      service: "돌봄코치", hours: 7, breakStart: "01:00", breakEnd: "03:00",
    });
    expect(parts).toEqual([
      { monthPrefix: "2026-01-", hours: 3 },
      { monthPrefix: "2026-02-", hours: 4 },
    ]);
  });
});

describe("designated break — review fixes", () => {
  it("never charges the statutory shortfall to a segment that is already all break", () => {
    // 23:30~익08:00(법정 60분), 23:30~00:00만 적음 → 모자란 30분은 둘째 날에만. 1/9 공휴일.
    const input = { date: "2026-01-08", startTime: "23:30", endTime: "08:00", service: "돌봄코치", isOvernightEnd: true, breakStart: "23:30", breakEnd: "00:00" };
    const segs = splitShiftWork(input);
    expect(segs.map((s) => s.effectiveMinutes)).toEqual([0, 450]);
    // 야간 360×0.5 + 공휴일 450×0.5 = 405분
    expect(calcWork(input, new Set(["2026-01-09"])).bonusMinutes).toBe(405);
  });

  it("rejects a break that covers the whole shift (it would save a 0-hour shift)", () => {
    expect(resolveBreakWindow("09:00", "10:00", false, "09:00", "10:00")).toBeNull();
    expect(resolveBreakWindow("21:00", "06:00", true, "21:00", "06:00")).toBeNull();
    expect(resolveBreakWindow("09:00", "10:00", false, "09:00", "09:30")).not.toBeNull();
  });
});
