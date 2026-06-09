import { describe, expect, it } from "vitest";
import { calcWork } from "./workCalculation";

describe("calcWork", () => {
  it("does not add bonus hours for extended day activity", () => {
    const result = calcWork(
      {
        date: "2026-06-07",
        startTime: "22:00",
        endTime: "23:00",
        service: "주간활동(확장형)",
        isOvernightEnd: false,
      },
      new Set(["2026-06-07"]),
    );

    expect(result.effectiveHours).toBe(1);
    expect(result.bonusHours).toBe(0);
    expect(result.totalHours).toBe(1);
  });

  it("caps activity-support bonus once across both holiday overnight segments", () => {
    const result = calcWork(
      {
        date: "2026-06-01",
        startTime: "18:00",
        endTime: "06:00",
        service: "활동지원",
        isOvernightEnd: true,
      },
      new Set(["2026-06-01", "2026-06-02"]),
    );

    expect(result.bonusMinutes).toBe(240);
  });

  it("calculates 자부담 identically to 활동지원 (no break deduction, 4h bonus cap)", () => {
    const input = {
      date: "2026-06-01",
      startTime: "18:00",
      endTime: "06:00",
      isOvernightEnd: true,
    };
    const holidays = new Set(["2026-06-01", "2026-06-02"]);

    const selfPay = calcWork({ ...input, service: "자부담" }, holidays);
    const support = calcWork({ ...input, service: "활동지원" }, holidays);

    expect(selfPay).toEqual(support);
    expect(selfPay.bonusMinutes).toBe(240); // 가산 일 4h 캡 적용
  });

  it("does not deduct break time for 자부담 (matches voucher-style hours)", () => {
    const result = calcWork(
      {
        date: "2026-06-08", // 월요일, 공휴일 아님
        startTime: "09:00",
        endTime: "18:00",
        service: "자부담",
        isOvernightEnd: false,
      },
      new Set(),
    );

    // 9시간 근무 → 휴게 공제 없이 effectiveHours 9 (이전에는 8.5h로 공제됐음)
    expect(result.breakMinutes).toBe(0);
    expect(result.effectiveHours).toBe(9);
    expect(result.bonusHours).toBe(0);
  });
});
