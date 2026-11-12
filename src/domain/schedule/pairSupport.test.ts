// src/domain/schedule/pairSupport.test.ts
import { describe, expect, it } from "vitest";
import type { TimeSlot } from "@/domain/schedule/overlap";
import {
  findLonePairSupportIds,
  findPairSupportPartners,
  hasPairSupportPartner,
  planPairSupportSave,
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

describe("planPairSupportSave", () => {
  it("marks the unmarked partner together so the user checks only once", () => {
    const kim = shift("a", "kim");
    const plan = planPairSupportSave(shift(undefined as unknown as string, "lee", { pairSupport: true }), [kim]);
    expect(plan).toEqual({ ok: true, partnersToFlag: [kim] });
  });

  it("does not re-mark a partner that is already marked", () => {
    const plan = planPairSupportSave(shift("b", "lee", { pairSupport: true }), [shift("a", "kim", { pairSupport: true })]);
    expect(plan).toEqual({ ok: true, partnersToFlag: [] });
  });

  it("refuses a third person at the same instant", () => {
    const plan = planPairSupportSave(shift("c", "park", { pairSupport: true }), [
      shift("a", "kim", { pairSupport: true }),
      shift("b", "lee"),
    ]);
    expect(plan.ok).toBe(false);
  });

  it("still refuses a non-pairable overlap (방문요양)", () => {
    const plan = planPairSupportSave(shift("b", "lee", { pairSupport: true }), [shift("a", "kim", { service: "방문요양" })]);
    expect(plan.ok).toBe(false);
  });

  it("has nothing to plan when the box is not checked", () => {
    expect(planPairSupportSave(shift("b", "lee"), [shift("a", "kim")])).toEqual({ ok: true, partnersToFlag: [] });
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

describe("carryPairSupport", () => {
  it("re-sends the flag only when the next service allows pair support", async () => {
    const { carryPairSupport } = await import("@/domain/schedule/pairSupport");
    expect(carryPairSupport({ pairSupport: true }, "자부담")).toEqual({ pairSupport: true });
    expect(carryPairSupport({ pairSupport: true }, "방문요양")).toEqual({});
    expect(carryPairSupport({}, "활동지원")).toEqual({});
  });
});
