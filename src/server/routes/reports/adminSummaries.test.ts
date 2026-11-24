// src/server/routes/reports/adminSummaries.test.ts
// 급여·자부담 요약(`/api/reports/payroll`·`/api/reports/self-pay`) — 관리자 전용 집계(A3-006).
// 역할·인증 상태(관리자 외 403 `admin-required`)는 `readRoutes.access.test.ts`가 실제 인증 경계로 본다. 여기서는 그 뒤:
// 기간 쿼리가 틀리면 계산 전에 400, 강제 재계산은 `refresh=1`일 때만(조직 전체 재스캔이라 읽기 한도에서 그대로 나간다),
// 응답은 `{ summary }` 하나다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  payroll: vi.fn(),
  selfPay: vi.fn(),
}));

const DB = { name: "admin-db" };

vi.mock("@/server/firebase/admin", () => ({ requireAdmin: mocks.admin, getAdminDb: () => DB }));
vi.mock("@/server/cache/reportCache", () => ({
  getOrComputePayrollSummary: mocks.payroll,
  getOrComputeSelfPaySummary: mocks.selfPay,
}));

import { GET as payroll } from "./payroll";
import { GET as selfPay } from "./self-pay";

const ROUTES = [
  { name: "GET /api/reports/payroll", handler: payroll, path: "/api/reports/payroll", compute: mocks.payroll },
  { name: "GET /api/reports/self-pay", handler: selfPay, path: "/api/reports/self-pay", compute: mocks.selfPay },
];

describe.each(ROUTES)("$name", ({ handler, path, compute }) => {
  const call = (query: string) => handler(new NextRequest(`https://example.test${path}?${query}`, {
    headers: { Authorization: "Bearer token" },
  }));

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자" });
    compute.mockResolvedValue({ rows: [{ workerId: "w1", total: 10 }] });
  });

  it("관리자 경계를 먼저 지나고, 그 달 요약을 `{ summary }` 하나로 돌려준다", async () => {
    const response = await call("year=2026&month=11");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ summary: { rows: [{ workerId: "w1", total: 10 }] } });
    expect(compute).toHaveBeenCalledWith(DB, 2026, 11, false);
    expect(mocks.admin.mock.invocationCallOrder[0]).toBeLessThan(compute.mock.invocationCallOrder[0]);
  });

  it("경계가 거부하면 계산하지 않는다", async () => {
    mocks.admin.mockRejectedValue(new Error("admin-required"));
    const response = await call("year=2026&month=11");
    expect(response.status).toBe(403);
    expect(compute).not.toHaveBeenCalled();
  });

  it.each([
    ["refresh=1", "year=2026&month=11&refresh=1", true],
    ["refresh=true", "year=2026&month=11&refresh=true", false],
    ["refresh 없음", "year=2026&month=11", false],
  ])("강제 재계산은 refresh=1일 때만(%s)", async (_label, query, force) => {
    await call(query);
    expect(compute).toHaveBeenCalledWith(DB, 2026, 11, force);
  });

  it.each([
    ["2019년", "year=2019&month=11"],
    ["2101년", "year=2101&month=11"],
    ["0월", "year=2026&month=0"],
    ["13월", "year=2026&month=13"],
    ["소수 월", "year=2026&month=1.5"],
    ["연도 없음", "month=11"],
    ["월 없음", "year=2026"],
  ])("기간이 틀리면(%s) 400 invalid-report-params — 계산하지 않는다", async (_label, query) => {
    const response = await call(query);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-report-params" });
    expect(compute).not.toHaveBeenCalled();
  });
});
