// src/domain/schedule/sessionLength.test.ts
import { describe, expect, it } from "vitest";
import { inferSessionMinutes, medianMinutes } from "@/domain/schedule/sessionLength";
import type { Pattern, Schedule } from "@/types";
import { monthlyUsageToSchedules } from "@/domain/schedule/monthlyUsage";

function pattern(over: Partial<Pattern>): Pattern {
  return {
    id: "p1", clientId: "c1", clientName: "가", dayOfWeek: [1], service: "활동지원",
    workerId: "w1", workerName: "나", startTime: "09:00", endTime: "12:00",
    skipHolidays: false, note: "", isActive: true, createdAt: "", updatedAt: "",
    ...over,
  };
}

function schedule(over: Partial<Schedule>): Schedule {
  return {
    id: "s1", date: "2026-08-03", clientId: "c1", clientName: "가", service: "활동지원",
    workerId: "w1", workerName: "나", startTime: "09:00", endTime: "13:00", hours: 4,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

describe("medianMinutes", () => {
  it("홀수 개는 가운데 값", () => {
    expect(medianMinutes([60, 480, 180])).toBe(180);
  });

  it("짝수 개는 가운데 둘의 평균", () => {
    expect(medianMinutes([120, 180])).toBe(150);
  });

  it("빈 배열은 undefined", () => {
    expect(medianMinutes([])).toBeUndefined();
  });

  it("이상치에 끌려가지 않는다 — 평균이었다면 174분이 됐을 표본", () => {
    expect(medianMinutes([120, 120, 120, 120, 480])).toBe(120);
  });
});

describe("inferSessionMinutes", () => {
  it("사용량 합계의 임의 1시간을 이용시간으로 오인하지 않는다", () => {
    const history = monthlyUsageToSchedules([{ clientId: "c1", service: "활동지원", month: "2026-08", hours: 100, bonusHours: 20 }]);
    expect(inferSessionMinutes("c1", [], history, { defaultSessionHours: 3 })).toBe(180);
    expect(inferSessionMinutes("c1", [], history, undefined)).toBeUndefined();
  });
  it("활성 패턴이 있으면 패턴의 중앙값을 쓴다", () => {
    const patterns = [
      pattern({ id: "p1", startTime: "09:00", endTime: "12:00" }), // 180
      pattern({ id: "p2", startTime: "14:00", endTime: "18:00" }), // 240
    ];
    expect(inferSessionMinutes("c1", patterns, [], undefined)).toBe(210);
  });

  it("비활성 패턴은 무시한다", () => {
    const patterns = [pattern({ isActive: false, startTime: "09:00", endTime: "17:00" })];
    const history = [schedule({ startTime: "09:00", endTime: "11:00" })]; // 120
    expect(inferSessionMinutes("c1", patterns, history, undefined)).toBe(120);
  });

  it("다른 대상자의 패턴·이력은 세지 않는다", () => {
    const patterns = [pattern({ clientId: "c2", startTime: "09:00", endTime: "17:00" })];
    const history = [schedule({ clientId: "c2", startTime: "09:00", endTime: "17:00" })];
    expect(inferSessionMinutes("c1", patterns, history, { defaultSessionHours: 3 })).toBe(180);
  });

  it("패턴이 없으면 이력으로 넘어간다", () => {
    const history = [
      schedule({ id: "s1", startTime: "09:00", endTime: "12:00" }), // 180
      schedule({ id: "s2", startTime: "09:00", endTime: "15:00" }), // 360
      schedule({ id: "s3", startTime: "10:00", endTime: "14:00" }), // 240
    ];
    expect(inferSessionMinutes("c1", [], history, undefined)).toBe(240);
  });

  it("시니어 공휴일 자동 카운트는 근무가 아니라 제외한다", () => {
    const history = [
      schedule({ id: "s1", isPublicHolidaySession: true, startTime: "00:00", endTime: "00:00" }),
      schedule({ id: "s2", startTime: "09:00", endTime: "12:00" }),
    ];
    expect(inferSessionMinutes("c1", [], history, undefined)).toBe(180);
  });

  it("자정 넘김 근무의 길이는 두 조각의 합이다", () => {
    const history = [schedule({ startTime: "22:00", endTime: "06:00", isOvernightEnd: true })];
    expect(inferSessionMinutes("c1", [], history, undefined)).toBe(480);
  });

  it("패턴도 이력도 없으면 대상자 입력값을 쓴다 — 신규 대상자의 유일한 근거", () => {
    expect(inferSessionMinutes("c1", [], [], { defaultSessionHours: 2.5 })).toBe(150);
  });

  it("근거가 하나도 없으면 undefined — 조용히 기본값을 끼워 넣지 않는다", () => {
    expect(inferSessionMinutes("c1", [], [], undefined)).toBeUndefined();
    expect(inferSessionMinutes("c1", [], [], {})).toBeUndefined();
    expect(inferSessionMinutes("c1", [], [], { defaultSessionHours: 0 })).toBeUndefined();
  });
});
