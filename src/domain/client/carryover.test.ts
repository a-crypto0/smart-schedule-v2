// src/domain/client/carryover.test.ts
import { describe, expect, it } from "vitest";
import { calcActiveSupportCarryover, reseedsCarryoverEveryYear } from "@/domain/client/carryover";
import { calcCareCoachAnnualStats } from "@/domain/schedule/careCoachLimit";
import type { Client, Schedule } from "@/types";

const baseClient: Client = {
  id: "client-1",
  name: "대상자",
  assigneeIds: [],
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function schedule(partial: Partial<Schedule>): Schedule {
  return {
    id: partial.id ?? "schedule-1",
    date: partial.date ?? "2026-01-01",
    clientId: partial.clientId ?? "client-1",
    clientName: partial.clientName ?? "대상자",
    service: partial.service ?? "활동지원",
    workerId: partial.workerId ?? "worker-1",
    workerName: partial.workerName ?? "지원인력",
    startTime: partial.startTime ?? "09:00",
    endTime: partial.endTime ?? "17:00",
    isOvernightEnd: partial.isOvernightEnd,
    hours: partial.hours ?? 0,
    bonusHours: partial.bonusHours,
    note: partial.note ?? "",
    createdBy: partial.createdBy ?? "admin",
    updatedBy: partial.updatedBy ?? "admin",
    createdAt: partial.createdAt ?? "2026-01-01T00:00:00.000Z",
    updatedAt: partial.updatedAt ?? "2026-01-01T00:00:00.000Z",
  };
}

describe("calcActiveSupportCarryover", () => {
  it("seeds the first computed remainder with the configured initial carryover", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 5 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 10 })],
      2026,
      2,
    );

    expect(carryover).toBe(35);
  });

  it("consumes both effective hours and bonus (가산) hours", () => {
    // 잔여(사용=실근무+가산)와 동일 기준으로 이월한다: 40 − 8 − 4 = 28.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 0 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 8, bonusHours: 4 })],
      2026,
      2,
    );

    expect(carryover).toBe(28);
  });

  it("drops active support carryover below 0.5 hours (bonus 포함)", () => {
    // 실근무 36 + 가산 3.6 = 39.6 소진 → 40 − 39.6 = 0.4 (< 0.5) → 0.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 0 },
      [schedule({ date: "2026-01-10", service: "활동지원", hours: 36, bonusHours: 3.6 })],
      2026,
      2,
    );

    expect(carryover).toBe(0);
  });

  it("seeds the initial carryover at the start month of the configured start year", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      {
        ...baseClient,
        activitySupportCarryoverStartMonth: 10,
        activitySupportCarryoverStartYear: 2025,
        activitySupportInitialCarryover: 7,
      },
      [schedule({ date: "2025-09-10", service: "활동지원", hours: 5 })],
      2025,
      10,
    );

    // 시작 연도의 시작월이면 누적 없이 초기값만 반환
    expect(carryover).toBe(7);
  });

  it("does NOT re-seed the initial carryover in later years — it accumulates from January", () => {
    // 시작 연도 2025. 2026년 10월(같은 시작월)을 조회하면 초기값 7이 아니라
    // 2026년 1월 0에서 9월까지 쌓인 실제 잔여여야 한다.
    // 월배정 40h, 1~9월에 매달 40h를 그대로 쓰면 잔여는 0으로 유지된다.
    const used = Array.from({ length: 9 }, (_, index) =>
      schedule({
        id: `s-${index}`,
        date: `2026-${String(index + 1).padStart(2, "0")}-05`,
        service: "활동지원",
        hours: 40,
      }),
    );
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      {
        ...baseClient,
        activitySupportCarryoverStartMonth: 10,
        activitySupportCarryoverStartYear: 2025,
        activitySupportInitialCarryover: 7,
      },
      used,
      2026,
      10,
    );

    expect(carryover).toBe(0);
  });

  it("accumulates real remainder in later years instead of the initial seed", () => {
    // 같은 설정에서 2026년 1~9월에 매달 30h만 쓰면 달마다 10h가 남아 9개월 누적 90h.
    const used = Array.from({ length: 9 }, (_, index) =>
      schedule({
        id: `s-${index}`,
        date: `2026-${String(index + 1).padStart(2, "0")}-05`,
        service: "활동지원",
        hours: 30,
      }),
    );
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      {
        ...baseClient,
        activitySupportCarryoverStartMonth: 10,
        activitySupportCarryoverStartYear: 2025,
        activitySupportInitialCarryover: 7,
      },
      used,
      2026,
      10,
    );

    expect(carryover).toBe(90);
  });

  it("keeps January-through-start-month accumulation after the start month in later years", () => {
    const client = {
      ...baseClient,
      activitySupportCarryoverStartMonth: 8,
      activitySupportCarryoverStartYear: 2026,
      activitySupportInitialCarryover: 20,
    };
    expect(calcActiveSupportCarryover("client-1", 10, client, [], 2026, 9)).toBe(30);
    expect(calcActiveSupportCarryover("client-1", 10, client, [], 2027, 8)).toBe(70);
    expect(calcActiveSupportCarryover("client-1", 10, client, [], 2027, 9)).toBe(80);
  });

  it("falls back to seeding every year when the start year is not configured (legacy docs)", () => {
    // ⚠️ 기존 대상자 문서에는 시작 연도가 없다. 조용히 0으로 만들면 아무도 모르게
    //    이월이 줄어들므로 종전 동작(매년 시드)을 유지하고, 편집 화면이 경고로 알린다.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 10, activitySupportInitialCarryover: 7 },
      [schedule({ date: "2026-05-10", service: "활동지원", hours: 40 })],
      2030,
      10,
    );

    expect(carryover).toBe(7);
  });

  it("does not carry over across the year boundary — resets at January (연도 이월 금지)", () => {
    // 시작월 10월, 2027년 2월 조회. 전년(2026) 10~12월 잔여는 넘어오지 않고,
    // 당해 1월(잔여 0)부터 새로 누적한다.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 10, activitySupportInitialCarryover: 0 },
      [
        schedule({ date: "2026-10-05", service: "활동지원", hours: 10 }), // 전년도 → 무시
        schedule({ date: "2026-11-05", service: "활동지원", hours: 10 }), // 전년도 → 무시
        schedule({ date: "2026-12-05", service: "활동지원", hours: 10 }), // 전년도 → 무시
        schedule({ date: "2027-01-05", service: "활동지원", hours: 30 }), // 1월: 0+40-30=10
      ],
      2027,
      2,
    );

    // 2월 이월 = 당해 1월 잔여(10)만. 전년도 누적은 반영되지 않는다.
    expect(carryover).toBe(10);
  });

  it("returns 0 in January when the cycle would start in the previous year", () => {
    // 시작월 10월, 2027년 1월 조회 → 전년도 사이클을 가져오지 않고 1월은 0에서 시작
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 10, activitySupportInitialCarryover: 0 },
      [
        schedule({ date: "2026-10-05", service: "활동지원", hours: 5 }),
        schedule({ date: "2026-12-05", service: "활동지원", hours: 5 }),
      ],
      2027,
      1,
    );

    expect(carryover).toBe(0);
  });

  it("still accumulates within the same year when the start month is later than January", () => {
    // 시작월 3월, 2027년 5월 조회 → 같은 해 3·4월만 누적(클램프 없음, 시드 유지)
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 3, activitySupportInitialCarryover: 2 },
      [
        schedule({ date: "2027-03-05", service: "활동지원", hours: 10 }), // 3월: 2+40-10=32
        schedule({ date: "2027-04-05", service: "활동지원", hours: 20 }), // 4월: 32+40-20=52
      ],
      2027,
      5,
    );

    expect(carryover).toBe(52);
  });

  it("ignores other clients and services within the year", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 0 },
      [
        schedule({ date: "2027-01-05", service: "활동지원", hours: 10 }),                 // 카운트
        schedule({ date: "2027-01-06", service: "방문요양", hours: 30 }),                 // 무시 (다른 서비스)
        schedule({ date: "2027-02-05", service: "활동지원", hours: 10, clientId: "other" }), // 무시 (다른 대상자)
        schedule({ date: "2027-02-07", service: "활동지원", hours: 20 }),                 // 카운트
      ],
      2027,
      3,
    );

    // 1월: 0+40-10=30, 2월: 30+40-20=50
    expect(carryover).toBe(50);
  });

  it("splits month-end overnight work at midnight between the two months", () => {
    // 1/31 22:00~익일 08:00 (10h) → 1월 2h + 2월 8h 귀속.
    // 시작일 전량 귀속(종전)이라면 1월 사용 41h로 잔여가 음수→0으로 소멸해
    // 3월 이월이 40h가 되지만, 자정 분할이면 1월 33h 사용으로 7h가 살아남는다.
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 0 },
      [
        schedule({ date: "2026-01-10", service: "활동지원", hours: 31 }),
        schedule({ date: "2026-01-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, service: "활동지원", hours: 10 }),
      ],
      2026,
      3,
    );

    // 1월: 0+40-(31+2)=7, 2월: 7+40-8=39
    expect(carryover).toBe(39);
  });

  it("splits month-end overnight bonus between the two months", () => {
    const carryover = calcActiveSupportCarryover(
      "client-1",
      40,
      { ...baseClient, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 0 },
      [
        schedule({ date: "2026-01-10", service: "활동지원", hours: 30 }),
        schedule({
          date: "2026-01-31", startTime: "22:00", endTime: "08:00",
          isOvernightEnd: true, service: "활동지원", hours: 10, bonusHours: 4,
        }),
      ],
      2026,
      3,
    );

    // 1월 사용 30+2+1=33 → 잔여 7, 2월 사용 8+3=11 → 3월 이월 36.
    expect(carryover).toBe(36);
  });
});

