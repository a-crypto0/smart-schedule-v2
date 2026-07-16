import { describe, expect, it } from "vitest";
import { validateScheduleInput } from "./scheduleValidation";

const valid = {
  date: "2026-07-11",
  clientId: "client1",
  service: "활동지원",
  workerId: "worker1",
  startTime: "09:00",
  endTime: "12:00",
  note: "",
};

describe("validateScheduleInput", () => {
  it("passes a valid input through, keeping only contract fields", () => {
    expect(validateScheduleInput({ ...valid, extra: "ignored" })).toEqual(valid);
  });

  it("keeps id and normalises isOvernightEnd to true only when set", () => {
    expect(validateScheduleInput({ ...valid, id: "s1", startTime: "22:00", endTime: "07:00", isOvernightEnd: true }))
      .toEqual({ ...valid, id: "s1", startTime: "22:00", endTime: "07:00", isOvernightEnd: true });
    expect(validateScheduleInput({ ...valid, isOvernightEnd: false })).toEqual(valid);
  });

  it("rejects an unknown service", () => {
    expect(() => validateScheduleInput({ ...valid, service: "존재안함" })).toThrow("invalid-schedule-input");
  });

  it.each(["date", "clientId", "workerId", "startTime", "endTime", "note"])(
    "rejects a missing %s",
    (field) => {
      const bad = { ...valid } as Record<string, unknown>;
      delete bad[field];
      expect(() => validateScheduleInput(bad)).toThrow("invalid-schedule-input");
    },
  );

  it("rejects a bad date / time / doc id", () => {
    expect(() => validateScheduleInput({ ...valid, date: "2026-13-01" })).toThrow("invalid-schedule-input");
    expect(() => validateScheduleInput({ ...valid, startTime: "25:00" })).toThrow("invalid-schedule-input");
    expect(() => validateScheduleInput({ ...valid, clientId: "a/b" })).toThrow("invalid-schedule-input");
  });

  it("rejects start >= end for a same-day shift but allows it when overnight", () => {
    expect(() => validateScheduleInput({ ...valid, startTime: "12:00", endTime: "09:00" }))
      .toThrow("invalid-time-range");
    expect(validateScheduleInput({ ...valid, startTime: "22:00", endTime: "07:00", isOvernightEnd: true }))
      .toEqual({ ...valid, startTime: "22:00", endTime: "07:00", isOvernightEnd: true });
  });

  it("rejects overnight when the end is not earlier than the start", () => {
    expect(() => validateScheduleInput({ ...valid, startTime: "08:00", endTime: "17:00", isOvernightEnd: true }))
      .toThrow("invalid-time-range");
    expect(() => validateScheduleInput({ ...valid, startTime: "00:00", endTime: "00:00", isOvernightEnd: true }))
      .toThrow("invalid-time-range");
  });
});
