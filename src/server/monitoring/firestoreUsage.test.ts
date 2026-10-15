// src/server/monitoring/firestoreUsage.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  READ_METRICS,
  WRITE_METRICS,
  classifyMonitoringFailure,
  computeFirestoreUsage,
  getFirestoreUsageToday,
  resetFirestoreUsageCacheForTest,
  type FirestoreUsageDeps,
} from "./firestoreUsage";

// 2026-10-15 14:00 KST — 한도 하루는 10/14 16:00 KST(07:00Z)에 시작했다.
const NOW = new Date("2026-10-15T05:00:30.000Z");

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function series(points: Array<[string, number]>) {
  return { timeSeries: [{ points: points.map(([end, count]) => ({ interval: { endTime: end }, value: { int64Value: String(count) } })) }] };
}

function metricOf(url: string): string {
  return /metric\.type = "([^"]+)"/.exec(new URL(url).searchParams.get("filter") ?? "")?.[1] ?? "";
}

function depsWith(handler: (metric: string, url: URL) => Response): { deps: FirestoreUsageDeps; fetchMock: ReturnType<typeof vi.fn> } {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    return handler(metricOf(url), new URL(url));
  });
  return {
    fetchMock,
    deps: {
      fetch: fetchMock as unknown as typeof fetch,
      getAccessToken: async () => "token",
      getProjectId: () => "smart-schedule-v2",
    },
  };
}

beforeEach(() => resetFirestoreUsageCacheForTest());

