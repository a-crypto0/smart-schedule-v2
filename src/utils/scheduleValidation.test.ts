import { describe, expect, it } from "vitest";
import {
  checkCareCoachAnnual,
  checkDailyLimit,
  checkScheduleOverlaps,
  checkSeniorSessionSoftLimit,
  houseCoachShiftToWorkerSlot,
  validateSchedule,
  type ScheduleForValidation,
} from "./scheduleValidation";

function slot(over: Partial<ScheduleForValidation> = {}): ScheduleForValidation {
  return {
    date: "2026-07-11",
    startTime: "09:00",
    endTime: "12:00",
    isOvernightEnd: false,
    workerId: "w1",
    clientId: "c1",
    service: "활동지원",
    hours: 3,
    ...over,
  };
}

describe("checkScheduleOverlaps", () => {
  it("flags worker overlap and reports kind=worker", () => {
    const candidate = slot({ id: undefined });
    const existing = [slot({ id: "s1", clientId: "cX", startTime: "10:00", endTime: "13:00" })];
    const result = checkScheduleOverlaps(candidate, existing);
    expect(result.hasOverlap).toBe(true);
    expect(result.kind).toBe("worker");
  });

  it("flags client overlap when the same client has a conflicting non-allowed service", () => {
    const candidate = slot({ id: undefined, workerId: "wX", service: "활동지원" });
    const existing = [slot({ id: "s1", workerId: "wY", clientId: "c1", service: "활동지원", startTime: "10:00", endTime: "13:00" })];
    const result = checkScheduleOverlaps(candidate, existing);
    expect(result.hasOverlap).toBe(true);
    expect(result.kind).toBe("client");
  });

  it("excludes self (same id) so editing in place is not a conflict", () => {
    const candidate = slot({ id: "s1" });
    const existing = [slot({ id: "s1", startTime: "09:00", endTime: "12:00" })];
    expect(checkScheduleOverlaps(candidate, existing).hasOverlap).toBe(false);
  });

  it("includes extraWorkerSlots (e.g. house-coach shifts) in worker overlap — server behavior", () => {
    const candidate = slot({ id: undefined });
    const coachShift = slot({ id: "hc1", clientId: "cCoach", service: "돌봄코치", startTime: "10:00", endTime: "14:00" });
    const withoutExtra = checkScheduleOverlaps(candidate, []);
    const withExtra = checkScheduleOverlaps(candidate, [], [coachShift]);
    expect(withoutExtra.hasOverlap).toBe(false);
    expect(withExtra.hasOverlap).toBe(true);
    expect(withExtra.kind).toBe("worker");
  });
});

describe("houseCoachShiftToWorkerSlot", () => {
  it("maps coachId to workerId with a sentinel client and coach: id prefix", () => {
    const slot = houseCoachShiftToWorkerSlot({
      id: "hc1", date: "2026-07-11", startTime: "20:00", endTime: "09:00",
      isOvernightEnd: true, coachId: "person1",
    });
    expect(slot.workerId).toBe("person1");
    expect(slot.clientId).toBe("house-coach");
    expect(slot.id).toBe("coach:hc1");
    expect(slot.isOvernightEnd).toBe(true);
  });

  it("leaves id undefined when the shift has no id", () => {
    const slot = houseCoachShiftToWorkerSlot({
      date: "2026-07-11", startTime: "20:00", endTime: "09:00", coachId: "person1",
    });
    expect(slot.id).toBeUndefined();
  });
});

describe("checkDailyLimit", () => {
  // 시니어는 일일 3시간 하드 한도(getDailyLimitHours/isDailyLimitHard).
  it("returns not-exceeded for services without a daily limit (자부담)", () => {
    const r = checkDailyLimit(slot({ service: "자부담" }), 3, []);
    expect(r.exceeded).toBe(false);
    expect(r.limitHours).toBeUndefined();
  });

  it("sums same worker+date+service existing hours and flags hard exceed for 시니어", () => {
    const candidate = slot({ service: "시니어", hours: undefined, id: undefined });
    const existing = [slot({ id: "s1", service: "시니어", hours: 2 })];
    const r = checkDailyLimit(candidate, 2, existing);
    expect(r.currentHours).toBe(2);
    expect(r.exceeded).toBe(true);
    expect(r.hard).toBe(true);
  });

  it("excludes self by id when editing", () => {
    const candidate = slot({ service: "시니어", id: "s1" });
    const existing = [slot({ id: "s1", service: "시니어", hours: 2 })];
    const r = checkDailyLimit(candidate, 2, existing);
    expect(r.currentHours).toBe(0);
    expect(r.exceeded).toBe(false);
  });
});

