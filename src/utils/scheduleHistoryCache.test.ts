// src/utils/scheduleHistoryCache.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HISTORICAL_SCHEDULE_CACHE_TTL_MS,
  clearHistoricalScheduleCache,
  clearHistoricalScheduleCacheOnLogout,
  historicalCacheCoveredRange,
  historicalCacheCoversMonth,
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

describe("clearHistoricalScheduleCacheOnLogout — 로그아웃 정리(설계 D8-06)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sessionStorage의 이월 요약을 모두 지우고 다른 값은 남긴다", () => {
    const storage = new MemoryStorage();
    storage.setItem("historical-u1-staff-2026-03", "1");
    storage.setItem("historical-u2-worker-2026-04", "1");
    storage.setItem("other", "2");
    vi.stubGlobal("window", { sessionStorage: storage });
    clearHistoricalScheduleCacheOnLogout();
    expect(storage.length).toBe(1);
    expect(storage.getItem("other")).toBe("2");
  });

  it("저장소를 쓸 수 없어도 던지지 않는다 — 로그아웃이 끝까지 간다", () => {
    vi.stubGlobal("window", { get sessionStorage(): Storage { throw new Error("blocked"); } });
    expect(() => clearHistoricalScheduleCacheOnLogout()).not.toThrow();
  });
});

describe("historicalCacheCoveredRange", () => {
  // uid·역할에 `-`가 섞일 수 있으므로 뒤에서 잘라야 한다.
  const KEY_2026_08 = "historical-uid-with-dash-admin+staff-2026-8";
  const KEY_2026_01 = "historical-uid-admin-2026-1";

  it("전년도 12월부터 대상 월 직전까지 덮는다", () => {
    expect(historicalCacheCoveredRange(KEY_2026_08)).toEqual({ from: "2025-12", to: "2026-07" });
  });

  it("1월이면 전년도 12월 한 달만 덮는다", () => {
    expect(historicalCacheCoveredRange(KEY_2026_01)).toEqual({ from: "2025-12", to: "2025-12" });
  });

  it("형식이 아니면 null", () => {
    expect(historicalCacheCoveredRange("other-key")).toBeNull();
    expect(historicalCacheCoveredRange("historical-uid-admin-2026-13")).toBeNull();
  });

  it("범위 안팎을 가른다", () => {
    expect(historicalCacheCoversMonth(KEY_2026_08, "2026-07")).toBe(true);
    expect(historicalCacheCoversMonth(KEY_2026_08, "2025-12")).toBe(true);
    // 당월과 이후는 응답에 들어가지 않는다 — 여기가 절감의 핵심이다.
    expect(historicalCacheCoversMonth(KEY_2026_08, "2026-08")).toBe(false);
    expect(historicalCacheCoversMonth(KEY_2026_08, "2026-09")).toBe(false);
    expect(historicalCacheCoversMonth(KEY_2026_08, "2025-11")).toBe(false);
  });
});

describe("clearHistoricalScheduleCache — 걸리는 달만 지운다", () => {
  // 이월 응답은 `through=YYYY-MM`으로 그 달 **직전까지**만 조립한다. 그래서 당월 저장은
  // 응답을 바꾸지 않는데, 예전에는 저장·삭제마다 전부 지워 매번 다시 요청했다
  // (현황 패널이 기본 열린 사회복지사는 저장 20건에 ≈540 읽기).
  const KEY_2026_08 = "historical-u-admin-2026-8";
  const KEY_2026_01 = "historical-u-admin-2026-1";

  function seeded() {
    const storage = new MemoryStorage();
    storage.setItem(KEY_2026_08, "{}");
    storage.setItem(KEY_2026_01, "{}");
    storage.setItem("other", "keep");
    return storage;
  }

  it("당월 저장은 아무것도 지우지 않는다", () => {
    const storage = seeded();
    expect(clearHistoricalScheduleCache(storage, ["2026-08"])).toBe(false);
    expect(storage.getItem(KEY_2026_08)).not.toBeNull();
  });

  it("과거 달 저장은 걸리는 항목만 지운다", () => {
    const storage = seeded();
    expect(clearHistoricalScheduleCache(storage, ["2026-07"])).toBe(true);
    expect(storage.getItem(KEY_2026_08)).toBeNull();
    // 2026-01 키는 2025-12만 덮으므로 남는다.
    expect(storage.getItem(KEY_2026_01)).not.toBeNull();
    expect(storage.getItem("other")).toBe("keep");
  });

  it("영향 월을 모르면(예전 응답) 전부 지운다", () => {
    const storage = seeded();
    expect(clearHistoricalScheduleCache(storage, [])).toBe(true);
    expect(storage.getItem(KEY_2026_08)).toBeNull();
    expect(storage.getItem(KEY_2026_01)).toBeNull();
    expect(storage.getItem("other")).toBe("keep");
  });
});
