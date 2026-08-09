import { describe, expect, it } from "vitest";
import {
  allocateTypeADayBonusMinutes,
  applyTypeADayBonusContext,
  calcBreakMinutes,
  calcWork,
  getCalendarDisplayBonusHours,
  getCalendarDisplayHours,
  getSeniorHolidayAutoCount,
  isTypeABonusService,
  ltcVisitSurchargeFactor,
  type TypeADayBonusSchedule,
} from "@/domain/schedule/workCalculation";
import type { Schedule } from "@/types";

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

  it("keeps daycare display at one decimal for other durations", () => {
    expect(getCalendarDisplayHours("데이케어", 100 / 60)).toBe(1.7);
    expect(getCalendarDisplayHours("데이케어", 8)).toBe(8);
    // 활동지원의 30분 단위 반올림은 그대로 유지된다.
    expect(getCalendarDisplayHours("활동지원", 55 / 60)).toBe(1);
  });

  it("rounds 자부담 on the same 30-minute grid as 활동지원", () => {
    // 자부담은 calcWork 기준이 활동지원과 동일하므로 표시 규칙도 같아야 한다.
    for (const hours of [55 / 60, 100 / 60, 3, 7.4]) {
      expect(getCalendarDisplayHours("자부담", hours)).toBe(getCalendarDisplayHours("활동지원", hours));
    }
    expect(getCalendarDisplayHours("자부담", 55 / 60)).toBe(1);
  });

  it("never renders a raw float for services without a rounding rule", () => {
    // 규칙이 없던 서비스가 원값을 그대로 흘려 0.9166666666666666h가 카드에 찍히던 회귀.
    for (const service of ["시니어", "방문요양", "방문목욕", "주간활동", "돌봄코치", "일용근로"]) {
      expect(getCalendarDisplayHours(service, 55 / 60)).toBe(0.9);
      expect(getCalendarDisplayHours(service, 100 / 60)).toBe(1.7);
      expect(getCalendarDisplayHours(service, 8)).toBe(8);
    }
  });

  it("rounds bonus hours to one decimal regardless of service", () => {
    // 가산은 파생 수치라 30분 격자를 따르지 않고 항상 1자리로 표시한다.
    expect(getCalendarDisplayBonusHours(27.5 / 60)).toBe(0.5);
    expect(getCalendarDisplayBonusHours(55 / 60)).toBe(0.9);
    expect(getCalendarDisplayBonusHours(4)).toBe(4);
  });

  it("does not change stored or settled values for 자부담", () => {
    // 표시 전용 계약: 자부담 표시를 30분 격자로 올려도 calcWork 저장값은 종전 그대로다.
    // (자부담은 calcWork에서 30분 반올림 대상이 아니다 — 활동지원과 다른 부분)
    const result = calcWork(
      {
        date: "2026-06-08",
        startTime: "09:15",
        endTime: "10:10",
        service: "자부담",
        isOvernightEnd: false,
      },
      new Set(),
    );

    expect(result.effectiveMinutes).toBe(55);
    expect(result.effectiveHours).toBe(55 / 60);
    // 저장값은 55분인데 카드 표시는 30분 격자로 1h.
    expect(getCalendarDisplayHours("자부담", result.effectiveHours)).toBe(1);
  });
});

