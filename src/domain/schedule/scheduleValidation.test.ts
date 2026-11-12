import { describe, expect, it } from "vitest";
import { isScheduleLearningSource, validateScheduleInput } from "./scheduleValidation";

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

  it("keeps pairSupport only when set, and only for 허용 서비스", () => {
    expect(validateScheduleInput({ ...valid, pairSupport: true })).toEqual({ ...valid, pairSupport: true });
    expect(validateScheduleInput({ ...valid, pairSupport: false })).toEqual(valid);
    for (const service of ["자부담", "돌봄코치", "일용근로"]) {
      expect(validateScheduleInput({ ...valid, service, pairSupport: true })).toEqual({ ...valid, service, pairSupport: true });
    }
    for (const service of ["방문요양", "방문목욕", "데이케어", "주간활동", "시니어"]) {
      expect(() => validateScheduleInput({ ...valid, service, pairSupport: true })).toThrow("invalid-pair-support");
    }
    expect(() => validateScheduleInput({ ...valid, pairSupport: "yes" })).toThrow("invalid-schedule-input");
  });

  describe("휴게시간 추가", () => {
    const coach = { ...valid, service: "돌봄코치", startTime: "09:00", endTime: "18:00" };

    it("accepts a break inside a 돌봄코치·일용근로 shift, overnight too", () => {
      expect(validateScheduleInput({ ...coach, breakStart: "12:00", breakEnd: "13:30" }))
        .toEqual({ ...coach, breakStart: "12:00", breakEnd: "13:30" });
      const overnight = { ...coach, startTime: "21:00", endTime: "06:00", isOvernightEnd: true };
      expect(validateScheduleInput({ ...overnight, breakStart: "01:00", breakEnd: "03:00" }))
        .toEqual({ ...overnight, breakStart: "01:00", breakEnd: "03:00" });
      // 휴게 자체가 자정을 넘어도 근무 안이면 받는다
      expect(validateScheduleInput({ ...overnight, breakStart: "23:30", breakEnd: "00:30" }))
        .toEqual({ ...overnight, breakStart: "23:30", breakEnd: "00:30" });
      expect(validateScheduleInput({ ...coach, service: "일용근로", breakStart: "12:00", breakEnd: "13:00" }))
        .toEqual({ ...coach, service: "일용근로", breakStart: "12:00", breakEnd: "13:00" });
    });

    it("leaves the fields out when no break is sent", () => {
      expect(validateScheduleInput(coach)).toEqual(coach);
      expect(validateScheduleInput(coach)).not.toHaveProperty("breakStart");
    });

    it("rejects only one of the two times", () => {
      expect(() => validateScheduleInput({ ...coach, breakStart: "12:00" })).toThrow("invalid-break-time");
      expect(() => validateScheduleInput({ ...coach, breakEnd: "13:00" })).toThrow("invalid-break-time");
    });

    it("rejects a break outside the shift or reversed", () => {
      expect(() => validateScheduleInput({ ...coach, breakStart: "08:00", breakEnd: "10:00" })).toThrow("invalid-break-time");
      expect(() => validateScheduleInput({ ...coach, breakStart: "17:00", breakEnd: "19:00" })).toThrow("invalid-break-time");
      expect(() => validateScheduleInput({ ...coach, breakStart: "13:00", breakEnd: "12:00" })).toThrow("invalid-break-time");
      expect(() => validateScheduleInput({
        ...coach, startTime: "21:00", endTime: "06:00", isOvernightEnd: true, breakStart: "05:00", breakEnd: "07:00",
      })).toThrow("invalid-break-time");
    });

    it("rejects a break on a service without 휴게 공제 (활동지원 등)", () => {
      expect(() => validateScheduleInput({ ...valid, breakStart: "10:00", breakEnd: "11:00" })).toThrow("invalid-break-time");
      expect(() => validateScheduleInput({ ...valid, service: "자부담", breakStart: "10:00", breakEnd: "11:00" }))
        .toThrow("invalid-break-time");
    });

    it("rejects a malformed time as a bad input", () => {
      expect(() => validateScheduleInput({ ...coach, breakStart: "25:00", breakEnd: "13:00" })).toThrow("invalid-schedule-input");
    });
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

describe("isScheduleLearningSource", () => {
  const learned = {
    id: "s1", ...valid, clientName: "대상자", workerName: "인력", hours: 3,
    createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  };

  it("learns an ordinary shift but not a one-off 2인 동시 지원", () => {
    expect(isScheduleLearningSource(learned)).toBe(true);
    // 그때그때 사람이 정한 예외라 평소 근무 모양(세션 길이·패턴 편차)으로 배우지 않는다
    expect(isScheduleLearningSource({ ...learned, pairSupport: true })).toBe(false);
  });
});
