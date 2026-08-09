// src/domain/schedule/scheduleFormValidation.test.ts
import { describe, expect, it } from "vitest";
import {
  hasScheduleFieldErrors,
  validateScheduleForm,
  type ScheduleFormFields,
} from "@/domain/schedule/scheduleFormValidation";

const form = (over: Partial<ScheduleFormFields> = {}): ScheduleFormFields => ({
  date: "2026-08-10",
  clientId: "client-1",
  workerId: "worker-1",
  startTime: "09:00",
  endTime: "12:00",
  isOvernightEnd: false,
  ...over,
});

describe("validateScheduleForm", () => {
  it("passes a complete form", () => {
    expect(validateScheduleForm(form())).toEqual({});
    expect(hasScheduleFieldErrors({})).toBe(false);
  });

  it("reports every empty field at once (한 번에 모두 표시)", () => {
    // 하나씩 알려주면 고칠 때마다 새 오류가 나와 왕복이 늘어난다.
    const errors = validateScheduleForm(form({ date: "", clientId: "", workerId: "" }));
    expect(Object.keys(errors).sort()).toEqual(["client", "form", "worker"]);
    expect(hasScheduleFieldErrors(errors)).toBe(true);
  });

  it("rejects an end time at or before the start time", () => {
    expect(validateScheduleForm(form({ startTime: "12:00", endTime: "09:00" })).time).toBeDefined();
    expect(validateScheduleForm(form({ startTime: "09:00", endTime: "09:00" })).time).toBeDefined();
  });

  it("allows a reversed range when 익일 종료 is checked", () => {
    // 22:00~06:00은 자정을 넘기는 정상 근무다.
    expect(validateScheduleForm(form({
      startTime: "22:00", endTime: "06:00", isOvernightEnd: true,
    }))).toEqual({});
  });
});