describe("allocateTypeADayBonusMinutes", () => {
  // 2026-06-06(토)을 공휴일로 지정 — 일요일 중복 가산 없이 공휴일 0.5x만 적용된다.
  const HOLIDAY = "2026-06-06";
  const holidays = new Set([HOLIDAY]);

  const schedule = (over: Partial<TypeADayBonusSchedule>): TypeADayBonusSchedule => ({
    id: "s-1",
    workerId: "worker-1",
    date: HOLIDAY,
    startTime: "09:00",
    endTime: "12:00",
    service: "활동지원",
    ...over,
  });

  it("recognizes 자부담 bonus only up to the remainder after 활동지원 (3h → 1h)", () => {
    // 활동지원 공휴일 6h → 가산 3h 인정, 자부담 공휴일 4h → 가산 2h 중 잔여 1h만 인정
    const allocation = allocateTypeADayBonusMinutes([
      schedule({ id: "support", startTime: "09:00", endTime: "15:00" }),
      schedule({ id: "self-pay", service: "자부담", startTime: "15:00", endTime: "19:00" }),
    ], holidays);

    expect(allocation.get("support")).toBe(180);
    expect(allocation.get("self-pay")).toBe(60);
  });

  it("gives 자부담 no bonus when 활동지원 already used the full 4h daily cap", () => {
    // 활동지원 공휴일 9h → 가산 4.5h 중 4h 인정(캡), 자부담은 잔여 0
    const allocation = allocateTypeADayBonusMinutes([
      schedule({ id: "support", startTime: "09:00", endTime: "18:00" }),
      schedule({ id: "self-pay", service: "자부담", startTime: "18:00", endTime: "20:00" }),
    ], holidays);

    expect(allocation.get("support")).toBe(240);
    expect(allocation.get("self-pay")).toBe(0);
  });

  it("prioritizes 활동지원 even when 자부담 starts earlier in the day", () => {
    // 자부담 00:00-08:00 (공휴일 8h*0.5 = 가산 4h, 야간 합산 없음), 활동지원 09:00-17:00 (가산 4h)
    const allocation = allocateTypeADayBonusMinutes([
      schedule({ id: "self-pay", service: "자부담", startTime: "00:00", endTime: "08:00" }),
      schedule({ id: "support", startTime: "09:00", endTime: "17:00" }),
    ], holidays);

    expect(allocation.get("support")).toBe(240);
    expect(allocation.get("self-pay")).toBe(0);
  });

  it("shares the cap across multiple 자부담 schedules of the same day in start-time order", () => {
    const allocation = allocateTypeADayBonusMinutes([
      schedule({ id: "late", service: "자부담", startTime: "19:00", endTime: "21:00" }),
      schedule({ id: "early", service: "자부담", startTime: "09:00", endTime: "18:00" }),
    ], holidays);

    expect(allocation.get("early")).toBe(240); // 4.5h 중 4h 캡
    expect(allocation.get("late")).toBe(0);
  });

  it("keeps different workers and different dates independent (each worker own 4h cap)", () => {
    // 같은 날 2명이 나눠 근무: worker-1 활동지원(캡 4h), worker-2 자부담(자기 한도 내 인정).
    const allocation = allocateTypeADayBonusMinutes([
      schedule({ id: "support", startTime: "09:00", endTime: "18:00" }),
      schedule({ id: "other-worker", service: "자부담", workerId: "worker-2", startTime: "18:00", endTime: "20:00" }),
      schedule({ id: "other-date", service: "자부담", date: "2026-06-07", startTime: "09:00", endTime: "13:00" }),
    ], new Set([HOLIDAY, "2026-06-07"]));

    expect(allocation.get("support")).toBe(240);
    expect(allocation.get("other-worker")).toBe(60);  // 다른 근무자 → 별도 4h 안에서 공휴일 2h*0.5
    expect(allocation.get("other-date")).toBe(120);   // 다른 날짜 → 별도 4h 안에서 공휴일 4h*0.5
  });

  it("shares one worker's cap across their multiple clients on the same day", () => {
    // 한 근무자가 하루에 활동지원+자부담을 (다른 대상자에게라도) 근무 → 합산 4h.
    // clientId는 그룹 기준이 아니므로 대상자가 달라도 근무자 기준으로 합산된다.
    const allocation = allocateTypeADayBonusMinutes([
      schedule({ id: "support-clientA", startTime: "09:00", endTime: "18:00" }), // 활동지원 9h → 4h 캡
      schedule({ id: "selfpay-clientB", service: "자부담", startTime: "18:00", endTime: "22:00" }), // 자부담 → 잔여 0
    ], holidays);

    expect(allocation.get("support-clientA")).toBe(240);
    expect(allocation.get("selfpay-clientB")).toBe(0);
  });

  it("ignores non TYPE_A services entirely", () => {
    const allocation = allocateTypeADayBonusMinutes([
      schedule({ id: "ltc", service: "방문요양", startTime: "09:00", endTime: "18:00" }),
      schedule({ id: "self-pay", service: "자부담", startTime: "18:00", endTime: "20:00" }),
    ], holidays);

    expect(allocation.has("ltc")).toBe(false);
    expect(allocation.get("self-pay")).toBe(60); // 방문요양은 한도를 소모하지 않음
  });

  it("identifies TYPE_A services", () => {
    expect(isTypeABonusService("활동지원")).toBe(true);
    expect(isTypeABonusService("자부담")).toBe(true);
    expect(isTypeABonusService("방문요양")).toBe(false);
  });
});

