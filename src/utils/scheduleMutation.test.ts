import { describe, expect, it } from "vitest";
import {
  assertScheduleBatchDateSpan,
  assertScheduleBatchSize,
  calcCareCoachUsedHours,
  collectScheduleLockIds,
  consumeScheduleMutationRateLimit,
  getScheduleMutationErrorStatus,
  isSchedulableClient,
  isValidDateString,
  isValidFirestoreDocumentId,
  isValidTimeString,
  occupiedDates,
  resolveCareCoachAnnualLimit,
} from "./scheduleMutation";

describe("occupiedDates / collectScheduleLockIds", () => {
  it("occupies start date only, or start + next day for overnight", () => {
    expect(occupiedDates({ date: "2026-07-11" })).toEqual(["2026-07-11"]);
    expect(occupiedDates({ date: "2026-07-11", isOvernightEnd: true })).toEqual(["2026-07-11", "2026-07-12"]);
  });

  it("builds date locks for every occupied date and annual locks for 돌봄코치", () => {
    const ids = collectScheduleLockIds(
      [
        { date: "2026-07-11", service: "활동지원", clientId: "c1" },
        { date: "2026-07-11", isOvernightEnd: true, service: "돌봄코치", clientId: "c2" },
      ],
      { includeAnnual: true },
    );
    expect(ids).toEqual(new Set([
      "date-2026-07-11",
      "date-2026-07-12",
      "annual-2026-c2",
    ]));
  });

  it("omits annual locks when includeAnnual is false (pre-edit docs)", () => {
    const ids = collectScheduleLockIds(
      [{ date: "2026-07-11", service: "돌봄코치", clientId: "c2" }],
      { includeAnnual: false },
    );
    expect(ids).toEqual(new Set(["date-2026-07-11"]));
  });
});

describe("schedule mutation validation", () => {
  it("rejects normalized invalid dates and times outside clock ranges", () => {
    expect(isValidDateString("2026-02-28")).toBe(true);
    expect(isValidDateString("2026-02-31")).toBe(false);
    expect(isValidTimeString("23:59")).toBe(true);
    expect(isValidTimeString("09:99")).toBe(false);
    expect(isValidTimeString("24:00")).toBe(false);
  });

  it("allows schedule mutation targets only while the client remains active", () => {
    const client = {
      id: "c1",
      name: "Client",
      assignedStaffIds: [],
      isActive: true,
      createdAt: "2026-05-25T00:00:00.000Z",
    };
    expect(isSchedulableClient(client)).toBe(true);
    expect(isSchedulableClient({ ...client, isActive: false })).toBe(false);
    expect(isSchedulableClient(undefined)).toBe(false);
  });

  it("rejects Firestore-reserved or path-like document IDs from API inputs", () => {
    expect(isValidFirestoreDocumentId("client-1")).toBe(true);
    expect(isValidFirestoreDocumentId("__reserved__")).toBe(false);
    expect(isValidFirestoreDocumentId("client/child")).toBe(false);
    expect(isValidFirestoreDocumentId("")).toBe(false);
  });

  it("checks annual usage from the full post-mutation schedule state", () => {
    expect(calcCareCoachUsedHours("c1", [
      { clientId: "c1", service: "돌봄코치", hours: 150 },
      { clientId: "c1", service: "돌봄코치", hours: 150 },
      { clientId: "c2", service: "돌봄코치", hours: 10 },
    ])).toBe(300);
  });

  it("rejects malformed care coach annual limits instead of bypassing the cap", () => {
    expect(resolveCareCoachAnnualLimit({})).toBe(240);
    expect(resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: 300 })).toBe(300);
    expect(() => resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: "unlimited" })).toThrow("invalid-client-limit");
    expect(() => resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: -1 })).toThrow("invalid-client-limit");
  });

  it("rejects empty, oversized, or overly wide schedule batches", () => {
    expect(() => assertScheduleBatchSize(1)).not.toThrow();
    expect(() => assertScheduleBatchSize(200)).not.toThrow();
    expect(() => assertScheduleBatchSize(0)).toThrow("invalid-schedule-batch-size");
    expect(() => assertScheduleBatchSize(201)).toThrow("invalid-schedule-batch-size");

    expect(() => assertScheduleBatchDateSpan([
      { date: "2026-06-01" },
      { date: "2026-06-30", isOvernightEnd: true },
    ])).not.toThrow();
    expect(() => assertScheduleBatchDateSpan([
      { date: "2026-01-01" },
      { date: "2026-03-20" },
    ])).toThrow("invalid-schedule-batch-span");
  });

  it("tracks schedule mutation rate limits in a rolling window", () => {
    const now = "2026-06-05T03:00:00.000Z";
    expect(consumeScheduleMutationRateLimit(undefined, now, { maxAttempts: 2 })).toEqual({
      windowStartAt: now,
      attempts: 1,
    });
    expect(consumeScheduleMutationRateLimit(
      { windowStartAt: now, attempts: 1 },
      "2026-06-05T03:00:30.000Z",
      { maxAttempts: 2 },
    )).toEqual({
      windowStartAt: now,
      attempts: 2,
    });
    expect(() => consumeScheduleMutationRateLimit(
      { windowStartAt: now, attempts: 2 },
      "2026-06-05T03:00:40.000Z",
      { maxAttempts: 2 },
    )).toThrow("schedule-rate-limit-exceeded");
    expect(consumeScheduleMutationRateLimit(
      { windowStartAt: now, attempts: 2 },
      "2026-06-05T03:01:01.000Z",
      { maxAttempts: 2 },
    )).toEqual({
      windowStartAt: "2026-06-05T03:01:01.000Z",
      attempts: 1,
    });
  });

  it("maps schedule mutation rate limit failures to HTTP 429", () => {
    expect(getScheduleMutationErrorStatus("schedule-rate-limit-exceeded")).toBe(429);
    expect(getScheduleMutationErrorStatus("invalid-schedule-input")).toBe(400);
    expect(getScheduleMutationErrorStatus("schedule-overlap")).toBe(409);
  });
});
