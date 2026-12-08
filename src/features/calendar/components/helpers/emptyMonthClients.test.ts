// src/features/calendar/components/helpers/emptyMonthClients.test.ts
import { describe, expect, it } from "vitest";
import { clientsWithoutSchedules, emptyMonthNoticeClients, PARTIAL_EMPTY_NOTICE_MAX_CLIENTS } from "@/features/calendar/components/helpers/emptyMonthClients";

const shift = (clientId: string, date: string, isPublicHolidaySession = false) => ({ clientId, date, isPublicHolidaySession });

describe("clientsWithoutSchedules", () => {
  it("이달 근무가 한 건도 없는 대상자만 고른 순서대로 낸다", () => {
    const schedules = [shift("c1", "2026-10-03"), shift("c3", "2026-10-20")];
    expect(clientsWithoutSchedules(["c3", "c2", "c1", "c4"], schedules, "2026-10-")).toEqual(["c2", "c4"]);
  });

  it("다른 달 근무는 이달 근무로 치지 않는다", () => {
    expect(clientsWithoutSchedules(["c1"], [shift("c1", "2026-09-30")], "2026-10-")).toEqual(["c1"]);
  });

  it("공휴일 자동 카운트만 있으면 근무가 없는 것으로 본다", () => {
    expect(clientsWithoutSchedules(["c1"], [shift("c1", "2026-10-03", true)], "2026-10-")).toEqual(["c1"]);
  });

  it("아무도 고르지 않았으면 비어 있다", () => {
    expect(clientsWithoutSchedules([], [], "2026-10-")).toEqual([]);
  });
});

describe("emptyMonthNoticeClients", () => {
  const ids = (count: number) => Array.from({ length: count }, (_, index) => `c${index}`);

  it("고른 대상자가 전부 비었으면 인원과 무관하게 알린다(새 달)", () => {
    expect(emptyMonthNoticeClients(ids(40), [], "2026-10-")).toHaveLength(40);
  });

  it("담당 규모 이하로 골랐으면 일부만 비어도 알린다", () => {
    const selected = ids(PARTIAL_EMPTY_NOTICE_MAX_CLIENTS);
    expect(emptyMonthNoticeClients(selected, [shift("c0", "2026-10-02")], "2026-10-")).toHaveLength(PARTIAL_EMPTY_NOTICE_MAX_CLIENTS - 1);
  });

  it("전체 대상자처럼 많이 골랐을 때 일부만 비었으면 알리지 않는다", () => {
    const selected = ids(PARTIAL_EMPTY_NOTICE_MAX_CLIENTS + 1);
    expect(emptyMonthNoticeClients(selected, [shift("c0", "2026-10-02")], "2026-10-")).toEqual([]);
  });
});
