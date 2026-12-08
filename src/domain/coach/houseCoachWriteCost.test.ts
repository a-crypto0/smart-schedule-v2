// src/domain/coach/houseCoachWriteCost.test.ts
import { describe, expect, it } from "vitest";
import { coachWeeksToLock, houseCoachSaveWriteCount, splitHouseCoachSaves } from "./houseCoachWriteCost";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { MAX_SCHEDULE_TRANSACTION_WRITES } from "@/domain/schedule/scheduleMutation";
import { shiftDate } from "@/domain/shared/dateHelpers";
import type { HouseCoachDayType } from "@/types";

const shift = (coachId: string, date: string, extra: { isOvernightEnd?: boolean; dayType?: HouseCoachDayType } = {}) =>
  ({ coachId, date, isOvernightEnd: false, ...extra });

describe("coachWeeksToLock — 저장할 근무의 (코치·주)", () => {
  it("주는 시작일의 월요일 키, 같은 코치·같은 주는 하나, 마커는 빠진다", () => {
    expect(coachWeeksToLock([
      shift("c1", "2026-07-06"),
      shift("c1", "2026-07-12", { isOvernightEnd: true }), // 일요일 밤 → 다음 주로 넘어가도 시작일의 주
      shift("c2", "2026-07-07"),
      shift("c1", "2026-07-14", { dayType: "annualLeave" }),
    ])).toEqual(["2026-07-06-c1", "2026-07-06-c2"]);
  });
});

describe("houseCoachSaveWriteCount", () => {
  it("2×(저장 + 삭제) + 날짜 락 + 주 락 + 월 게이트", () => {
    expect(houseCoachSaveWriteCount({
      saves: [shift("c1", "2026-07-31", { isOvernightEnd: true })],
      previous: [shift("c1", "2026-06-30")],
      deleted: [shift("c1", "2026-07-31")],
    })).toBe(2 * 2 + 3 + 1 + 2);
    expect(houseCoachSaveWriteCount({ saves: [], deleted: [shift("c1", "2026-07-01")] })).toBe(2 + 1 + 0 + 1);
  });
});

describe("splitHouseCoachSaves — 근무표 가져오기 묶음", () => {
  const month = (coaches: number) => Array.from({ length: coaches }, (_, c) =>
    Array.from({ length: 31 }, (_, d) => shift(`c${c}`, shiftDate("2026-07-01", d), { isOvernightEnd: d % 2 === 0 }))).flat();

  it("받은 순서 그대로, 묶음마다 항목·쓰기 상한 안", () => {
    const items = month(12);
    const chunks = splitHouseCoachSaves(items);
    expect(chunks.flat()).toEqual(items);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(MAX_WRITE_BATCH_ITEMS);
      expect(houseCoachSaveWriteCount({ saves: chunk })).toBeLessThanOrEqual(MAX_SCHEDULE_TRANSACTION_WRITES);
    }
  });

  it("쓰기 수가 여유 있으면 항목 상한(200)까지 채운다", () => {
    expect(splitHouseCoachSaves(month(7)).map((chunk) => chunk.length)).toEqual([200, 17]);
  });

  it("코치·주가 많아 쓰기 상한이 먼저 차면 200보다 작게 나눈다", () => {
    // 코치 200명이 네 주에 1건씩 — 주 락이 항목 수만큼 늘어 200건이면 400 + 200 + 날짜·월 > 480.
    const items = Array.from({ length: 200 }, (_, index) => shift(`c${index}`, shiftDate("2026-07-01", (index % 4) * 7)));
    const chunks = splitHouseCoachSaves(items);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toEqual(items);
    expect(Math.max(...chunks.map((chunk) => houseCoachSaveWriteCount({ saves: chunk })))).toBeLessThanOrEqual(MAX_SCHEDULE_TRANSACTION_WRITES);
  });

  it("빈 목록은 묶음 없음", () => {
    expect(splitHouseCoachSaves([])).toEqual([]);
  });
});
