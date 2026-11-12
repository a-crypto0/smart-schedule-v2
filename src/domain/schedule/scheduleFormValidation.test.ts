// src/domain/schedule/scheduleFormValidation.test.ts
import { describe, expect, it } from "vitest";
import {
  activeBreakFields,
  BREAK_TIME_MISSING_MESSAGE,
  BREAK_TIME_OUTSIDE_MESSAGE,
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

describe("validateScheduleForm — 휴게시간 추가", () => {
  const night = (over: Partial<ScheduleFormFields> = {}) => form({
    service: "돌봄코치", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
    extraBreak: true, breakStart: "01:00", breakEnd: "03:00", ...over,
  });

  it("근무 안의 휴게 구간이면 통과한다(자정 넘김 근무의 다음 날 시각)", () => {
    expect(validateScheduleForm(night())).toEqual({});
  });

  it("체크했는데 시각이 비면 break 오류", () => {
    expect(validateScheduleForm(night({ breakEnd: "" })).break).toBe(BREAK_TIME_MISSING_MESSAGE);
    expect(validateScheduleForm(night({ breakStart: "" })).break).toBe(BREAK_TIME_MISSING_MESSAGE);
  });

  it("근무 밖이거나 익일 종료가 빠지면 break 오류", () => {
    expect(validateScheduleForm(night({ breakStart: "07:00", breakEnd: "08:00" })).break).toBe(BREAK_TIME_OUTSIDE_MESSAGE);
    expect(validateScheduleForm(form({
      service: "일용근로", startTime: "09:00", endTime: "18:00",
      extraBreak: true, breakStart: "13:00", breakEnd: "12:00",
    })).break).toBe(BREAK_TIME_OUTSIDE_MESSAGE);
  });

  it("휴게 공제가 없는 서비스나 체크를 풀었으면 휴게 입력을 무시한다", () => {
    expect(validateScheduleForm(night({ service: "활동지원", breakEnd: "" }))).toEqual({});
    expect(validateScheduleForm(night({ extraBreak: false, breakEnd: "" }))).toEqual({});
  });
});

describe("activeBreakFields", () => {
  const base = { service: "돌봄코치", startTime: "21:00", endTime: "06:00", isOvernightEnd: true };

  it("체크·휴게 공제 서비스·두 시각이 모두 있을 때만 싣는다", () => {
    expect(activeBreakFields({ ...base, extraBreak: true, breakStart: "01:00", breakEnd: "03:00" }))
      .toEqual({ breakStart: "01:00", breakEnd: "03:00" });
    expect(activeBreakFields({ ...base, extraBreak: false, breakStart: "01:00", breakEnd: "03:00" })).toEqual({});
    expect(activeBreakFields({ ...base, service: "활동지원", extraBreak: true, breakStart: "01:00", breakEnd: "03:00" })).toEqual({});
    expect(activeBreakFields({ ...base, extraBreak: true, breakStart: "01:00", breakEnd: "" })).toEqual({});
  });
});