describe("calcActiveSupportCarryover — 주간활동 확장형 (A2-002)", () => {
  // 업무 결정(2026-11-10): 확장형은 복지부 배정에서 그 해의 시간(2026년 20h)을 빼고,
  // 이월은 뺀 뒤의 복지부에서 활동지원을 쓰고 남은 만큼만 가능하다. 입력한 이용 시간(6)은 무관하다.
  const 확장형 = { ...baseClient, dayActivityExtendedHours: 6, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 0 };
  const sixtyEachMonth = (months: number[]) =>
    months.map((m) => schedule({ id: `s-${m}`, date: `2026-${String(m).padStart(2, "0")}-05`, service: "활동지원", hours: 60 }));

  it("accumulates only what is left of (복지부 − 확장형) — no monthly inflation", () => {
    // 복지부 100 − 20 = 80, 매달 60 사용 → 1월 20, 2월 40. 예전에는 100 기준이라 3월 80으로 매달 20씩 부풀었다.
    expect(calcActiveSupportCarryover("client-1", 100, 확장형, sixtyEachMonth([1]), 2026, 2)).toBe(20);
    expect(calcActiveSupportCarryover("client-1", 100, 확장형, sixtyEachMonth([1, 2]), 2026, 3)).toBe(40);
  });

  it("carries nothing when 복지부 is not more than the deduction (clamped at 0)", () => {
    // 복지부 15 < 20 → 월 배정 0. 음수 배정으로 이월을 깎거나 서울시 몫으로 넘기지 않는다.
    expect(calcActiveSupportCarryover("client-1", 15, 확장형, [], 2026, 4)).toBe(0);
  });

  it("does not deduct for clients without 확장형", () => {
    const 일반 = { ...baseClient, activitySupportCarryoverStartMonth: 1, activitySupportInitialCarryover: 0 };
    expect(calcActiveSupportCarryover("client-1", 100, 일반, sixtyEachMonth([1, 2]), 2026, 3)).toBe(80);
  });
});

