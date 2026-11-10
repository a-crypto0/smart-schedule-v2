import { describe, expect, it } from "vitest";
import {
  assertScheduleBatchDateSpan,
  assertScheduleBatchSize,
  assertScheduleTransactionWrites,
  MAX_SCHEDULE_BATCH_SIZE,
  MAX_SCHEDULE_TRANSACTION_WRITES,
  calcCareCoachUsedHoursForYear,
  consumeScheduleMutationRateLimit,
  getScheduleMutationErrorStatus,
  isSchedulableClient,
  isValidDateString,
  isValidEntityId,
  isValidFirestoreDocumentId,
  MAX_ENTITY_ID_LENGTH,
  isValidTimeString,
  resolveCareCoachAnnualLimit,
  scheduleAttributedYears,
} from "@/domain/schedule/scheduleMutation";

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

  it("조회 id는 문서 id 규칙에 길이 상한과 `.`/`..`를 더해 거른다(B5-006)", () => {
    expect(isValidEntityId("Xy12abCD34efGH56ijKL")).toBe(true); // 자동 id(20자)
    expect(isValidEntityId("u".repeat(MAX_ENTITY_ID_LENGTH))).toBe(true); // Auth uid 상한
    expect(isValidEntityId("u".repeat(MAX_ENTITY_ID_LENGTH + 1))).toBe(false);
    expect(isValidEntityId("x".repeat(2000))).toBe(false);
    for (const bad of ["a/b", "a/b/c", ".", "..", "__name__", ""]) expect(isValidEntityId(bad)).toBe(false);
  });

  it("checks annual usage from the full post-mutation schedule state", () => {
    const base = { date: "2026-06-01", startTime: "09:00", endTime: "18:00", isOvernightEnd: false };
    expect(calcCareCoachUsedHoursForYear("c1", "2026", [
      { ...base, clientId: "c1", service: "돌봄코치", hours: 150 },
      { ...base, clientId: "c1", service: "돌봄코치", hours: 150 },
      { ...base, clientId: "c2", service: "돌봄코치", hours: 10 },
    ])).toBe(300);
  });

  it("splits a year-end overnight shift across both annual limits", () => {
    const shift = {
      clientId: "c1", service: "돌봄코치", date: "2026-12-31",
      startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 7.5,
    };
    expect(scheduleAttributedYears(shift)).toEqual(["2026", "2027"]);
    expect(calcCareCoachUsedHoursForYear("c1", "2026", [shift])).toBeCloseTo(1.88, 2);
    expect(calcCareCoachUsedHoursForYear("c1", "2027", [shift])).toBeCloseTo(5.62, 2);
  });

  it("rejects malformed care coach annual limits instead of bypassing the cap", () => {
    expect(resolveCareCoachAnnualLimit({})).toBe(240);
    expect(resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: 300 })).toBe(300);
    expect(() => resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: "unlimited" })).toThrow("invalid-client-limit");
    expect(() => resolveCareCoachAnnualLimit({ 돌봄코치AnnualLimit: -1 })).toThrow("invalid-client-limit");
  });

  it("rejects empty, oversized, or overly wide schedule batches", () => {
    expect(() => assertScheduleBatchSize(1)).not.toThrow();
    expect(() => assertScheduleBatchSize(MAX_SCHEDULE_BATCH_SIZE)).not.toThrow();
    expect(() => assertScheduleBatchSize(0)).toThrow("invalid-schedule-batch-size");
    expect(() => assertScheduleBatchSize(MAX_SCHEDULE_BATCH_SIZE + 1)).toThrow("invalid-schedule-batch-size");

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
    expect(getScheduleMutationErrorStatus("invalid-token")).toBe(401);
    expect(getScheduleMutationErrorStatus("invalid-schedule-input")).toBe(400);
    expect(getScheduleMutationErrorStatus("schedule-overlap")).toBe(409);
    // 근무 저장도 임시 비밀번호 계정은 403이다(공용 매핑과 같은 계약, B5-005) — 500이면 서버 오류로 보인다.
    expect(getScheduleMutationErrorStatus("must-change-password")).toBe(403);
  });
});

describe("assertScheduleTransactionWrites — Firestore 커밋 상한", () => {
  it("상한 이하는 통과하고 초과는 전용 코드로 거부한다", () => {
    expect(() => assertScheduleTransactionWrites(MAX_SCHEDULE_TRANSACTION_WRITES)).not.toThrow();
    expect(() => assertScheduleTransactionWrites(MAX_SCHEDULE_TRANSACTION_WRITES + 1))
      .toThrow("schedule-batch-writes-exceeded");
  });

  it("최대 배치가 기본 쓰기(문서+감사로그)만으로 상한을 넘지 않는다", () => {
    // 항목당 2 writes + 날짜 락 최대 46 + 캐시 버전 최대 3.
    // 여기서 여유가 남아야 형제 가산 재배분(건당 2)이 들어갈 자리가 생긴다.
    const baseWrites = MAX_SCHEDULE_BATCH_SIZE * 2 + 46 + 3;
    expect(baseWrites).toBeLessThanOrEqual(MAX_SCHEDULE_TRANSACTION_WRITES);
    expect(() => assertScheduleTransactionWrites(baseWrites)).not.toThrow();
  });

  it("429가 아니라 409로 매핑된다 (한도 초과 계열)", () => {
    expect(getScheduleMutationErrorStatus("schedule-batch-writes-exceeded")).toBe(409);
  });
});
