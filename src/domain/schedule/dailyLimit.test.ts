// src/domain/schedule/dailyLimit.test.ts
// 일일 한도 합산 축(workCalculation.test.ts에서 옮겼다 — B1-004)과 넘는지 판정(`findDailyLimitExcess` — 저장 판정·일괄 경로 공용).
import { describe, expect, it } from "vitest";
import { findDailyLimitExcess, matchesDailyLimitScope } from "@/domain/schedule/dailyLimit";

describe("matchesDailyLimitScope", () => {
  const base = { date: "2026-06-10", service: "활동지원", workerId: "worker-1", clientId: "client-1" };

  it("방문형은 근무자 축으로 합산한다", () => {
    expect(matchesDailyLimitScope(base, { ...base, clientId: "client-2" })).toBe(true);
    expect(matchesDailyLimitScope(base, { ...base, workerId: "worker-2" })).toBe(false);
  });

  it("기관형(데이케어·주간활동)은 대상자 축으로 합산한다", () => {
    // 같은 인력이 동시에 담당하는 다른 이용자의 시간은 더하지 않는다
    const dayCare = { ...base, service: "데이케어" };
    expect(matchesDailyLimitScope(dayCare, { ...dayCare, clientId: "client-2" })).toBe(false);
    expect(matchesDailyLimitScope(dayCare, { ...dayCare, workerId: "worker-2" })).toBe(true);

    const dayActivity = { ...base, service: "주간활동" };
    expect(matchesDailyLimitScope(dayActivity, { ...dayActivity, clientId: "client-2" })).toBe(false);
    expect(matchesDailyLimitScope(dayActivity, { ...dayActivity, workerId: "worker-2" })).toBe(true);
  });

  it("날짜·서비스가 다르면 어느 축이든 합산 대상이 아니다", () => {
    expect(matchesDailyLimitScope(base, { ...base, date: "2026-06-11" })).toBe(false);
    expect(matchesDailyLimitScope(base, { ...base, service: "자부담" })).toBe(false);
  });
});

describe("findDailyLimitExcess", () => {
  const senior = { date: "2026-06-10", service: "시니어", workerId: "worker-1", clientId: "client-1" };
  const peer = (over: Partial<typeof senior> & { hours?: number }) => ({ ...senior, id: "p1", hours: 2, ...over });

  it("시니어(하드 3시간)를 넘으면 세부와 함께 hard로 알린다 — 같은 값이면 넘지 않는다", () => {
    expect(findDailyLimitExcess(senior, 2, [peer({ clientId: "client-2" })]))
      .toEqual({ limitHours: 3, usedHours: 2, addedHours: 2, hard: true });
    expect(findDailyLimitExcess(senior, 1, [peer({ clientId: "client-2" })])).toBeNull();
  });

  it("소프트 한도(활동지원 12시간)는 hard가 아니다", () => {
    const activity = { ...senior, service: "활동지원" };
    expect(findDailyLimitExcess(activity, 3, [peer({ service: "활동지원", hours: 10 })]))
      .toEqual({ limitHours: 12, usedHours: 10, addedHours: 3, hard: false });
  });

  it("공백(미배정)은 건너뛴다 — 서버 저장 판정과 같다(지난달 복사 사전 검사는 예전에 막았다, A5-003)", () => {
    const vacant = { ...senior, workerId: "vacant" };
    expect(findDailyLimitExcess(vacant, 2, [peer({ workerId: "vacant", clientId: "client-2" })])).toBeNull();
  });

  it("기관 서비스는 대상자 축으로 센다 — 같은 인력의 다른 이용자 시간은 더하지 않는다", () => {
    const dayCare = { ...senior, service: "데이케어" };
    expect(findDailyLimitExcess(dayCare, 4, [peer({ service: "데이케어", clientId: "client-2", hours: 8 })])).toBeNull();
    expect(findDailyLimitExcess(dayCare, 4, [peer({ service: "데이케어", workerId: "worker-2", hours: 8 })]))
      .toMatchObject({ limitHours: 8, usedHours: 8, hard: false });
  });

  it("한도가 없는 서비스는 판정하지 않는다", () => {
    expect(findDailyLimitExcess({ ...senior, service: "돌봄코치" }, 30, [])).toBeNull();
  });
});
