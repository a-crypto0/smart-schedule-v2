// src/domain/schedule/typeADayBonusCap.test.ts
// 활동지원·자부담 가산 일 4h 캡의 그룹 배분 — workCalculation.test.ts에서 분리했다(배분 코드는 typeABonusAllocation.ts).
// calcWork(근무 1건 계산)와 달리 여러 근무를 (근무자|날짜) 그룹으로 묶어 한도를 나눈다.
import { describe, expect, it } from "vitest";
import { calcWork } from "@/domain/schedule/workCalculation";
import {
  allocateTypeADayBonusMinutes,
  allocatedOrUncappedTypeABonusMinutes,
  applyTypeADayBonusContext,
  type TypeADayBonusSchedule,
} from "@/domain/schedule/typeABonusAllocation";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import { VACANT_WORKER_ID } from "@/domain/schedule/vacantWorker";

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

describe("allocateTypeADayBonusMinutes — 공백(미배정)은 캡을 공유하지 않는다", () => {
  const HOLIDAY = "2026-06-06";
  const holidays = new Set([HOLIDAY]);
  const vacant = (over: Partial<TypeADayBonusSchedule>): TypeADayBonusSchedule => ({
    id: "v-1",
    workerId: VACANT_WORKER_ID,
    date: HOLIDAY,
    startTime: "00:00",
    endTime: "08:00",   // 공휴일 8h → 자체 가산 4h(캡과 같은 크기)
    service: "자부담",
    ...over,
  });

  it("leaves 공백 shifts out of the allocation entirely", () => {
    // 공백은 인력이 정해지기 전 임시 칸이다. 캡 그룹 키가 `근무자|날짜`라 넣으면
    // **대상자가 달라도** `vacant|날짜` 한 그룹으로 뭉쳐 4h를 나눠 쓴다.
    const allocation = allocateTypeADayBonusMinutes([
      vacant({ id: "v-1" }),
      vacant({ id: "v-2", startTime: "08:00", endTime: "16:00" }),
    ], holidays);

    // 배분 대상이 아니므로 Map에 아예 들어가지 않는다 → 호출부가 calcWork 자체 가산으로 폴백한다.
    expect(allocation.has("v-1")).toBe(false);
    expect(allocation.has("v-2")).toBe(false);
  });

  it("does not let a 공백 shift eat a real worker's cap", () => {
    const allocation = allocateTypeADayBonusMinutes([
      vacant({ id: "v-1" }),
      { id: "real", workerId: "worker-1", date: HOLIDAY, startTime: "09:00", endTime: "17:00", service: "활동지원" },
    ], holidays);

    // 공휴일 8h → 가산 4h. 공백이 같은 그룹에 섞였다면 줄어들었을 값이다.
    expect(allocation.get("real")).toBe(240);
  });

  it("keeps vacant bonus while respecting an explicit zero allocation", () => {
    const vacantShift = vacant({ id: "vacant" });
    const realShift = { ...vacantShift, id: "real", workerId: "worker-1" };
    const allocation = new Map([["real", 0]]);
    expect(allocatedOrUncappedTypeABonusMinutes(vacantShift, allocation, holidays)).toBe(240);
    expect(allocatedOrUncappedTypeABonusMinutes(realShift, allocation, holidays)).toBe(0);
  });
});
