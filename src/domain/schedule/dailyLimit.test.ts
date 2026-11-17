// src/domain/schedule/dailyLimit.test.ts
// 일일 한도 합산 축 — workCalculation.test.ts에서 옮겼다(B1-004).
import { describe, expect, it } from "vitest";
import { matchesDailyLimitScope } from "@/domain/schedule/dailyLimit";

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
