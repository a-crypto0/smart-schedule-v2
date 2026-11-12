import { describe, expect, it } from "vitest";
import {
  buildAdjustmentChecker,
  extractAdjustmentTemplates,
  getPatternSlotsForMonth,
} from "@/domain/voucher/patternDeviation";
import type { Pattern, Schedule } from "@/types";

const pattern = (over: Partial<Pattern>): Pattern => ({
  id: "p1",
  clientId: "c1",
  clientName: "김영희",
  dayOfWeek: [1], // 월
  service: "활동지원",
  workerId: "w1",
  workerName: "박철수",
  startTime: "09:00",
  endTime: "12:00",
  skipHolidays: false,
  note: "",
  isActive: true,
  createdAt: "",
  ...over,
});

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "s1",
  date: "2026-06-01", // 월요일
  clientId: "c1",
  clientName: "김영희",
  service: "활동지원",
  workerId: "w1",
  workerName: "박철수",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "u",
  updatedBy: "u",
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("getPatternSlotsForMonth", () => {
  it("expands a weekly pattern into concrete dates", () => {
    const slots = getPatternSlotsForMonth([pattern({})], 2026, 6, new Set());
    // 2026-06 월요일: 01, 08, 15, 22, 29
    expect(slots.map((s) => s.date)).toEqual([
      "2026-06-01",
      "2026-06-08",
      "2026-06-15",
      "2026-06-22",
      "2026-06-29",
    ]);
  });
});

describe("buildAdjustmentChecker", () => {
  it("does not flag schedules that match a pattern slot", () => {
    const isAdjusted = buildAdjustmentChecker([pattern({})], 2026, 6, new Set());
    expect(isAdjusted(schedule({ date: "2026-06-08" }))).toBe(false);
  });

  it("flags a schedule on a non-pattern date (extra day)", () => {
    const isAdjusted = buildAdjustmentChecker([pattern({})], 2026, 6, new Set());
    // 화요일 추가 근무
    expect(isAdjusted(schedule({ date: "2026-06-09" }))).toBe(true);
  });

  it("flags a pattern-day schedule whose worker was swapped", () => {
    const isAdjusted = buildAdjustmentChecker([pattern({})], 2026, 6, new Set());
    expect(isAdjusted(schedule({ date: "2026-06-08", workerId: "w2" }))).toBe(true);
  });

  it("does not flag clients that have no pattern at all", () => {
    const isAdjusted = buildAdjustmentChecker([pattern({})], 2026, 6, new Set());
    expect(isAdjusted(schedule({ clientId: "other", date: "2026-06-09" }))).toBe(false);
  });
});

describe("extractAdjustmentTemplates", () => {
  it("aggregates off-pattern history shifts by weekday+time+worker and ranks by frequency", () => {
    const history = [
      // 패턴대로(월 09:00~12:00) → 조정 아님
      schedule({ id: "h0", date: "2026-05-04" }),
      // 금요일 14:00~16:00 추가 (조정) × 2회
      schedule({ id: "h1", date: "2026-05-01", startTime: "14:00", endTime: "16:00" }),
      schedule({ id: "h2", date: "2026-05-08", startTime: "14:00", endTime: "16:00" }),
      // 수요일 10:00~11:00 추가 (조정) × 1회
      schedule({ id: "h3", date: "2026-05-06", startTime: "10:00", endTime: "11:00" }),
    ];
    const templates = extractAdjustmentTemplates(history, [pattern({})]);
    expect(templates).toHaveLength(2);
    // 빈도 높은 금요일 조정이 먼저
    expect(templates[0]).toMatchObject({
      dayOfWeek: 5,
      startTime: "14:00",
      endTime: "16:00",
      count: 2,
    });
    expect(templates[1]).toMatchObject({ dayOfWeek: 3, count: 1 });
  });

  it("counts shifts with a different designated break as a separate template and keeps the break", () => {
    const care = { service: "돌봄코치", startTime: "09:00", endTime: "17:00", hours: 7 };
    const history = [
      schedule({ id: "b1", date: "2026-05-05", ...care, breakStart: "12:00", breakEnd: "14:00" }),
      schedule({ id: "b2", date: "2026-05-12", ...care, breakStart: "12:00", breakEnd: "14:00" }),
      schedule({ id: "b3", date: "2026-05-19", ...care }),
    ];
    const templates = extractAdjustmentTemplates(history, [pattern({})]);
    expect(templates).toHaveLength(2);
    expect(templates[0]).toMatchObject({ count: 2, breakStart: "12:00", breakEnd: "14:00" });
    expect(templates[1].count).toBe(1);
    expect(templates[1]).not.toHaveProperty("breakStart");
  });

  it("ignores clients without patterns and holiday auto-sessions", () => {
    const history = [
      schedule({ id: "x1", clientId: "noPattern", date: "2026-05-05", startTime: "13:00", endTime: "15:00" }),
      schedule({ id: "x2", service: "시니어", isPublicHolidaySession: true, date: "2026-05-05" }),
    ];
    expect(extractAdjustmentTemplates(history, [pattern({})])).toHaveLength(0);
  });
});