describe("checkCareCoachAnnual", () => {
  it("is a no-op for non-돌봄코치 services", () => {
    const r = checkCareCoachAnnual(slot({ service: "활동지원" }), 100, { annualLimit: 240, usedHours: 200 });
    expect(r.exceeded).toBe(false);
  });

  it("flags exceed when used + new crosses the annual limit", () => {
    const candidate = slot({ service: "돌봄코치" });
    const r = checkCareCoachAnnual(candidate, 50, { annualLimit: 240, usedHours: 200 });
    expect(r.exceeded).toBe(true);
    expect(r.remainingHours).toBe(40);
  });

  it("allows when it lands exactly on the limit", () => {
    const candidate = slot({ service: "돌봄코치" });
    const r = checkCareCoachAnnual(candidate, 40, { annualLimit: 240, usedHours: 200 });
    expect(r.exceeded).toBe(false);
  });
});

describe("checkSeniorSessionSoftLimit", () => {
  it("is a no-op for non-시니어 services", () => {
    expect(checkSeniorSessionSoftLimit(slot({ service: "활동지원" }), { sessionCount: 99, sessionLimit: 20 }).exceeded).toBe(false);
  });

  it("warns at or above the session limit", () => {
    const candidate = slot({ service: "시니어" });
    expect(checkSeniorSessionSoftLimit(candidate, { sessionCount: 20, sessionLimit: 20 }).exceeded).toBe(true);
    expect(checkSeniorSessionSoftLimit(candidate, { sessionCount: 19, sessionLimit: 20 }).exceeded).toBe(false);
  });
});

describe("validateSchedule (composed)", () => {
  it("returns ok with no warnings for a clean create", () => {
    const r = validateSchedule({ candidate: slot({ id: undefined }), effectiveHours: 3, existing: [] });
    expect(r.ok).toBe(true);
    expect(r.warnings).toHaveLength(0);
  });

  it("short-circuits on overlap with a schedule-overlap hard error", () => {
    const candidate = slot({ id: undefined });
    const existing = [slot({ id: "s1", clientId: "cX", startTime: "10:00", endTime: "13:00" })];
    const r = validateSchedule({ candidate, effectiveHours: 3, existing });
    expect(r.ok).toBe(false);
    expect(r.hardError?.code).toBe("schedule-overlap");
  });

  it("returns daily-limit-exceeded hard error for 시니어 over 3h", () => {
    const candidate = slot({ service: "시니어", workerId: "wSolo", clientId: "cSolo", id: undefined });
    const existing = [slot({ id: "s1", service: "시니어", workerId: "wSolo", clientId: "cSolo", hours: 2, startTime: "06:00", endTime: "08:00" })];
    const r = validateSchedule({ candidate, effectiveHours: 2, existing });
    expect(r.ok).toBe(false);
    expect(r.hardError?.code).toBe("daily-limit-exceeded");
  });

  it("collects a senior-session soft warning while staying ok", () => {
    const candidate = slot({ service: "시니어", workerId: "wSolo", clientId: "cSolo", id: undefined });
    const r = validateSchedule({
      candidate,
      effectiveHours: 1,
      existing: [],
      senior: { sessionCount: 25, sessionLimit: 20 },
    });
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("senior-session-warning");
  });

  it("enforces care-coach annual only when careCoach input is provided", () => {
    const candidate = slot({ service: "돌봄코치", workerId: "wSolo", clientId: "cSolo", id: undefined });
    const withoutInput = validateSchedule({ candidate, effectiveHours: 50, existing: [] });
    expect(withoutInput.ok).toBe(true);
    const withInput = validateSchedule({
      candidate,
      effectiveHours: 50,
      existing: [],
      careCoach: { annualLimit: 240, usedHours: 200 },
    });
    expect(withInput.ok).toBe(false);
    expect(withInput.hardError?.code).toBe("annual-limit-exceeded");
  });
});
