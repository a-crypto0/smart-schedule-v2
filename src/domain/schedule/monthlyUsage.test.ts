import { describe, it, expect } from "vitest";
import {
  filterMonthlyUsageBefore,
  monthlyUsageToSchedules,
  summarizeMonthlyUsage,
} from "./monthlyUsage";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/domain/client/carryover";
import type { Client, Schedule } from "@/types";

function schedule(over: Partial<Schedule>): Schedule {
  return {
    id: "s1",
    clientId: "c1",
    clientName: "대상자",
    workerId: "w1",
    workerName: "인력",
    service: "활동지원",
    date: "2026-01-05",
    startTime: "09:00",
    endTime: "12:00",
    isOvernightEnd: false,
    hours: 3,
    ...over,
  } as Schedule;
}

const client = (over: Partial<Client> = {}): Client => ({
  id: "c1",
  name: "대상자",
  isActive: true,
  활동지원CarryoverStartMonth: 1,
  활동지원InitialCarryover: 0,
  ...over,
} as Client);

describe("summarizeMonthlyUsage", () => {
  it("대상자·서비스·월 단위로 실근무와 가산을 합산한다", () => {
    const entries = summarizeMonthlyUsage([
      schedule({ id: "a", date: "2026-01-05", hours: 3, bonusHours: 1 }),
      schedule({ id: "b", date: "2026-01-20", hours: 2, bonusHours: 0.5 }),
      schedule({ id: "c", date: "2026-02-03", hours: 4 }),
      schedule({ id: "d", date: "2026-01-07", service: "자부담", hours: 1 }),
    ]);

    expect(entries).toEqual([
      { clientId: "c1", service: "자부담", month: "2026-01", hours: 1, bonusHours: 0 },
      { clientId: "c1", service: "활동지원", month: "2026-01", hours: 5, bonusHours: 1.5 },
      { clientId: "c1", service: "활동지원", month: "2026-02", hours: 4, bonusHours: 0 },
    ]);
  });

  it("월 경계를 넘는 야간 근무는 자정 기준으로 두 월에 나뉜다", () => {
    const entries = summarizeMonthlyUsage([
      // 1/31 22:00 ~ 2/1 08:00 — raw 2h : 8h
      schedule({ date: "2026-01-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10 }),
    ]);

    expect(entries.map((e) => e.month)).toEqual(["2026-01", "2026-02"]);
    expect(entries[0].hours).toBeCloseTo(2, 5);
    expect(entries[1].hours).toBeCloseTo(8, 5);
    // 분할 합은 항상 저장된 hours와 같아야 한다.
    expect(entries[0].hours + entries[1].hours).toBeCloseTo(10, 5);
  });
});

describe("요약 → 합성 근무 왕복이 이월 계산 결과를 보존한다", () => {
  it("활동지원 이월이 원본 근무 기준과 동일하다", () => {
    const schedules = [
      schedule({ id: "a", date: "2026-01-05", hours: 10, bonusHours: 2 }),
      schedule({ id: "b", date: "2026-01-19", hours: 8 }),
      schedule({ id: "c", date: "2026-02-10", hours: 12 }),
      schedule({ id: "d", date: "2026-02-11", service: "자부담", hours: 30 }),
    ];
    const c = client();

    const fromRaw = calcActiveSupportCarryover("c1", 30, c, schedules, 2026, 3);
    const synthesized = monthlyUsageToSchedules(summarizeMonthlyUsage(schedules));
    const fromSummary = calcActiveSupportCarryover("c1", 30, c, synthesized, 2026, 3);

    expect(fromSummary).toBeCloseTo(fromRaw, 5);
  });

  it("연말 자정 넘김 근무의 돌봄코치 연간 사용량이 동일하다", () => {
    // 2025-12-31 22:00 ~ 2026-01-01 08:00 — 2026년에는 자정 이후 구간만 귀속된다.
    const schedules = [
      schedule({
        id: "ny", service: "돌봄코치", date: "2025-12-31",
        startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10,
      }),
      schedule({ id: "jan", service: "돌봄코치", date: "2026-01-10", hours: 5 }),
    ];

    const fromRaw = calcCareCoachAnnualStats("c1", 100, schedules, [], 2026);
    const synthesized = monthlyUsageToSchedules(summarizeMonthlyUsage(schedules));
    const fromSummary = calcCareCoachAnnualStats("c1", 100, synthesized, [], 2026);

    expect(fromSummary.usedSoFar).toBeCloseTo(fromRaw.usedSoFar, 5);
    // 전년도 12/31 시작분(2h)은 빠지고 1/1 이후 8h + 1월 5h만 잡힌다.
    expect(fromSummary.usedSoFar).toBeCloseTo(13, 5);
  });
});

describe("filterMonthlyUsageBefore", () => {
  it("대상 월 이후(포함) 항목을 잘라낸다", () => {
    const entries = summarizeMonthlyUsage([
      schedule({ id: "a", date: "2026-01-05", hours: 1 }),
      schedule({ id: "b", date: "2026-03-05", hours: 1 }),
      schedule({ id: "c", date: "2026-04-05", hours: 1 }),
    ]);

    expect(filterMonthlyUsageBefore(entries, 2026, 3).map((e) => e.month)).toEqual(["2026-01"]);
  });
});
