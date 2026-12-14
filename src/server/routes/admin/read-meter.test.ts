// src/server/routes/admin/read-meter.test.ts
// "읽기 나눠 보기" 카드 경로(`GET /api/admin/read-meter`, 설계 D7-03). 역할(관리자만)·점검 중 허용·토큰 폐기 확인은
// `src/server/routes/readRoutes.access.test.ts`가 실제 인증 경계로 본다. 여기서는 라우트가 정하는 것:
//  - 계측이 꺼져 있으면(에뮬레이터·`READ_METER=0`) 아무것도 읽지 않고 `disabled` — 카드가 그렇게 알린다.
//  - 켜져 있으면 오늘(태평양 날짜) 계측 문서 1건과 Monitoring 총량으로 상위 줄·합·총량·못 센 몫을 돌려준다(총량을 못 받으면 둘 다 null).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  usage: vi.fn(),
  reads: [] as string[],
  doc: undefined as Record<string, unknown> | undefined,
}));

vi.mock("@/server/firebase/admin", () => ({
  requireAdmin: mocks.admin,
  getAdminAccessToken: vi.fn(),
  getAdminProjectId: vi.fn(),
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          mocks.reads.push(`${name}/${id}`);
          return { exists: mocks.doc !== undefined, data: () => mocks.doc };
        },
      }),
    }),
  }),
}));
vi.mock("@/server/monitoring/firestoreUsage", () => ({ getFirestoreUsageToday: mocks.usage }));

import { GET } from "./read-meter";

const request = () => new NextRequest("https://example.test/api/admin/read-meter", { headers: { Authorization: "Bearer admin" } });

describe("GET /api/admin/read-meter", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.reads.length = 0;
    mocks.doc = undefined;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T07:30:00.000Z"));
    mocks.admin.mockResolvedValue({ uid: "admin", name: "관리자" });
    mocks.usage.mockResolvedValue({ status: "ok", reads: { total: 9_000 } });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("계측이 꺼져 있으면 읽지 않고 disabled", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "disabled" });
    expect(mocks.reads).toEqual([]);
    expect(mocks.usage).not.toHaveBeenCalled();
  });

  it("오늘(태평양) 문서로 상위 줄·합을, Monitoring으로 총량을 낸다 — 관리자만, 점검 중에도, 토큰 폐기 확인", async () => {
    vi.stubEnv("READ_METER", "1");
    mocks.doc = {
      server: { "POST /api/schedules": 400, "GET /api/schedules/by-clients": 1_100, broken: "x" },
      browser: { "scheduleVersions.byClients": { first: 300, changes: 50 }, "users.all": { first: "?" } },
    };
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mocks.admin).toHaveBeenCalledWith("Bearer admin", { allowMaintenance: true, checkRevoked: true });
    expect(mocks.reads).toEqual(["readMeter/2026-12-13"]);
    expect(await response.json()).toEqual({
      status: "ok",
      date: "2026-12-13",
      metered: { server: 1_500, browser: 350 },
      server: [{ key: "GET /api/schedules/by-clients", reads: 1_100 }, { key: "POST /api/schedules", reads: 400 }],
      browser: [{ key: "scheduleVersions.byClients", first: 300, changes: 50, reads: 350 }],
      monitoringTotal: 9_000,
      unmetered: 9_000 - 1_500 - 350,
    });
  });

  it("문서가 아직 없으면 0, Monitoring을 못 받으면 총량 null", async () => {
    vi.stubEnv("READ_METER", "1");
    mocks.usage.mockResolvedValue({ status: "unavailable", reason: "permission" });
    expect(await (await GET(request())).json()).toEqual({
      status: "ok", date: "2026-12-13", metered: { server: 0, browser: 0 }, server: [], browser: [], monitoringTotal: null, unmetered: null,
    });
  });

  it("관리자가 아니면 그 코드로 막는다", async () => {
    vi.stubEnv("READ_METER", "1");
    mocks.admin.mockRejectedValue(new Error("admin-required"));
    const response = await GET(request());
    expect(response.status).toBe(403);
    expect(mocks.reads).toEqual([]);
  });
});
