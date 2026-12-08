// src/server/routes/directories/rebuild.test.ts
// 파생 요약 자가 치유 — 활성 계정이면 누구나 부를 수 있어, 요약이 조각인 동안 요청마다 원본 전체를
// 다시 읽었다. 사용자별 한도를 둔다(B5-016). 화면은 페이지를 열 때 한 번만 부른다. 강제 재생성은 관리자만(A3-008).
// 역할 행렬(활성 계정 누구나)·인증 상태는 `accountRoutes.access.test.ts`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  rateLimit: vi.fn(),
  rebuild: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({ requireActiveUser: mocks.user, getAdminDb: () => ({}) }));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rateLimit }));
vi.mock("@/server/directory/rebuildDerivedDocs", () => ({ rebuildDerivedDocs: mocks.rebuild }));

import { POST, REBUILD_RATE_LIMIT } from "./rebuild";

function request(query = ""): NextRequest {
  return new NextRequest(`https://example.test/api/directories/rebuild${query}`, {
    method: "POST",
    headers: { Authorization: "Bearer token" },
  });
}

describe("POST /api/directories/rebuild", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.user.mockResolvedValue({ uid: "u1", name: "인력", role: "worker", roles: ["worker"], teams: [] });
    mocks.rateLimit.mockResolvedValue(undefined);
    mocks.rebuild.mockResolvedValue({ workerDirectory: true, clientDirectory: false, holidayIndex: false });
  });

  it("한도 안이면 재생성한다 — 자가 치유 흐름 그대로", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ workerDirectory: true, clientDirectory: false, holidayIndex: false });
    expect(mocks.rateLimit).toHaveBeenCalledWith(expect.anything(), "directory-rebuild", "u1", expect.any(String), REBUILD_RATE_LIMIT);
    expect(mocks.rebuild).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ force: false }));
  });

  it("사용자별 한도는 한 시간에 몇 번 수준이다(페이지를 열 때 한 번 부르는 흐름은 닿지 않는다)", () => {
    expect(REBUILD_RATE_LIMIT.windowMs).toBe(60 * 60 * 1000);
    expect(REBUILD_RATE_LIMIT.maxAttempts).toBeGreaterThanOrEqual(3);
    expect(REBUILD_RATE_LIMIT.maxAttempts).toBeLessThanOrEqual(10);
  });

  it("달력이 보는 해를 실어 보내면 그 해의 색인 완전성까지 본다 (설계 D2-03)", async () => {
    const response = await POST(request("?holidayYears=2026,2025"));
    expect(response.status).toBe(200);
    expect(mocks.rebuild).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ holidayYears: [2025, 2026] }));
  });

  it.each(["20x5", "2025,2026,2027,2028,2029", "1990"])("해 형식·개수·범위가 틀리면 400이고 한도를 쓰지 않는다 — %s", async (years) => {
    const response = await POST(request(`?holidayYears=${years}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid-holiday-years" });
    expect(mocks.rateLimit).not.toHaveBeenCalled();
    expect(mocks.rebuild).not.toHaveBeenCalled();
  });

  it("한도를 넘으면 429이고 원본을 다시 읽지 않는다", async () => {
    mocks.rateLimit.mockRejectedValue(new Error("rate-limit-exceeded"));
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(mocks.rebuild).not.toHaveBeenCalled();
  });

  it.each([
    ["지원인력", false, ["worker"]],
    ["사회복지사", false, ["staff"]],
    ["주거코치", false, ["coach"]],
    ["관리자", true, ["admin"]],
    // 관리자 역할이 뒤에 있는 겸직도 관리자다(합집합).
    ["주거코치+관리자 겸직", true, ["coach", "admin"]],
  ])("강제 재생성(force=1)은 관리자만 — %s이면 force=%s", async (_label, force, roles) => {
    mocks.user.mockResolvedValue({ uid: "u1", name: "사용자", role: roles[0], roles, teams: [] });
    expect((await POST(request("?force=1"))).status).toBe(200);
    expect(mocks.rebuild).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ force }));
  });

  it("관리자의 강제 재생성도 같은 한도를 쓴다", async () => {
    mocks.user.mockResolvedValue({ uid: "a1", name: "관리자", role: "admin", roles: ["admin"], teams: [] });
    mocks.rateLimit.mockRejectedValue(new Error("rate-limit-exceeded"));
    expect((await POST(request("?force=1"))).status).toBe(429);
    expect(mocks.rebuild).not.toHaveBeenCalled();
  });
});