describe("splitBonusAtMidnight (자정 기준 가산 분할 정산)", () => {
  // 2026-06-13(토, 평일 취급) → 2026-06-14(일). 공휴일 없음.
  const SAT = "2026-06-13";
  const SUN = "2026-06-14";
  const noHolidays = new Set<string>();

  const overnight = {
    date: SAT,
    startTime: "10:00",
    endTime: "07:00",
    service: "활동지원",
    isOvernightEnd: true,
  };

  it("caps to 4h on the start day when split is off (종전 동작)", () => {
    // 토 야간 1h + 일 3.5h = 4.5h → 시작일 합산 캡 4h
    const result = calcWork(overnight, noHolidays);
    expect(result.bonusMinutes).toBe(240);
    expect(result.bonusHours).toBe(4);
  });

  it("splits the bonus per calendar day so each day keeps its own 4h cap", () => {
    // 토요일 야간 1h(≤4h) + 일요일 3.5h(≤4h) = 4.5h (합산 캡에 걸리지 않음)
    const result = calcWork({ ...overnight, splitBonusAtMidnight: true }, noHolidays);
    expect(result.bonusMinutes).toBe(270);
    expect(result.bonusHours).toBe(4.5);
    expect(result.effectiveHours).toBe(21); // 휴게 공제 없는 실근무 21h
    expect(result.totalHours).toBe(25.5);
  });

  it("still caps each day at 4h under split (한 날짜 가산이 4h를 넘으면 그 날만 4h)", () => {
    // 공휴일 토요일 20:00 → 일 08:00. 토 세그먼트(20-24, 4h) 공휴일 4h*0.5=2h.
    // 일 세그먼트(00-08, 8h) 일요일 8h*0.5=4h. split: 2h + 4h = 6h (각 날짜 4h 이내).
    const result = calcWork(
      { date: SAT, startTime: "20:00", endTime: "08:00", service: "활동지원",
        isOvernightEnd: true, splitBonusAtMidnight: true },
      new Set([SAT]),
    );
    expect(result.bonusMinutes).toBe(360); // 120 + 240
  });

  it("allocates split segments to each day's group (single overnight shift)", () => {
    const allocation = allocateTypeADayBonusMinutes([
      { id: "split", workerId: "w1", ...overnight, splitBonusAtMidnight: true },
    ], noHolidays);
    expect(allocation.get("split")).toBe(270); // 토 60 + 일 210
  });

  it("shares the Sunday cap between a split overnight's tail and a Sunday-starting shift", () => {
    // split 토→일(일 세그먼트 3.5h) + 같은 근무자 일요일 08:00~16:00 활동지원(일 4h).
    // 일요일 그룹 캡 4h: 자정 세그먼트(210) 우선 → 잔여 30분만 일요일 근무에 인정.
    const allocation = allocateTypeADayBonusMinutes([
      { id: "split", workerId: "w1", ...overnight, splitBonusAtMidnight: true },
      { id: "sunday", workerId: "w1", date: SUN, startTime: "08:00", endTime: "16:00",
        service: "활동지원", isOvernightEnd: false },
    ], noHolidays);
    expect(allocation.get("split")).toBe(270);  // 토 60 + 일 210
    expect(allocation.get("sunday")).toBe(30);  // 일요일 잔여 캡
  });

  it("keeps non-split shifts lumped on the start day even alongside a split shift", () => {
    // 같은 근무자에 non-split 토→일 근무를 추가하면 시작일(토) 그룹에서 합산 캡을 받는다.
    const allocation = allocateTypeADayBonusMinutes([
      { id: "nonsplit", workerId: "w1", ...overnight },
    ], noHolidays);
    expect(allocation.get("nonsplit")).toBe(240); // 시작일 합산 캡 4h
  });
});

