// src/domain/admin/retentionCleanup.test.ts — '오래된 기록 정리'의 근무 불가 월 문서 계획·옛 이월 캐시 id(설계 D8-06)
import { describe, expect, it } from "vitest";
import { legacyMonthlyUsageCacheIds, planAvailabilityRetention, retentionCountTotal } from "./retentionCleanup";

const NOW = new Date("2026-12-14T00:00:00.000Z");

describe("planAvailabilityRetention", () => {
  it("지난 달(그 달 끝 + 1년)은 지우고, 남는 달 중 만료일 없는 것에만 붙이고, 상시 문서는 건드리지 않는다", () => {
    const plan = planAvailabilityRetention([
      { id: "2025-10", hasExpireAt: false },
      { id: "2025-11", hasExpireAt: true },
      { id: "2025-12", hasExpireAt: false },
      { id: "2026-07", hasExpireAt: true },
      { id: "weekly", hasExpireAt: false },
    ], NOW);
    expect(plan.expired).toEqual(["2025-10", "2025-11"]);
    expect(plan.tag).toEqual([{ id: "2025-12", expireAt: new Date("2026-12-31T15:00:00.000Z") }]);
  });
});

describe("legacyMonthlyUsageCacheIds", () => {
  it("2020년부터 내년까지 연 단위 id를 낸다", () => {
    const ids = legacyMonthlyUsageCacheIds(NOW);
    expect(ids[0]).toBe("monthlyUsage-2020");
    expect(ids.at(-1)).toBe("monthlyUsage-2027");
    expect(ids).toHaveLength(8);
  });
});

describe("retentionCountTotal", () => {
  it("네 칸을 더한다", () => {
    expect(retentionCountTotal({ availabilityMonthsTagged: 1, availabilityMonthsExpired: 2, staleRateLimitBuckets: 3, legacyMonthlyUsageCaches: 4 })).toBe(10);
  });
});
