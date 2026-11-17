// src/server/schedules/scheduleRequestGuards.test.ts
import { describe, expect, it } from "vitest";
import {
  MAX_SCHEDULE_BATCH_SIZE,
  MAX_SCHEDULE_TRANSACTION_WRITES,
} from "@/domain/schedule/scheduleMutation";
import {
  assertScheduleBatchDateSpan,
  assertScheduleBatchSize,
  assertScheduleTransactionWrites,
  isSchedulableClient,
} from "@/server/schedules/scheduleRequestGuards";

describe("schedule request guards", () => {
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
});

describe("assertScheduleTransactionWrites — Firestore 커밋 상한", () => {
  it("상한 이하는 통과하고 초과는 전용 코드로 거부한다", () => {
    expect(() => assertScheduleTransactionWrites(MAX_SCHEDULE_TRANSACTION_WRITES)).not.toThrow();
    expect(() => assertScheduleTransactionWrites(MAX_SCHEDULE_TRANSACTION_WRITES + 1))
      .toThrow("schedule-batch-writes-exceeded");
  });

  it("최대 배치의 기본 쓰기(문서+감사로그+락+캐시 버전)는 검사를 통과한다", () => {
    const baseWrites = MAX_SCHEDULE_BATCH_SIZE * 2 + 46 + 3;
    expect(() => assertScheduleTransactionWrites(baseWrites)).not.toThrow();
  });
});
