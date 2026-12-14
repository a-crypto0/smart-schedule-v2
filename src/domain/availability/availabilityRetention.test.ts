// src/domain/availability/availabilityRetention.test.ts
import { describe, expect, it } from "vitest";
import { availabilityMonthExpireAt, isAvailabilityMonthExpired } from "./availabilityRetention";

describe("근무 불가 월 문서 보존 기간 — 그 달 마지막 날 + 1년(설계 D8-06)", () => {
  it("만료 시각은 1년 뒤 그 달의 다음 날 0시(한국)다", () => {
    expect(availabilityMonthExpireAt("2026-03").toISOString()).toBe("2027-03-31T15:00:00.000Z");
    expect(availabilityMonthExpireAt("2026-12").toISOString()).toBe("2027-12-31T15:00:00.000Z");
    // 윤년 2월 — 2028-02는 29일까지
    expect(availabilityMonthExpireAt("2027-02").toISOString()).toBe("2028-02-29T15:00:00.000Z");
  });

  it("다음 해 같은 달 마지막 날까지는 남고, 그다음 날 0시(한국)부터 지난 달이다", () => {
    expect(isAvailabilityMonthExpired("2025-12", new Date("2026-12-31T14:59:59Z"))).toBe(false);
    expect(isAvailabilityMonthExpired("2025-12", new Date("2026-12-31T15:00:00Z"))).toBe(true);
    expect(isAvailabilityMonthExpired("2026-12", new Date("2026-12-14T00:00:00Z"))).toBe(false);
  });
});