describe("reseedsCarryoverEveryYear — 기준 연도 없는 옛 대상자 중 이월이 달라지는 사람(check:legacy가 센다)", () => {
  // 기준 연도가 없으면 해마다 시작월에 다시 시드한다. 시작값 0·시작월 1월이면 그래도 결과가 같아 '레거시 분기에 기대는' 사람이 아니다.
  // 판정이 계산과 어긋나면 운영 점검 숫자가 틀린다 — 그래서 판정을 계산 결과로 직접 대조한다.
  const usage = [
    schedule({ id: "jan", date: "2027-01-10", hours: 30 }),
    schedule({ id: "apr", date: "2027-04-10", hours: 50 }),
  ];
  const monthly = (client: Client) =>
    Array.from({ length: 12 }, (_, index) => calcActiveSupportCarryover("client-1", 40, client, usage, 2027, index + 1));

  const shapes: Array<Partial<Client>> = [];
  for (const initial of [undefined, 0, 12]) {
    for (const startMonth of [undefined, 1, 3]) {
      shapes.push({
        ...(initial !== undefined && { activitySupportInitialCarryover: initial }),
        ...(startMonth !== undefined && { activitySupportCarryoverStartMonth: startMonth }),
      });
    }
  }

  it.each(shapes)("기준 연도 없는 %o — 판정이 참일 때만 기준 연도 있는 계산과 다르다", (shape) => {
    const legacy = { ...baseClient, ...shape };
    // 기준 연도를 다른 해로 채운 같은 대상자 — 2027년에는 시드하지 않고 1월 잔여 0에서 쌓는다.
    const withYear = { ...legacy, activitySupportCarryoverStartYear: 2026 };
    const differs = monthly(legacy).some((value, index) => value !== monthly(withYear)[index]);
    expect(reseedsCarryoverEveryYear(legacy)).toBe(differs);
  });

  it("기준 연도가 있으면 시작값·시작월과 관계없이 거짓이다", () => {
    expect(reseedsCarryoverEveryYear({ activitySupportCarryoverStartYear: 2026, activitySupportInitialCarryover: 12, activitySupportCarryoverStartMonth: 3 })).toBe(false);
  });
});