describe("applyTypeADayBonusContext", () => {
  const HOLIDAY = "2026-06-06";
  const holidays = new Set([HOLIDAY]);

  it("reduces the preview bonus by the same-day 활동지원 recognition and rebuilds the label", () => {
    const target = {
      date: HOLIDAY,
      startTime: "15:00",
      endTime: "19:00",
      service: "자부담",
      isOvernightEnd: false,
      workerId: "worker-1",
    };
    const base = calcWork(target, holidays);
    expect(base.bonusMinutes).toBe(120); // 단독이면 공휴일 4h * 0.5

    const adjusted = applyTypeADayBonusContext(base, target, [{
      id: "support",
      workerId: "worker-1",
      date: HOLIDAY,
      startTime: "09:00",
      endTime: "15:00",
      service: "활동지원",
    }], holidays);

    expect(adjusted.bonusMinutes).toBe(60);
    expect(adjusted.totalHours).toBe(5);
    expect(adjusted.label).toBe("기본 4h + 가산 1h = 총 5h");
  });

  it("excludes the schedule itself when editing (same id in context)", () => {
    const target = {
      id: "self-pay",
      date: HOLIDAY,
      startTime: "15:00",
      endTime: "19:00",
      service: "자부담",
      isOvernightEnd: false,
      workerId: "worker-1",
    };
    const base = calcWork(target, holidays);
    const adjusted = applyTypeADayBonusContext(base, target, [{
      id: "self-pay",
      workerId: "worker-1",
      date: HOLIDAY,
      startTime: "15:00",
      endTime: "19:00",
      service: "자부담",
    }], holidays);

    expect(adjusted.bonusMinutes).toBe(120); // 자기 자신은 한도를 소모하지 않음
  });

  it("returns the original result for non TYPE_A services", () => {
    const target = {
      date: HOLIDAY,
      startTime: "09:00",
      endTime: "12:00",
      service: "방문요양",
      isOvernightEnd: false,
      workerId: "worker-1",
    };
    const base = calcWork(target, holidays);
    expect(applyTypeADayBonusContext(base, target, [], holidays)).toBe(base);
  });
});

describe("calcBreakMinutes (돌봄코치·일용근로 휴게 공제 비례 확장)", () => {
  it("keeps the existing staircase up to 13h", () => {
    expect(calcBreakMinutes(3.9 * 60, "돌봄코치")).toBe(0); // < 4h
    expect(calcBreakMinutes(4 * 60, "돌봄코치")).toBe(30);
    expect(calcBreakMinutes(8 * 60, "돌봄코치")).toBe(30);
    expect(calcBreakMinutes(8.5 * 60, "돌봄코치")).toBe(60);
    expect(calcBreakMinutes(12 * 60, "돌봄코치")).toBe(60); // 기존 테스트와 동일
    expect(calcBreakMinutes(13 * 60, "돌봄코치")).toBe(90);
  });

  it("scales beyond 13h instead of capping at 90 minutes", () => {
    expect(calcBreakMinutes(17.5 * 60, "일용근로")).toBe(120);
    expect(calcBreakMinutes(22 * 60, "일용근로")).toBe(150);
    expect(calcBreakMinutes(24 * 60, "일용근로")).toBe(150); // 24h → 2.5h (기존엔 1.5h로 고정됐음)
    expect(calcBreakMinutes(26.5 * 60, "일용근로")).toBe(180);
  });

  it("does not deduct break time for non-break services", () => {
    expect(calcBreakMinutes(24 * 60, "활동지원")).toBe(0);
    expect(calcBreakMinutes(24 * 60, "자부담")).toBe(0);
  });
});

