// src/server/routes/admin/read-usage.test.ts
// "오늘 읽기량" 카드 경로(`/api/admin/read-usage`, A3-006) — Cloud Monitoring 조회 자체는 `server/monitoring/firestoreUsage.test.ts`가 본다.
// 역할(관리자만)·점검 중 허용·토큰 폐기 확인은 `readRoutes.access.test.ts`가 실제 인증 경계로 본다. 여기서는 라우트가 정하는 것:
//  - 에뮬레이터(e2e·통합 테스트)에서는 자격증명을 묻지도 Monitoring을 부르지도 않고 '설정 없음'을 돌려준다 — 카드가 숨는다.
//  - 운영에서는 Admin 서비스 계정 토큰·프로젝트로 그 프로젝트의 지표를 묻는다.
//  - 응답은 늘 `no-store`(관리자별·분 단위 값)이고, Monitoring 거부 원문(프로젝트 id·권한 이름)은 내보내지 않는다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  token: vi.fn(),
  project: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireAdmin: mocks.admin,
  getAdminAccessToken: mocks.token,
  getAdminProjectId: mocks.project,
}));

import { GET } from "./read-usage";
import { resetFirestoreUsageCacheForTest } from "@/server/monitoring/firestoreUsage";

function request(): NextRequest {
  return new NextRequest("https://example.test/api/admin/read-usage", { headers: { Authorization: "Bearer token" } });
}

const series = (count: number) => new Response(JSON.stringify({
  timeSeries: [{ points: [{ interval: { endTime: "2026-11-24T19:00:00.000Z" }, value: { int64Value: String(count) } }] }],
}), { status: 200 });

describe("GET /api/admin/read-usage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetFirestoreUsageCacheForTest();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T20:00:30.000Z"));
    vi.stubGlobal("fetch", mocks.fetch);
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자" });
    mocks.token.mockResolvedValue("service-account-token");
    mocks.project.mockReturnValue("proj-secret-1");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("에뮬레이터면 자격증명을 묻지 않고 Monitoring도 부르지 않는다 — '설정 없음'으로 카드가 숨는다", async () => {
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "unavailable", reason: "not-configured" });
    expect(mocks.token).not.toHaveBeenCalled();
    expect(mocks.project).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("운영에서는 서비스 계정 토큰으로 그 프로젝트의 읽기·쓰기 지표를 묻는다", async () => {
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "");
    mocks.fetch.mockImplementation(async (url: string) => series(url.includes("read_ops_count") ? 42 : 7));
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ status: "ok", reads: { total: 42 }, writes: { total: 7 } });
    for (const [url, init] of mocks.fetch.mock.calls as Array<[string, RequestInit]>) {
      expect(url.startsWith("https://monitoring.googleapis.com/v3/projects/proj-secret-1/timeSeries?")).toBe(true);
      expect(init.headers).toEqual({ Authorization: "Bearer service-account-token" });
    }
  });

  it("Monitoring이 거부하면 200으로 사유만 — 거부 원문(프로젝트 id·권한 이름)은 내보내지 않는다", async () => {
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "");
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({
      error: { code: 403, message: "Permission monitoring.timeSeries.list denied on resource 'projects/proj-secret-1'" },
    }), { status: 403 }));
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({ status: "unavailable", reason: "permission" });
    expect(JSON.stringify(body)).not.toMatch(/proj-secret-1|monitoring\.timeSeries/);
  });

  it("관리자 경계가 거부하면 자격증명·Monitoring에 닿지 않는다", async () => {
    mocks.admin.mockRejectedValue(new Error("admin-required"));
    const response = await GET(request());
    expect(response.status).toBe(403);
    expect(mocks.token).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
