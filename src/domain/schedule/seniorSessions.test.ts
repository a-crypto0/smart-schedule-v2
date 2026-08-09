// src/domain/schedule/seniorSessions.test.ts
import { describe, expect, it } from "vitest";
import { getSeniorHolidayAutoCount } from "@/domain/schedule/seniorSessions";
import type { Schedule } from "@/types";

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