describe("getSeniorHolidayAutoCount (시니어 평일 공휴일 자동 카운트)", () => {
  const seniorSchedule = (over: Partial<Schedule>): Schedule => ({
    id: "s-1",
    date: "2026-08-03",
    clientId: "client-1",
    clientName: "대상자 1",
    service: "시니어",
    workerId: "worker-1",
    workerName: "인력 1",
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdBy: "admin-1",
    updatedBy: "admin-1",
    createdAt: "2026-08-03T00:00:00.000Z",
    updatedAt: "2026-08-03T00:00:00.000Z",
    ...over,
  });

  it("counts weekday public holidays that have no scheduled senior session", () => {
    // 2026-08-17은 월요일(광복절 대체) 공휴일. 근무를 안 넣었으므로 자동 카운트 1.
    const count = getSeniorHolidayAutoCount("client-1", 2026, 8, [], new Set(["2026-08-17"]));
    expect(count).toBe(1);
  });

  it("excludes weekend holidays (시니어 근무일 아님)", () => {
    // 2026-08-15(토) 광복절 — 토요일이라 제외
    const count = getSeniorHolidayAutoCount("client-1", 2026, 8, [], new Set(["2026-08-15"]));
    expect(count).toBe(0);
  });

  it("does not double-count a holiday that already has a senior session", () => {
    const schedules = [seniorSchedule({ id: "on-holiday", date: "2026-08-17" })];
    const count = getSeniorHolidayAutoCount("client-1", 2026, 8, schedules, new Set(["2026-08-17"]));
    expect(count).toBe(0);
  });

  it("only counts holidays within the requested month", () => {
    const count = getSeniorHolidayAutoCount(
      "client-1",
      2026,
      8,
      [],
      new Set(["2026-08-17", "2026-09-21"]), // 9월 공휴일은 제외
    );
    expect(count).toBe(1);
  });
});

describe("ltcVisitSurchargeFactor", () => {
  const sunday = "2026-08-02"; // 일요일
  const weekday = "2026-08-03"; // 월요일
  const holiday = "2026-07-06"; // 공휴일로 지정할 평일(월요일)
  const noHolidays = new Set<string>();

  it("방문요양 평일은 가산 없음(1배)", () => {
    expect(ltcVisitSurchargeFactor("방문요양", weekday, noHolidays)).toBe(1);
  });

  it("방문요양 일요일은 1.3배", () => {
    expect(ltcVisitSurchargeFactor("방문요양", sunday, noHolidays)).toBe(1.3);
  });

  it("방문요양 공휴일은 1.5배", () => {
    expect(ltcVisitSurchargeFactor("방문요양", holiday, new Set([holiday]))).toBe(1.5);
  });

  it("공휴일이 일요일과 겹치면 공휴일 1.5배가 우선", () => {
    expect(ltcVisitSurchargeFactor("방문요양", sunday, new Set([sunday]))).toBe(1.5);
  });

  it("데이케어·방문목욕은 일요일·공휴일에도 가산 없음(방문요양만 대상)", () => {
    expect(ltcVisitSurchargeFactor("데이케어", sunday, noHolidays)).toBe(1);
    expect(ltcVisitSurchargeFactor("데이케어", holiday, new Set([holiday]))).toBe(1);
    expect(ltcVisitSurchargeFactor("방문목욕", sunday, noHolidays)).toBe(1);
    expect(ltcVisitSurchargeFactor("방문목욕", holiday, new Set([holiday]))).toBe(1);
  });

  it("요양급여가 아닌 서비스는 항상 1배", () => {
    expect(ltcVisitSurchargeFactor("활동지원", sunday, new Set([sunday]))).toBe(1);
  });

  it("기본단가 70,080원 → 일요일 91,104원 / 공휴일 105,120원", () => {
    const base = 70080;
    expect(Math.round(base * ltcVisitSurchargeFactor("방문요양", sunday, noHolidays))).toBe(91104);
    expect(
      Math.round(base * ltcVisitSurchargeFactor("방문요양", holiday, new Set([holiday]))),
    ).toBe(105120);
  });
});
