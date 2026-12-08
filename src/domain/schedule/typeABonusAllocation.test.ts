// src/domain/schedule/typeABonusAllocation.test.ts
import { describe, expect, it } from "vitest";
import { typeAUnitGroupKeys, diffTypeASiblingBonusHours } from "./typeABonusAllocation";
import type { Schedule } from "@/types";

function makeSchedule(over: Partial<Schedule> & Pick<Schedule, "id">): Schedule {
  return {
    date: "2026-07-11",
    clientId: "c1",
    clientName: "대상자",
    service: "활동지원",
    workerId: "w1",
    workerName: "인력",
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdBy: "u",
    updatedBy: "u",
    createdAt: "t",
    updatedAt: "t",
    ...over,
  };
}

describe("typeAUnitGroupKeys", () => {
  it("returns a single start-day group for a normal shift", () => {
    expect(typeAUnitGroupKeys({ workerId: "w1", date: "2026-07-11" })).toEqual(["w1|2026-07-11"]);
  });

  it("returns a single group for an overnight shift without split", () => {
    expect(typeAUnitGroupKeys({ workerId: "w1", date: "2026-07-11", isOvernightEnd: true }))
      .toEqual(["w1|2026-07-11"]);
  });

  it("spans start-day and next-day groups for a split overnight shift", () => {
    expect(typeAUnitGroupKeys({
      workerId: "w1", date: "2026-07-11", isOvernightEnd: true, splitBonusAtMidnight: true,
    })).toEqual(["w1|2026-07-11", "w1|2026-07-12"]);
  });

  it("does not add the next-day group when split is set but shift is not overnight", () => {
    expect(typeAUnitGroupKeys({
      workerId: "w1", date: "2026-07-11", isOvernightEnd: false, splitBonusAtMidnight: true,
    })).toEqual(["w1|2026-07-11"]);
  });
});

describe("diffTypeASiblingBonusHours", () => {
  it("reports members whose bonusHours changed (minutes -> hours)", () => {
    const members = [
      makeSchedule({ id: "a", bonusHours: 1 }),
      makeSchedule({ id: "b", bonusHours: 2 }),
    ];
    const allocation = new Map([["a", 90], ["b", 120]]); // a: 1.5h, b: 2h (unchanged)
    const result = diffTypeASiblingBonusHours(members, allocation, new Set());
    expect(result).toEqual([{ schedule: members[0], bonusHours: 1.5 }]);
  });

  it("treats a missing allocation as zero and reports the drop", () => {
    const members = [makeSchedule({ id: "a", bonusHours: 1 })];
    const result = diffTypeASiblingBonusHours(members, new Map(), new Set());
    expect(result).toEqual([{ schedule: members[0], bonusHours: 0 }]);
  });

  it("skips members in the skip set", () => {
    const members = [makeSchedule({ id: "a", bonusHours: 1 })];
    const allocation = new Map([["a", 0]]);
    expect(diffTypeASiblingBonusHours(members, allocation, new Set(["a"]))).toEqual([]);
  });

  it("ignores negligible floating-point differences", () => {
    const members = [makeSchedule({ id: "a", bonusHours: 1 })];
    const allocation = new Map([["a", 60]]); // exactly 1h
    expect(diffTypeASiblingBonusHours(members, allocation, new Set())).toEqual([]);
  });
});