describe("calcCareCoachAnnualStats", () => {
  it("counts annual usage by effective hours only", () => {
    const stats = calcCareCoachAnnualStats(
      "client-1",
      240,
      [schedule({ date: "2026-03-10", service: "돌봄코치", hours: 230, bonusHours: 20 })],
      [],
      2026,
    );

    expect(stats.usedSoFar).toBe(230);
    expect(stats.remainingAnnual).toBe(10);
  });

  it("attributes only the current-year portion of a year-end overnight shift", () => {
    // 12/31 22:00~익일 06:00 (raw 8h, 휴게 30분 → 7.5h) → 당해 연도 귀속은 자정 이전 비율분
    const stats = calcCareCoachAnnualStats(
      "client-1",
      240,
      [],
      [schedule({ date: "2026-12-31", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, service: "돌봄코치", hours: 7.5 })],
      2026,
    );

    // 앞 구간 2h/8h 비율 → 7.5 * 2/8 = 1.88 (소수 2자리 반올림)
    expect(stats.usedSoFar).toBeCloseTo(1.88, 2);
  });

  it("attributes the after-midnight portion to the following year", () => {
    const stats = calcCareCoachAnnualStats(
      "client-1",
      240,
      [schedule({ date: "2026-12-31", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, service: "돌봄코치", hours: 7.5 })],
      [],
      2027,
    );

    // 뒤 구간 6h/8h 비율 → 7.5 * 6/8 = 5.62 (앞 구간을 1.88로 반올림한 잔여)
    expect(stats.usedSoFar).toBeCloseTo(5.62, 2);
  });
});

describe("calcActiveSupportCarryover — 이력이 비면 이월이 부풀어 오른다(실패를 숨기면 안 되는 이유)", () => {
  // 2026-08 프리뷰 사고: 조회가 실패해 historicalSchedules가 []로 들어가자 과거 월 사용량이
  // 0으로 잡혀 월 배정이 그대로 잔여로 누적됐다. 화면은 "복지부 180h + 이월 360h 포함"을
  // 아무 경고 없이 보여줬다 — 운영자가 그 배정을 근거로 근무를 넣는 숫자다.
  // 실패를 빈 배열로 대신하는 코드가 다시 들어오면 이 테스트가 그 방향을 알려준다.
  it("credits the full monthly base for every past month when no history is supplied", () => {
    const client = {
      id: "c1",
      name: "대상자",
      assigneeIds: [],
      isActive: true,
      createdAt: "",
      activitySupportCarryoverStartMonth: 8,
      activitySupportVoucher: { national: 180 },
    } as Client;

    // 8월 시작 → 8·9월이 누적된다. 사용이 0이면 180 × 2 = 360h.
    expect(calcActiveSupportCarryover("c1", 180, client, [], 2026, 10)).toBe(360);
  });

  it("shrinks as soon as the real past usage is supplied", () => {
    const client = {
      id: "c1",
      name: "대상자",
      assigneeIds: [],
      isActive: true,
      createdAt: "",
      activitySupportCarryoverStartMonth: 8,
      activitySupportVoucher: { national: 180 },
    } as Client;
    const usage = (month: string, hours: number): Schedule => ({
      id: `u-${month}`,
      date: `${month}-01`,
      clientId: "c1",
      clientName: "",
      service: "활동지원",
      workerId: "",
      workerName: "",
      startTime: "00:00",
      endTime: "01:00",
      hours,
      note: "",
      createdBy: "",
      updatedBy: "",
      createdAt: "",
      updatedAt: "",
    });

    // 8월 170h · 9월 175h를 썼다면 이월은 10h + 5h = 15h다(360h가 아니다).
    expect(
      calcActiveSupportCarryover("c1", 180, client, [usage("2026-08", 170), usage("2026-09", 175)], 2026, 10),
    ).toBe(15);
  });
});