describe("computeFirestoreUsage", () => {
  it("오늘(태평양 자정 이후) 1분 점을 합산하고 시간대별로 묶는다", async () => {
    const { deps, fetchMock } = depsWith((metric) => {
      if (metric === READ_METRICS[0]) {
        return json(200, series([["2026-10-14T07:05:00Z", 1200], ["2026-10-15T01:30:00Z", 300]]));
      }
      if (metric === WRITE_METRICS[0]) return json(200, series([["2026-10-14T08:00:00Z", 40]]));
      return json(200, {});
    });

    const result = await computeFirestoreUsage(deps, NOW);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.dayStart).toBe("2026-10-14T07:00:00.000Z");
    expect(result.nextReset).toBe("2026-10-15T07:00:00.000Z");
    expect(result.reads.total).toBe(1500);
    expect(result.reads.metric).toBe(READ_METRICS[0]);
    expect(result.reads.hourly).toHaveLength(23);
    expect(result.reads.hourly[0].count).toBe(1200);
    expect(result.reads.hourly[18].count).toBe(300);
    expect(result.writes).toEqual({ total: 40 });

    // 구간: 하루 시작 ~ 지금을 분 단위로 내린 시각, 1분 정렬 합계
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe("/v3/projects/smart-schedule-v2/timeSeries");
    expect(url.searchParams.get("interval.startTime")).toBe("2026-10-14T07:00:00.000Z");
    expect(url.searchParams.get("interval.endTime")).toBe("2026-10-15T05:00:00.000Z");
    expect(url.searchParams.get("aggregation.alignmentPeriod")).toBe("60s");
    expect(url.searchParams.get("aggregation.crossSeriesReducer")).toBe("REDUCE_SUM");
  });

  it("현행 지표가 없으면 예전 이름으로 넘어가고, 둘을 합치지 않는다", async () => {
    const { deps } = depsWith((metric) => {
      if (metric === READ_METRICS[0]) return json(404, { error: { message: "Cannot find metric" } });
      if (metric === READ_METRICS[1]) return json(200, series([["2026-10-14T09:00:00Z", 77]]));
      return json(200, {});
    });

    const result = await computeFirestoreUsage(deps, NOW);
    expect(result.status === "ok" && result.reads).toMatchObject({ total: 77, metric: READ_METRICS[1] });
  });

  it("다음 페이지까지 모두 합산한다", async () => {
    let page = 0;
    const { deps } = depsWith((metric, url) => {
      if (metric !== READ_METRICS[0]) return json(200, {});
      page += 1;
      if (!url.searchParams.get("pageToken")) {
        return json(200, { ...series([["2026-10-14T07:10:00Z", 5]]), nextPageToken: "next" });
      }
      return json(200, series([["2026-10-14T07:20:00Z", 6]]));
    });

    const result = await computeFirestoreUsage(deps, NOW);
    expect(page).toBe(2);
    expect(result.status === "ok" && result.reads.total).toBe(11);
  });

  it("시계열이 하나도 없으면 0건으로 보여준다(초기화 직후)", async () => {
    const { deps } = depsWith(() => json(200, {}));
    const result = await computeFirestoreUsage(deps, NOW);
    expect(result.status === "ok" && result.reads.total).toBe(0);
    expect(result.status === "ok" && result.writes).toBeNull();
  });

  it("권한이 없으면 설정 안내 사유를 돌려주고 원문은 내보내지 않는다", async () => {
    const { deps } = depsWith(() => json(403, {
      error: { status: "PERMISSION_DENIED", message: "Permission monitoring.timeSeries.list denied (secret detail)" },
    }));
    const result = await computeFirestoreUsage(deps, NOW);
    expect(result).toEqual({ status: "unavailable", reason: "permission" });
  });

  it("자격증명이 없으면(에뮬레이터) 조회하지 않는다", async () => {
    const { deps, fetchMock } = depsWith(() => json(200, {}));
    const result = await computeFirestoreUsage({ ...deps, getAccessToken: async () => null }, NOW);
    expect(result).toEqual({ status: "unavailable", reason: "not-configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("토큰 발급이 실패해도 던지지 않고 일반 오류로 돌려준다", async () => {
    const { deps } = depsWith(() => json(200, {}));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await computeFirestoreUsage({ ...deps, getAccessToken: async () => { throw new Error("invalid_grant"); } }, NOW);
    expect(result).toEqual({ status: "unavailable", reason: "error" });
  });

  it("네트워크 오류는 일반 오류로 정규화한다", async () => {
    const deps: FirestoreUsageDeps = {
      fetch: vi.fn(async () => { throw new Error("socket hang up"); }) as unknown as typeof fetch,
      getAccessToken: async () => "token",
      getProjectId: () => "p",
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await computeFirestoreUsage(deps, NOW)).toEqual({ status: "unavailable", reason: "error" });
  });
});

describe("classifyMonitoringFailure", () => {
  it("API 미사용·결제 필요·권한 부족을 구분한다", () => {
    expect(classifyMonitoringFailure(403, { error: { details: [{ reason: "SERVICE_DISABLED" }] } })).toBe("api-disabled");
    expect(classifyMonitoringFailure(403, { error: { message: "Cloud Monitoring API has not been used in project 1" } })).toBe("api-disabled");
    expect(classifyMonitoringFailure(403, { error: { details: [{ reason: "BILLING_DISABLED" }] } })).toBe("billing-required");
    expect(classifyMonitoringFailure(403, { error: { message: "denied" } })).toBe("permission");
    expect(classifyMonitoringFailure(500, null)).toBe("error");
  });
});

describe("getFirestoreUsageToday", () => {
  it("1분 안의 요청은 한 번의 조회로 합친다", async () => {
    const { deps, fetchMock } = depsWith(() => json(200, {}));
    await getFirestoreUsageToday(deps, NOW);
    await getFirestoreUsageToday(deps, new Date(NOW.getTime() + 30_000));
    expect(fetchMock).toHaveBeenCalledTimes(READ_METRICS.length + WRITE_METRICS.length);

    await getFirestoreUsageToday(deps, new Date(NOW.getTime() + 61_000));
    expect(fetchMock).toHaveBeenCalledTimes(2 * (READ_METRICS.length + WRITE_METRICS.length));
  });

  it("실패 결과는 캐시하지 않는다 — 역할을 준 직후 다시 누르면 보여야 한다", async () => {
    let denied = true;
    const { deps } = depsWith(() => (denied ? json(403, { error: { message: "denied" } }) : json(200, {})));
    expect((await getFirestoreUsageToday(deps, NOW)).status).toBe("unavailable");
    denied = false;
    await Promise.resolve();
    expect((await getFirestoreUsageToday(deps, new Date(NOW.getTime() + 1_000))).status).toBe("ok");
  });
});
