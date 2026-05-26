import { describe, expect, it } from "vitest";
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "./overlap";

const overnightSlot: TimeSlot = {
  id: "schedule-overnight",
  date: "2026-06-01",
  startTime: "22:00",
  endTime: "06:00",
  isOvernightEnd: true,
  workerId: "worker-1",
  clientId: "client-1",
  service: "활동지원",
};

const nextMorningSlot: TimeSlot = {
  date: "2026-06-02",
  startTime: "05:00",
  endTime: "07:00",
  workerId: "worker-1",
  clientId: "client-1",
  service: "활동지원",
};

describe("overnight overlaps", () => {
  it("blocks a worker shift that intersects the prior overnight shift", () => {
    expect(checkWorkerOverlap(nextMorningSlot, [overnightSlot]).hasOverlap).toBe(true);
  });

  it("blocks a client shift that intersects the prior overnight shift", () => {
    expect(checkClientOverlap(nextMorningSlot, [overnightSlot]).hasOverlap).toBe(true);
  });
});
