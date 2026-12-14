// src/domain/admin/readMeter.test.ts
// 읽기 계측기의 순수 규칙(설계 D7-03) — 브라우저 보고 읽기(목록 밖 라벨·부풀린 값), 상위 줄, 계측 합, 못 센 몫.
import { describe, expect, it } from "vitest";
import {
  BROWSER_METER_MAX_PER_LABEL,
  meteredTotal,
  parseBrowserMeterReport,
  topBrowserListeners,
  topServerRoutes,
  unmeteredReads,
  type ReadMeterTotals,
} from "./readMeter";

describe("parseBrowserMeterReport — 보고 본문은 믿지 않는다", () => {
  it("목록 안 라벨의 처음·변경 수만 남긴다", () => {
    expect(parseBrowserMeterReport({
      listeners: {
        "schedules.byClients": { first: 12, changes: 3 },
        "teamConfig": { first: 1, changes: 0 },
        "모르는.라벨": { first: 99, changes: 0 },
      },
    })).toEqual({ "schedules.byClients": { first: 12, changes: 3 }, teamConfig: { first: 1, changes: 0 } });
  });

  it("숫자가 아니거나 음수·소수는 버리거나 내리고, 라벨마다 상한에서 자른다", () => {
    expect(parseBrowserMeterReport({
      listeners: {
        "users.all": { first: "5", changes: -2 },
        "clients.active": { first: 2.9, changes: Number.NaN },
        "todos.byClients": { first: 10 ** 9, changes: 1 },
      },
    })).toEqual({
      "clients.active": { first: 2, changes: 0 },
      "todos.byClients": { first: BROWSER_METER_MAX_PER_LABEL, changes: 1 },
    });
  });

  it("남는 것이 없거나 모양이 틀리면 null — 아무것도 더하지 않는다", () => {
    expect(parseBrowserMeterReport(null)).toBeNull();
    expect(parseBrowserMeterReport({})).toBeNull();
    expect(parseBrowserMeterReport({ listeners: [] })).toBeNull();
    expect(parseBrowserMeterReport({ listeners: { "users.all": { first: 0, changes: 0 } } })).toBeNull();
  });
});

const totals: ReadMeterTotals = {
  server: { "POST /api/schedules": 900, "GET /api/schedules/by-clients": 1_200, "GET /api/admin/read-meter": 0, "(라우트 밖)": 30 },
  browser: {
    "scheduleVersions.byClients": { first: 300, changes: 120 },
    "directories.workers": { first: 40, changes: 2 },
    "users.all": { first: 0, changes: 0 },
  },
};

describe("상위 줄과 합", () => {
  it("서버 라우트는 많이 읽은 순, 0은 뺀다", () => {
    expect(topServerRoutes(totals, 2)).toEqual([
      { key: "GET /api/schedules/by-clients", reads: 1_200 },
      { key: "POST /api/schedules", reads: 900 },
    ]);
    expect(topServerRoutes(totals, 10).map((row) => row.key)).not.toContain("GET /api/admin/read-meter");
  });

  it("브라우저 리스너는 처음 + 변경 순", () => {
    expect(topBrowserListeners(totals, 10)).toEqual([
      { key: "scheduleVersions.byClients", first: 300, changes: 120, reads: 420 },
      { key: "directories.workers", first: 40, changes: 2, reads: 42 },
    ]);
  });

  it("못 센 몫 = Monitoring 총량 − 두 계측, 계측이 크면 0", () => {
    expect(meteredTotal(totals)).toEqual({ server: 2_130, browser: 462 });
    expect(unmeteredReads(5_000, totals)).toBe(5_000 - 2_130 - 462);
    expect(unmeteredReads(1_000, totals)).toBe(0);
  });
});
