// src/domain/schedule/scheduleMutation.test.ts
import { describe, expect, it } from "vitest";
import {
  MAX_SCHEDULE_BATCH_SIZE,
  MAX_SCHEDULE_TRANSACTION_WRITES,
  isConsistentTimeRange,
  isValidDateString,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";

describe("schedule mutation validation", () => {
  it("rejects normalized invalid dates and times outside clock ranges", () => {
    expect(isValidDateString("2026-02-28")).toBe(true);
    expect(isValidDateString("2026-02-31")).toBe(false);
    expect(isValidTimeString("23:59")).toBe(true);
    expect(isValidTimeString("09:99")).toBe(false);
    expect(isValidTimeString("24:00")).toBe(false);
  });

  it("익일 종료 플래그와 시각 방향이 맞아야 한다(같은 시각 24시간 근무는 거부)", () => {
    expect(isConsistentTimeRange("09:00", "18:00", false)).toBe(true);
    expect(isConsistentTimeRange("22:00", "06:00", true)).toBe(true);
    expect(isConsistentTimeRange("22:00", "06:00", false)).toBe(false);
    expect(isConsistentTimeRange("09:00", "18:00", true)).toBe(false);
    expect(isConsistentTimeRange("09:00", "09:00", false)).toBe(false);
    expect(isConsistentTimeRange("09:00", "09:00", true)).toBe(false);
  });
});

describe("근무 저장 상한 — Firestore 커밋 상한과의 관계", () => {
  it("최대 배치가 기본 쓰기(문서+감사로그)만으로 상한을 넘지 않는다", () => {
    // 항목당 2 writes + 날짜 락 최대 46 + 캐시 버전 최대 3.
    // 여기서 여유가 남아야 형제 가산 재배분(건당 2)이 들어갈 자리가 생긴다.
    const baseWrites = MAX_SCHEDULE_BATCH_SIZE * 2 + 46 + 3;
    expect(baseWrites).toBeLessThanOrEqual(MAX_SCHEDULE_TRANSACTION_WRITES);
  });
});
