// src/domain/schedule/monthlyUsage.test.ts
import { describe, it, expect } from "vitest";
import {
  filterMonthlyUsageBefore,
  monthlyUsageFetchRange,
  monthlyUsageSourceMonthKeys,
  monthlyUsageToSchedules,
  mergeAnnualUsageContext,
  replaceClientsInMonthlyUsage,
  summarizeMonthlyUsage,
} from "./monthlyUsage";
import { calcActiveSupportCarryover } from "@/domain/client/carryover";
import { calcCareCoachAnnualStats } from "@/domain/schedule/careCoachLimit";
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
  activitySupportCarryoverStartMonth: 1,
  activitySupportInitialCarryover: 0,
  ...over,
} as Client);

describe("summarizeMonthlyUsage", () => {
  it("연간 판정은 요약에 포함된 전월 근무를 제외하고 전월 야간의 당월 몫은 남긴다", () => {
    const history = monthlyUsageToSchedules([{ clientId: "c1", service: "돌봄코치", month: "2026-08", hours: 235, bonusHours: 0 }]);
    const context = mergeAnnualUsageContext(history, [
      schedule({ id: "day", service: "돌봄코치", date: "2026-08-31", hours: 3.5 }),
      schedule({ id: "night", service: "돌봄코치", date: "2026-08-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true, hours: 3.5 }),
      schedule({ id: "current", service: "돌봄코치", date: "2026-09-02", hours: 3.5 }),
    ]);
    expect(calcCareCoachAnnualStats("c1", 240, context, [], 2026).usedSoFar).toBe(240.25);
  });

  it("연간 판정은 과거 원본과 같은 id인 경계 근무도 중복하지 않는다", () => {
    const raw = schedule({ id: "same", service: "돌봄코치", date: "2026-08-31", hours: 3 });
    const context = mergeAnnualUsageContext([raw], [raw, schedule({ id: "current", service: "돌봄코치", date: "2026-09-02", hours: 3 })]);
    expect(calcCareCoachAnnualStats("c1", 240, context, [], 2026).usedSoFar).toBe(6);
  });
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

describe("월별 분할 조립 = 창 전체 한 번 계산 (reportCache 월 단위 캐시의 안전망)", () => {
  // 서버 캐시가 monthlyUsage를 연 1건에서 월 13건으로 쪼갰다. 쪼갠 결과를 이어 붙인 값이
  // 창 전체를 한 번에 계산한 값과 **완전히 같아야** 이월·연간 한도 숫자가 바뀌지 않는다.
  const WINDOW_START = "2025-12-01";
  const MONTHS: Array<{ key: string; year: number; month: number }> = [
    { key: "2025-12", year: 2025, month: 12 },
    ...Array.from({ length: 12 }, (_, index) => ({
      key: `2026-${String(index + 1).padStart(2, "0")}`, year: 2026, month: index + 1,
    })),
  ];

  /** reportCache.computeMonthlyUsageForMonth와 같은 규칙으로 월별 계산 후 이어 붙인다. */
  function assembleByMonth(all: Schedule[], holidaySet: Set<string>) {
    return MONTHS.flatMap(({ key, year, month }) => {
      const { from, to } = monthlyUsageFetchRange(year, month, WINDOW_START);
      const slice = all.filter((s) => s.date >= from && s.date <= to);
      return summarizeMonthlyUsage(slice, holidaySet).filter((entry) => entry.month === key);
    });
  }

  function assembleWholeWindow(all: Schedule[], holidaySet: Set<string>) {
    const windowed = all.filter((s) => s.date >= WINDOW_START && s.date <= "2026-12-31");
    const keys = new Set(MONTHS.map((m) => m.key));
    // 창 전체 계산은 12/31 자정 넘김 때문에 창 밖(2027-01) 항목도 만든다 — 그건 소비처가 버린다.
    return summarizeMonthlyUsage(windowed, holidaySet).filter((entry) => keys.has(entry.month));
  }

  it("월 경계 자정 넘김·연말 자정 넘김을 포함해 동일한 결과를 낸다", () => {
    const holidaySet = new Set(["2026-01-01", "2026-03-01"]);
    const all = [
      // 창 시작 이전 — 두 방식 모두 읽지 않는다.
      schedule({ id: "before", date: "2025-11-30", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10 }),
      // 연말 자정 넘김 — 2025-12와 2026-01 양쪽에 나뉜다.
      schedule({ id: "ny", date: "2025-12-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10 }),
      // 월 경계 자정 넘김(1월 말 → 2월).
      schedule({ id: "janEnd", date: "2026-01-31", startTime: "21:00", endTime: "06:00", isOvernightEnd: true, hours: 9 }),
      // 월 중간 자정 넘김 — 한 달 안에서만 나뉜다.
      schedule({ id: "mid", date: "2026-03-10", startTime: "23:00", endTime: "07:00", isOvernightEnd: true, hours: 8 }),
      // 평범한 근무 여러 건 + 다른 대상자·서비스.
      schedule({ id: "p1", date: "2026-02-14", hours: 3 }),
      schedule({ id: "p2", clientId: "c2", service: "자부담", date: "2026-02-14", hours: 2, bonusHours: 1 }),
      schedule({ id: "p3", clientId: "c2", service: "돌봄코치", date: "2026-12-31", hours: 4 }),
      // 12/31 자정 넘김 — 창 밖(2027-01) 몫이 생기는 경우.
      schedule({ id: "yearEnd", date: "2026-12-31", startTime: "22:00", endTime: "08:00", isOvernightEnd: true, hours: 10 }),
    ];

    expect(assembleByMonth(all, holidaySet)).toEqual(assembleWholeWindow(all, holidaySet));
  });

  it("창의 첫 달은 창 시작 이전으로 넘어가지 않는다", () => {
    // 이 규칙이 없으면 2025-11-30 시작 근무가 새로 잡혀 이월 숫자가 달라진다.
    expect(monthlyUsageFetchRange(2025, 12, WINDOW_START).from).toBe("2025-12-01");
    // 창 중간 달은 전월 말일까지 읽는다.
    expect(monthlyUsageFetchRange(2026, 2, WINDOW_START)).toEqual({ from: "2026-01-31", to: "2026-02-28" });
  });
});

describe("replaceClientsInMonthlyUsage — 바뀐 대상자만 다시 계산 = 전체 계산 (서버 증분 재계산의 안전망)", () => {
  const before = [
    schedule({ id: "a1", clientId: "a", date: "2026-03-02", hours: 3, bonusHours: 1 }),
    schedule({ id: "a2", clientId: "a", date: "2026-03-31", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 8 }),
    schedule({ id: "b1", clientId: "b", date: "2026-03-05", service: "자부담", hours: 2, bonusHours: 0.5 }),
    schedule({ id: "c1", clientId: "c", date: "2026-02-28", startTime: "22:00", endTime: "04:00", isOvernightEnd: true, hours: 6 }),
  ];

  it("대상자 이동·추가·삭제·형제 가산 변경 뒤의 결과가 전체 재계산과 같다", () => {
    const after = [
      // a1을 b로 옮겼다(수정 전 대상자 a와 새 대상자 b가 모두 바뀐 대상자다).
      { ...before[0], clientId: "b" },
      before[1],
      // b1의 가산이 형제 재배분으로 줄었다.
      { ...before[2], bonusHours: 0 },
      before[3],
      // d가 새로 생겼다.
      schedule({ id: "d1", clientId: "d", date: "2026-03-09", hours: 4 }),
    ];
    const changed = new Set(["a", "b", "d"]);
    const cached = summarizeMonthlyUsage(before).filter((entry) => entry.month === "2026-03");
    const fresh = summarizeMonthlyUsage(after.filter((item) => changed.has(item.clientId)))
      .filter((entry) => entry.month === "2026-03");

    expect(replaceClientsInMonthlyUsage(cached, fresh, changed))
      .toEqual(summarizeMonthlyUsage(after).filter((entry) => entry.month === "2026-03"));
  });

  it("근무가 모두 사라진 대상자는 항목이 빠진다", () => {
    const cached = summarizeMonthlyUsage(before);
    const result = replaceClientsInMonthlyUsage(cached, [], new Set(["c"]));
    expect(result.some((entry) => entry.clientId === "c")).toBe(false);
    expect(result).toEqual(summarizeMonthlyUsage(before.filter((item) => item.clientId !== "c")));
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

describe("monthlyUsageSourceMonthKeys — 캐시 게이트는 조회 범위와 같아야 한다", () => {
  it("includes the previous month because month-end overnight shifts spill into this month", () => {
    // 3/31 22:00~06:00을 저장하면 schedules-2026-03만 올라간다. 4월 게이트가 자기 달만
    // 보면 그 근무의 4월 몫이 빠진 사용량이 계속 캐시된다(이월·잔여가 적게 잡힌다).
    expect(monthlyUsageSourceMonthKeys(2026, 4)).toEqual(["2026-03", "2026-04"]);
  });

  it("crosses the year boundary for January", () => {
    expect(monthlyUsageSourceMonthKeys(2026, 1)).toEqual(["2025-12", "2026-01"]);
  });

  it("is derived from the fetch range, so the two can never drift apart", () => {
    for (let month = 1; month <= 12; month += 1) {
      const { from, to } = monthlyUsageFetchRange(2026, month);
      const keys = monthlyUsageSourceMonthKeys(2026, month);
      expect(keys).toContain(from.slice(0, 7));
      expect(keys).toContain(to.slice(0, 7));
    }
  });

  it("collapses to one month when windowStart clips the lookback", () => {
    // 창의 첫 달은 windowStart 이전으로 넘어가지 않는다 — 그 달은 전월을 읽지 않으므로
    // 게이트에도 전월이 들어가면 안 된다(없는 소스 때문에 상시 미스가 된다).
    expect(monthlyUsageSourceMonthKeys(2025, 12, "2025-12-01")).toEqual(["2025-12"]);
  });
});
