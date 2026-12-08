// src/domain/schedule/pairSupport.test.ts
import { describe, expect, it } from "vitest";
import type { TimeSlot } from "@/domain/schedule/overlap";
import {
  findLonePairSupportIds,
  findPairSupportPartners,
  hasPairSupportPartner,
} from "@/domain/schedule/pairSupport";

function shift(id: string, workerId: string, overrides: Partial<TimeSlot> = {}): TimeSlot & { id: string } {
  return {
    id,
    date: "2026-11-03",
    startTime: "10:00",
    endTime: "12:00",
    workerId,
    clientId: "client-1",
    service: "활동지원",
    ...overrides,
  };
}

describe("findPairSupportPartners", () => {
  it("finds overlapping 허용 서비스 shifts of the same client, regardless of marking", () => {
    const kim = shift("a", "kim");
    const senior = shift("s", "park", { service: "시니어" });
    const otherClient = shift("o", "choi", { clientId: "client-2" });
    const later = shift("l", "jung", { startTime: "12:00", endTime: "13:00" });
    expect(findPairSupportPartners(shift("b", "lee"), [kim, senior, otherClient, later])).toEqual([kim]);
  });

  it("returns nothing for a service that cannot pair", () => {
    expect(findPairSupportPartners(shift("b", "lee", { service: "방문요양" }), [shift("a", "kim")])).toEqual([]);
  });
});

describe("hasPairSupportPartner", () => {
  it("is true only when a marked partner overlaps", () => {
    const marked = shift("a", "kim", { pairSupport: true });
    expect(hasPairSupportPartner(marked, [shift("b", "lee", { pairSupport: true })])).toBe(true);
    // 짝을 지우거나 표시 없는 근무만 남으면 "짝 없음"
    expect(hasPairSupportPartner(marked, [shift("b", "lee")])).toBe(false);
    expect(hasPairSupportPartner(marked, [])).toBe(false);
    expect(hasPairSupportPartner(shift("a", "kim"), [shift("b", "lee", { pairSupport: true })])).toBe(false);
  });
});

describe("findLonePairSupportIds", () => {
  it("lists marked shifts whose marked partner is gone", () => {
    const kim = shift("a", "kim", { pairSupport: true });
    const lee = shift("b", "lee", { pairSupport: true });
    const park = shift("c", "park", { pairSupport: true, clientId: "client-2" });
    expect([...findLonePairSupportIds([kim, lee, park])]).toEqual(["c"]);
    // 짝을 지우면 남은 쪽이 "짝 없음"
    expect([...findLonePairSupportIds([kim])]).toEqual(["a"]);
    expect(findLonePairSupportIds([shift("x", "kim")]).size).toBe(0);
  });
});
