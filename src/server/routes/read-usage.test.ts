// src/server/routes/read-usage.test.ts
// 일괄 패널의 하루 총량(`GET /api/read-usage`, 설계 D7-05) — 역할(관리자·사회복지사)은 `readRoutes.access.test.ts`가 실제 인증 경계로 본다.
// 여기서는 라우트가 정하는 것: 읽기 총량·기준 시각·초기화 시각만 싣고(시간대 묶음·쓰기·지표 이름은 관리자 카드 몫), 못 받으면 사유 없이
// `unavailable`, 에뮬레이터는 Monitoring을 부르지 않는다. 응답은 늘 `no-store`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  editor: vi.fn(),
  token: vi.fn(),
  project: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.editor,
  getAdminAccessToken: mocks.token,
  getAdminProjectId: mocks.project,
}));

import { GET } from "./read-usage";
import { resetFirestoreUsageCacheForTest } from "@/server/monitoring/firestoreUsage";

function request(): NextRequest {
  return new NextRequest("https://example.test/api/read-usage", { headers: { Authorization: "Bearer token" } });
}

const series = (count: number) => new Response(JSON.stringify({
  timeSeries: [{ points: [{ interval: { endTime: "2026-11-24T19:00:00.000Z" }, value: { int64Value: String(count) } }] }],
}), { status: 200 });

describe("GET /api/read-usage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetFirestoreUsageCacheForTest();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T20:00:30.000Z"));
    vi.stubGlobal("fetch", mocks.fetch);
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.editor.mockResolvedValue({ uid: "staff1", name: "사회복지사", role: "staff" });
    mocks.token.mockResolvedValue("service-account-token");
    mocks.project.mockReturnValue("proj-secret-1");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("읽기 총량·기준 시각·초기화 시각만 싣는다 — 시간대 묶음·쓰기 수·지표 이름은 관리자 카드 몫이다", async () => {
    mocks.fetch.mockImplementation(async () => series(12_345));
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      status: "ok",
      reads: 12_345,
      fetchedAt: "2026-11-24T20:00:30.000Z",
      nextReset: "2026-11-25T08:00:00.000Z",
    });
  });

  it("Monitoring이 거부하면 사유 없이 unavailable — 패널은 알리지 않는다", async () => {
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ error: { status: "PERMISSION_DENIED", message: "proj-secret-1" } }), { status: 403 }));
    const response = await GET(request());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ status: "unavailable" });
    expect(JSON.stringify(body)).not.toContain("proj-secret-1");
  });

  it("에뮬레이터면 자격증명을 묻지 않고 Monitoring도 부르지 않는다", async () => {
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    const response = await GET(request());
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(mocks.token).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("편집자가 아니면 Monitoring을 부르기 전에 403 editor-required", async () => {
    mocks.editor.mockRejectedValue(new Error("editor-required"));
    const response = await GET(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "editor-required" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
