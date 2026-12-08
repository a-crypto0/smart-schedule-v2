// src/domain/schedule/workCalculation.test.ts
import { describe, expect, it } from "vitest";
import { calcBreakMinutes, calcWork, FOUR_HOUR_BREAK_EXEMPT_FROM } from "@/domain/schedule/workCalculation";
import { getCalendarDisplayHours } from "@/domain/schedule/workHoursDisplay";

describe("calcWork", () => {
  it("does not add bonus hours for day activity", () => {
    const result = calcWork(
      {
        date: "2026-06-07",
        startTime: "22:00",
        endTime: "23:00",
        service: "주간활동",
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

  it("rounds activity support effective hours to the nearest 30 minutes", () => {
    const result = calcWork(
      {
        date: "2026-06-08",
        startTime: "09:15",
        endTime: "10:10",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.rawMinutes).toBe(55);
    expect(result.effectiveMinutes).toBe(60);
    expect(result.effectiveHours).toBe(1);
    expect(result.label).toBe("1h");
    expect(getCalendarDisplayHours("활동지원", 55 / 60)).toBe(1);
  });

  it("rounds activity support down when the remainder is under 15 minutes", () => {
    const result = calcWork(
      {
        date: "2026-06-08",
        startTime: "09:00",
        endTime: "09:44",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.rawMinutes).toBe(44);
    expect(result.effectiveMinutes).toBe(30);
    expect(result.effectiveHours).toBe(0.5);
  });

  it("rounds activity-support holiday surcharge to match the rounded 0.5h base (16:50~17:10 → 가산 0.25h)", () => {
    const result = calcWork(
      {
        date: "2026-08-17", // 공휴일로 지정
        startTime: "16:50",
        endTime: "17:10",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(["2026-08-17"]),
    );

    // raw 20분 → 반올림 30분(0.5h) 기준으로 공휴일 가산 계산: 30 * 0.5 = 15분 = 0.25h
    expect(result.rawMinutes).toBe(20);
    expect(result.effectiveHours).toBe(0.5);
    expect(result.bonusMinutes).toBe(15);
    expect(result.bonusHours).toBe(0.25);
  });

  it("rounds activity-support weekday night surcharge to the half-hour base (평일 야간도 반올림)", () => {
    // 2026-08-18(화, 평일·공휴일 아님) 20:00~22:20 → 야간 20분 → 반올림 30분 → 가산 0.25h
    const result = calcWork(
      {
        date: "2026-08-18",
        startTime: "20:00",
        endTime: "22:20",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.bonusMinutes).toBe(15);
    expect(result.bonusHours).toBe(0.25);
  });

  it("does not stack night + Sunday surcharge for 활동지원 (일요일 00:00~07:00 → 가산 3.5h)", () => {
    // 2026-06-07은 일요일, 공휴일 아님. 야간 6h와 일요일 7h를 합산하지 않고 일요일 0.5x만 인정.
    const result = calcWork(
      {
        date: "2026-06-07",
        startTime: "00:00",
        endTime: "07:00",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.bonusMinutes).toBe(210); // 7h * 0.5 = 3.5h (기존 합산 시 4h로 캡됐음)
    expect(result.bonusHours).toBe(3.5);
  });

  it("does not stack night + Sunday surcharge for 활동지원 (일요일 00:00~02:00 → 가산 1h)", () => {
    const result = calcWork(
      {
        date: "2026-06-07",
        startTime: "00:00",
        endTime: "02:00",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.bonusMinutes).toBe(60); // 2h * 0.5 = 1h (기존 야간 1h + 일요일 1h = 2h)
  });

  it("treats 자부담 the same as 활동지원 for Sunday (no night stacking)", () => {
    const result = calcWork(
      {
        date: "2026-06-07",
        startTime: "00:00",
        endTime: "07:00",
        service: "자부담",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.bonusMinutes).toBe(210);
  });

  it("keeps weekday night surcharge for 활동지원 (평일 야간은 유지)", () => {
    // 2026-06-09은 화요일, 휴일 아님 → 야간 2h * 0.5 = 1h 가산 그대로 인정
    const result = calcWork(
      {
        date: "2026-06-09",
        startTime: "22:00",
        endTime: "24:00",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.bonusMinutes).toBe(60);
  });

  it("does not stack night + holiday surcharge for 활동지원 (공휴일도 동일)", () => {
    // 공휴일 00:00~07:00 → 7h * 0.5 = 3.5h (야간 합산 없음)
    const result = calcWork(
      {
        date: "2026-06-08",
        startTime: "00:00",
        endTime: "07:00",
        service: "활동지원",
        isOvernightEnd: false,
      },
      new Set(["2026-06-08"]),
    );

    expect(result.bonusMinutes).toBe(210);
  });

  it("bases 돌봄코치 holiday surcharge on worked hours after break (공휴일 10:00~22:00 → 가산 5.5h)", () => {
    // raw 12h, 휴게 1h 공제 → 실근로 11h. 휴게는 무급이라 가산 대상 아님.
    const result = calcWork(
      {
        date: "2026-06-08",
        startTime: "10:00",
        endTime: "22:00",
        service: "돌봄코치",
        isOvernightEnd: false,
      },
      new Set(["2026-06-08"]),
    );

    expect(result.breakMinutes).toBe(60);
    expect(result.effectiveHours).toBe(11);
    expect(result.bonusMinutes).toBe(330); // 11h * 0.5 = 5.5h (기존엔 raw 12h 기준 6h)
    expect(result.bonusHours).toBe(5.5);
  });

  it("bases 일용근로 Sunday surcharge on worked hours after break", () => {
    // 일요일 raw 12h, 휴게 1h → 실근로 11h → 야간 0h + 일요일 11h*0.5 = 5.5h
    const result = calcWork(
      {
        date: "2026-06-07",
        startTime: "10:00",
        endTime: "22:00",
        service: "일용근로",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.effectiveHours).toBe(11);
    expect(result.bonusMinutes).toBe(330);
  });

  it("still stacks night + Sunday surcharge for non-voucher services (근로기준법 임금)", () => {
    // 일용근로 일요일 00:00~02:00 → 야간 1h + 일요일 1h = 2h (합산 유지)
    const result = calcWork(
      {
        date: "2026-06-07",
        startTime: "00:00",
        endTime: "02:00",
        service: "일용근로",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.bonusMinutes).toBe(120);
  });

  it("rounds daycare hours to one decimal for calendar display without changing calculated hours", () => {
    const result = calcWork(
      {
        date: "2026-06-08",
        startTime: "09:15",
        endTime: "10:10",
        service: "데이케어",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.effectiveMinutes).toBe(55);
    expect(result.effectiveHours).toBe(55 / 60);
    expect(getCalendarDisplayHours("데이케어", result.effectiveHours)).toBe(0.9);
  });

  it("rounds 자부담 stored time to the same 30-minute grid as 활동지원", () => {
    // 자부담은 활동지원과 계산식이 같으므로(휴게 공제 없음 + 가산 일 4h 캡 공유)
    // 청구 시간 격자도 같다. 예전에는 자부담만 55분처럼 격자를 벗어난 값이 저장됐다.
    const input = {
      date: "2026-06-08",
      startTime: "09:15",
      endTime: "10:10",
      isOvernightEnd: false,
    };
    const selfPay = calcWork({ ...input, service: "자부담" }, new Set());
    const activeSupport = calcWork({ ...input, service: "활동지원" }, new Set());

    expect(selfPay.effectiveMinutes).toBe(60);
    expect(selfPay.effectiveHours).toBe(1);
    expect(selfPay).toEqual(activeSupport); // 같은 근무면 두 서비스 계산이 완전히 일치한다
    expect(getCalendarDisplayHours("자부담", selfPay.effectiveHours)).toBe(1);
  });

  it("rounds the 자부담 holiday bonus base too, matching 활동지원", () => {
    // 공휴일 가산은 반올림된 실근로 기준이라, 기본시간과 가산이 같은 격자에서 나온다.
    // (16:50~17:10 = 20분 → 격자 30분 → 가산 30분 × 0.5 = 15분)
    const input = {
      date: "2026-06-08",
      startTime: "16:50",
      endTime: "17:10",
      isOvernightEnd: false,
    };
    const holidays = new Set(["2026-06-08"]);
    const selfPay = calcWork({ ...input, service: "자부담" }, holidays);

    expect(selfPay.effectiveMinutes).toBe(30);
    expect(selfPay.bonusMinutes).toBe(15);
    expect(selfPay).toEqual(calcWork({ ...input, service: "활동지원" }, holidays));
  });
});


describe("calcBreakMinutes (돌봄코치·일용근로 휴게 공제 비례 확장)", () => {
  const BEFORE = "2026-11-30";
  it("keeps the existing staircase up to 13h", () => {
    expect(calcBreakMinutes(3.9 * 60, "돌봄코치", BEFORE)).toBe(0); // < 4h
    expect(calcBreakMinutes(4 * 60, "돌봄코치", BEFORE)).toBe(30);
    expect(calcBreakMinutes(8 * 60, "돌봄코치", BEFORE)).toBe(30);
    expect(calcBreakMinutes(8.5 * 60, "돌봄코치", BEFORE)).toBe(60);
    expect(calcBreakMinutes(12 * 60, "돌봄코치", BEFORE)).toBe(60); // 기존 테스트와 동일
    expect(calcBreakMinutes(13 * 60, "돌봄코치", BEFORE)).toBe(90);
  });

  it("scales beyond 13h instead of capping at 90 minutes", () => {
    expect(calcBreakMinutes(17.5 * 60, "일용근로", BEFORE)).toBe(120);
    expect(calcBreakMinutes(22 * 60, "일용근로", BEFORE)).toBe(150);
    expect(calcBreakMinutes(24 * 60, "일용근로", BEFORE)).toBe(150); // 24h → 2.5h (기존엔 1.5h로 고정됐음)
    expect(calcBreakMinutes(26.5 * 60, "일용근로", BEFORE)).toBe(180);
  });

  it("does not deduct break time for non-break services", () => {
    expect(calcBreakMinutes(24 * 60, "활동지원", BEFORE)).toBe(0);
    expect(calcBreakMinutes(24 * 60, "자부담", BEFORE)).toBe(0);
  });
});

describe("휴게 새 규칙 — 2026-12-01 이후 시작한 정확히 4시간 근무는 휴게 0 (D6-12)", () => {
  it("시행일은 2026-12-01이다", () => {
    expect(FOUR_HOUR_BREAK_EXEMPT_FROM).toBe("2026-12-01");
  });

  it("시행일 전날 시작한 4시간은 옛 식(30분), 시행일부터는 0", () => {
    expect(calcBreakMinutes(240, "돌봄코치", "2026-11-30")).toBe(30);
    expect(calcBreakMinutes(240, "돌봄코치", "2026-12-01")).toBe(0);
    expect(calcBreakMinutes(240, "일용근로", "2026-12-01")).toBe(0);
    expect(calcBreakMinutes(240, "일용근로", "2027-03-15")).toBe(0);
  });

  it("정확히 4시간만 바뀐다 — 4시간 1분~8시간 30분 미만은 30분, 8시간 30분은 1시간 그대로", () => {
    expect(calcBreakMinutes(239, "돌봄코치", "2026-12-01")).toBe(0);
    expect(calcBreakMinutes(241, "돌봄코치", "2026-12-01")).toBe(30);
    expect(calcBreakMinutes(270, "돌봄코치", "2026-12-01")).toBe(30);
    expect(calcBreakMinutes(8 * 60, "돌봄코치", "2026-12-01")).toBe(30);
    expect(calcBreakMinutes(8.5 * 60, "돌봄코치", "2026-12-01")).toBe(60);
    expect(calcBreakMinutes(13 * 60, "일용근로", "2026-12-01")).toBe(90);
  });

  it("휴게 공제가 없는 서비스는 시행일과 무관하게 0", () => {
    expect(calcBreakMinutes(240, "활동지원", "2026-11-30")).toBe(0);
    expect(calcBreakMinutes(240, "방문요양", "2026-11-30")).toBe(0);
  });

  it("calcWork — 12-01 돌봄코치 09:00~13:00은 실근무 4h, 11-30은 3.5h", () => {
    const input = { startTime: "09:00", endTime: "13:00", service: "돌봄코치", isOvernightEnd: false };
    const before = calcWork({ ...input, date: "2026-11-30" }, new Set());
    const after = calcWork({ ...input, date: "2026-12-01" }, new Set());
    expect(before.breakMinutes).toBe(30);
    expect(before.effectiveHours).toBe(3.5);
    expect(after.breakMinutes).toBe(0);
    expect(after.effectiveHours).toBe(4);
  });

  it("calcWork — 12-01 일용근로 08:00~16:30(8시간 30분)은 휴게 1시간 그대로", () => {
    const work = calcWork(
      { date: "2026-12-01", startTime: "08:00", endTime: "16:30", service: "일용근로", isOvernightEnd: false },
      new Set(),
    );
    expect(work.breakMinutes).toBe(60);
    expect(work.effectiveHours).toBe(7.5);
  });

  it("자정 넘김은 시작일로 판정한다 — 11-30 22:00~12-01 02:00은 옛 식, 12-01 22:00~12-02 02:00은 새 규칙", () => {
    const overnight = { startTime: "22:00", endTime: "02:00", service: "돌봄코치", isOvernightEnd: true };
    const startedBefore = calcWork({ ...overnight, date: "2026-11-30" }, new Set());
    const startedAfter = calcWork({ ...overnight, date: "2026-12-01" }, new Set());
    expect(startedBefore.rawMinutes).toBe(240);
    expect(startedBefore.breakMinutes).toBe(30);
    expect(startedAfter.breakMinutes).toBe(0);
    expect(startedAfter.effectiveHours).toBe(4);
  });

  it("공휴일 가산은 휴게를 뺀 실근로 기준이라 새 규칙이면 4h × 0.5 = 2h", () => {
    const holiday = new Set(["2026-12-25"]);
    const work = calcWork(
      { date: "2026-12-25", startTime: "10:00", endTime: "14:00", service: "돌봄코치", isOvernightEnd: false },
      holiday,
    );
    expect(work.breakMinutes).toBe(0);
    expect(work.bonusHours).toBe(2);
  });
});
