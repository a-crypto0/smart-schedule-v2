// src/domain/shared/firestoreQuota.test.ts
import { describe, expect, it } from "vitest";
import {
  bulkReadsMayExceedQuota,
  bucketUsageByHour,
  formatKoreanHour,
  formatKoreanTime,
  nextQuotaReset,
  quotaDayKey,
  quotaDayStart,
  readQuotaLevel,
  sumUsage,
} from "./firestoreQuota";

describe("quotaDayStart — 한도 하루는 태평양 자정에 바뀐다", () => {
  it("서머타임 기간: 한국 오후 4시(UTC 07:00)가 경계다", () => {
    // 2026-10-15 14:00 KST = 05:00Z → 하루 시작은 전날 07:00Z(한국 10/14 16:00)
    expect(quotaDayStart(new Date("2026-10-15T05:00:00.000Z")).toISOString()).toBe("2026-10-14T07:00:00.000Z");
    // 16:30 KST = 07:30Z → 막 초기화된 새 하루
    expect(quotaDayStart(new Date("2026-10-15T07:30:00.000Z")).toISOString()).toBe("2026-10-15T07:00:00.000Z");
  });

  it("서머타임 해제 기간: 한국 오후 5시(UTC 08:00)가 경계다", () => {
    expect(quotaDayStart(new Date("2026-12-01T07:59:59.999Z")).toISOString()).toBe("2026-11-30T08:00:00.000Z");
    expect(quotaDayStart(new Date("2026-12-01T08:00:00.000Z")).toISOString()).toBe("2026-12-01T08:00:00.000Z");
  });

  it("서머타임이 끝나는 날(25시간)에도 자정을 정확히 찾는다", () => {
    // 2026-11-01 태평양 자정은 PDT 기준 07:00Z, 이날 10:00 PST = 18:00Z
    expect(quotaDayStart(new Date("2026-11-01T18:00:00.000Z")).toISOString()).toBe("2026-11-01T07:00:00.000Z");
    expect(nextQuotaReset(new Date("2026-11-01T18:00:00.000Z")).toISOString()).toBe("2026-11-02T08:00:00.000Z");
  });

  it("서머타임이 시작되는 날(23시간)에도 자정을 정확히 찾는다", () => {
    // 2026-03-08 태평양 자정은 PST 기준 08:00Z, 이날 10:00 PDT = 17:00Z
    expect(quotaDayStart(new Date("2026-03-08T17:00:00.000Z")).toISOString()).toBe("2026-03-08T08:00:00.000Z");
    expect(nextQuotaReset(new Date("2026-03-08T17:00:00.000Z")).toISOString()).toBe("2026-03-09T07:00:00.000Z");
  });

  it("다음 초기화는 하루 시작의 다음 태평양 자정이다", () => {
    expect(nextQuotaReset(new Date("2026-10-15T05:00:00.000Z")).toISOString()).toBe("2026-10-15T07:00:00.000Z");
  });
});

describe("bucketUsageByHour", () => {
  const dayStart = new Date("2026-10-14T07:00:00.000Z");

  it("1분 점을 하루 시작 기준 1시간 칸에 모으고, 0건인 시간도 칸으로 남긴다", () => {
    const now = new Date("2026-10-14T09:30:00.000Z");
    const hourly = bucketUsageByHour([
      { end: "2026-10-14T07:01:00.000Z", count: 10 },
      { end: "2026-10-14T08:00:00.000Z", count: 5 }, // 정각에 끝나는 구간은 앞 시간 몫
      { end: "2026-10-14T09:10:00.000Z", count: 7 },
    ], dayStart, now);
    expect(hourly).toEqual([
      { start: "2026-10-14T07:00:00.000Z", count: 15 },
      { start: "2026-10-14T08:00:00.000Z", count: 0 },
      { start: "2026-10-14T09:00:00.000Z", count: 7 },
    ]);
  });

  it("하루 시작 이전·지금 이후 점은 버린다", () => {
    const now = new Date("2026-10-14T07:30:00.000Z");
    const hourly = bucketUsageByHour([
      { end: "2026-10-14T07:00:00.000Z", count: 99 },
      { end: "2026-10-14T07:20:00.000Z", count: 3 },
      { end: "2026-10-14T09:00:00.000Z", count: 99 },
    ], dayStart, now);
    expect(hourly).toEqual([{ start: "2026-10-14T07:00:00.000Z", count: 3 }]);
  });
});

describe("요약 보조", () => {
  it("합계는 숫자가 아닌 값을 건너뛴다", () => {
    expect(sumUsage([{ end: "x", count: 4 }, { end: "y", count: Number.NaN }, { end: "z", count: 6 }])).toBe(10);
  });

  it("경보 35,000 · 한도 50,000으로 단계를 나눈다", () => {
    expect(readQuotaLevel(34_999)).toBe("ok");
    expect(readQuotaLevel(35_000)).toBe("warn");
    expect(readQuotaLevel(50_000)).toBe("over");
  });

  it("한국 시간으로 표기한다", () => {
    expect(formatKoreanHour("2026-10-14T07:00:00.000Z")).toBe("16시");
    expect(formatKoreanTime("2026-12-01T08:05:00.000Z")).toBe("17:05");
  });
});

describe("quotaDayKey — 계측 문서의 날짜(설계 D7-03)", () => {
  it("태평양 날짜다 — 한국 오후 4시 59분까지는 전날, 5시(태평양 자정)부터 그날", () => {
    expect(quotaDayKey(new Date("2026-12-14T07:59:00.000Z"))).toBe("2026-12-13");
    expect(quotaDayKey(new Date("2026-12-14T08:00:00.000Z"))).toBe("2026-12-14");
  });

  it("서머타임(PDT)에는 7시(UTC)에 바뀐다", () => {
    expect(quotaDayKey(new Date("2026-07-01T06:59:00.000Z"))).toBe("2026-06-30");
    expect(quotaDayKey(new Date("2026-07-01T07:00:00.000Z"))).toBe("2026-07-01");
  });
});

describe("bulkReadsMayExceedQuota — 일괄 패널의 하루 한도 안내(설계 D7-05)", () => {
  it("오늘 쓴 읽기 + 예상이 50,000을 넘을 때만 — 딱 맞으면 넘지 않는다", () => {
    expect(bulkReadsMayExceedQuota(49_000, 1_000)).toBe(false);
    expect(bulkReadsMayExceedQuota(49_000, 1_001)).toBe(true);
    expect(bulkReadsMayExceedQuota(0, 50_001)).toBe(true);
  });

  it("보낼 것이 없으면(예상 0) 한도를 이미 넘었어도 알리지 않는다", () => {
    expect(bulkReadsMayExceedQuota(60_000, 0)).toBe(false);
  });
});
