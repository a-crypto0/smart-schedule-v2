import { describe, expect, it } from "vitest";
import {
  HISTORICAL_SCHEDULE_CACHE_TTL_MS,
  clearHistoricalScheduleCache,
  readHistoricalScheduleCache,
  writeHistoricalScheduleCache,
} from "@/utils/scheduleHistoryCache";
import type { Schedule } from "@/types";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

const schedule = { id: "s1", date: "2026-06-01" } as Schedule;

describe("scheduleHistoryCache", () => {
  it("TTL 안의 버전 캐시는 읽고 만료된 캐시는 제거한다", () => {
    const storage = new MemoryStorage();
    writeHistoricalScheduleCache(storage, "historical-u-2026-6", [schedule], 1_000);
    expect(readHistoricalScheduleCache(storage, "historical-u-2026-6", 1_001)).toEqual([schedule]);
    expect(readHistoricalScheduleCache(
      storage,
      "historical-u-2026-6",
      1_000 + HISTORICAL_SCHEDULE_CACHE_TTL_MS + 1,
    )).toBeNull();
    expect(storage.length).toBe(0);
  });

  it("레거시 형식과 손상된 캐시는 사용하지 않는다", () => {
    const storage = new MemoryStorage();
    storage.setItem("historical-legacy", JSON.stringify([schedule]));
    storage.setItem("historical-broken", "{");
    expect(readHistoricalScheduleCache(storage, "historical-legacy")).toBeNull();
    expect(readHistoricalScheduleCache(storage, "historical-broken")).toBeNull();
  });

  it("일정 이력 키만 제거하고 다른 세션 값은 보존한다", () => {
    const storage = new MemoryStorage();
    storage.setItem("historical-a", "1");
    storage.setItem("other", "2");
    clearHistoricalScheduleCache(storage);
    expect(storage.getItem("historical-a")).toBeNull();
    expect(storage.getItem("other")).toBe("2");
  });
});
