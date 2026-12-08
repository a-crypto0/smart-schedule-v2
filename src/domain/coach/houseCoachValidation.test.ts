// src/domain/coach/houseCoachValidation.test.ts
import { describe, expect, it } from "vitest";
import { validateShiftInput, dayTypeOf, shiftFieldsFromPreset } from "./houseCoachValidation";

const work = {
  coachId: "coach1",
  date: "2026-07-11",
  note: "",
  startTime: "20:00",
  endTime: "09:00",
  isOvernightEnd: true,
};

describe("dayTypeOf", () => {
  it("defaults to work when dayType is absent", () => {
    expect(dayTypeOf({})).toBe("work");
    expect(dayTypeOf({ dayType: "annualLeave" })).toBe("annualLeave");
  });
});

describe("validateShiftInput", () => {
  it("accepts a valid overnight work shift", () => {
    expect(validateShiftInput(work)).toEqual(work);
  });

  it("keeps optional shiftCode / break fields when present", () => {
    const out = validateShiftInput({ ...work, shiftCode: "N10", breakMinutes: 180, nightBreakMinutes: 180 });
    expect(out).toMatchObject({ shiftCode: "N10", breakMinutes: 180, nightBreakMinutes: 180 });
  });

  // 휴게 0분은 "키 없음"(급여 기본값 60분)과 다르다 — 0이 그대로 남아야 한다(A6-001).
  it("keeps breakMinutes 0 instead of dropping it", () => {
    const out = validateShiftInput({ ...work, breakMinutes: 0, nightBreakMinutes: 0 });
    expect(out).toMatchObject({ breakMinutes: 0, nightBreakMinutes: 0 });
    expect(out).toHaveProperty("breakMinutes", 0);
  });

  it("rejects nightBreakMinutes greater than breakMinutes", () => {
    expect(() => validateShiftInput({ ...work, breakMinutes: 60, nightBreakMinutes: 120 }))
      .toThrow("invalid-house-coach-shift-input");
  });

  it("forces marker days to 00:00 with no time", () => {
    const rest = validateShiftInput({ coachId: "coach1", date: "2026-07-11", note: "", dayType: "weeklyRest" });
    expect(rest).toEqual({
      coachId: "coach1", date: "2026-07-11", note: "",
      dayType: "weeklyRest", startTime: "00:00", endTime: "00:00", isOvernightEnd: false,
    });
  });

  it("requires positive educationMinutes for education days and rounds it", () => {
    expect(validateShiftInput({ coachId: "coach1", date: "2026-07-11", note: "", dayType: "education", educationMinutes: 90.4 }))
      .toMatchObject({ dayType: "education", educationMinutes: 90 });
    expect(() => validateShiftInput({ coachId: "coach1", date: "2026-07-11", note: "", dayType: "education", educationMinutes: 0 }))
      .toThrow("invalid-house-coach-shift-input");
  });

  it("rejects educationMinutes on non-education marker days", () => {
    expect(() => validateShiftInput({ coachId: "coach1", date: "2026-07-11", note: "", dayType: "weeklyRest", educationMinutes: 60 }))
      .toThrow("invalid-house-coach-shift-input");
  });

  it("rejects a same-day work shift with start >= end", () => {
    expect(() => validateShiftInput({ ...work, startTime: "12:00", endTime: "09:00", isOvernightEnd: false }))
      .toThrow("invalid-time-range");
  });

  it("rejects overnight work when the end is not earlier than the start", () => {
    expect(() => validateShiftInput({ ...work, startTime: "08:00", endTime: "17:00", isOvernightEnd: true }))
      .toThrow("invalid-time-range");
    expect(() => validateShiftInput({ ...work, startTime: "00:00", endTime: "00:00", isOvernightEnd: true }))
      .toThrow("invalid-time-range");
  });

  it("rejects bad coachId / date", () => {
    expect(() => validateShiftInput({ ...work, coachId: "a/b" })).toThrow("invalid-house-coach-shift-input");
    expect(() => validateShiftInput({ ...work, date: "2026-02-30" })).toThrow("invalid-house-coach-shift-input");
  });
});

describe("shiftFieldsFromPreset", () => {
  it("copies the preset's time and break fields, keeping 0-minute breaks", () => {
    expect(shiftFieldsFromPreset({
      code: "D0", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0,
    })).toEqual({
      shiftCode: "D0", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0,
    });
  });

  it("passes the server validation with the same values", () => {
    const fields = shiftFieldsFromPreset({
      code: "N10", startTime: "20:00", endTime: "09:00", isOvernightEnd: true, breakMinutes: 180, nightBreakMinutes: 180,
    });
    expect(validateShiftInput({ coachId: "coach1", date: "2026-07-11", note: "", ...fields }))
      .toMatchObject({ shiftCode: "N10", breakMinutes: 180, nightBreakMinutes: 180 });
  });
});
