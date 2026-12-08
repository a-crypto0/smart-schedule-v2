// src/server/routes/account/password.test.ts
// 본인 비밀번호 변경 — 임시 비밀번호 계정만 통과하는 경로이고, 최근 로그인한 세션만 바꿀 수 있다(B5-005).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { RECENT_LOGIN_MAX_AGE_MINUTES } from "@/domain/access/recentLogin";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  updateUser: vi.fn(),
  batchUpdate: vi.fn(),
  batchSet: vi.fn(),
  batchCommit: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminAuth: () => ({ updateUser: mocks.updateUser }),
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id = "auto-id") => ({ id, path: `${name}/${id}` }) }),
    batch: () => ({ update: mocks.batchUpdate, set: mocks.batchSet, commit: mocks.batchCommit }),
  }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rateLimit }));

import { POST } from "./password";

const NOW = Date.parse("2026-11-10T03:00:00.000Z");
const nowSeconds = Math.floor(NOW / 1000);

function request(body: string = JSON.stringify({ newPassword: "새비밀번호123" })): NextRequest {
  return new NextRequest("https://example.test/api/account/password", {
    method: "POST",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body,
  });
}

function actor(authTime: number) {
  return { uid: "u1", name: "김지원", role: "worker", roles: ["worker"], teams: [], authTime };
}

describe("POST /api/account/password", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    mocks.user.mockResolvedValue(actor(nowSeconds - 60));
    mocks.batchCommit.mockResolvedValue(undefined);
  });

  it("임시 비밀번호 계정도 통과시키되 토큰 폐기를 확인한다", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.user).toHaveBeenCalledWith("Bearer token", { allowMustChangePassword: true, checkRevoked: true });
    expect(mocks.updateUser).toHaveBeenCalledWith("u1", { password: "새비밀번호123" });
    expect(mocks.batchUpdate).toHaveBeenCalledWith(expect.objectContaining({ path: "users/u1" }), { mustChangePassword: false });
  });

  it(`로그인한 지 ${RECENT_LOGIN_MAX_AGE_MINUTES}분이 넘은 세션은 403 recent-login-required — 비밀번호를 바꾸지 않는다`, async () => {
    mocks.user.mockResolvedValue(actor(nowSeconds - RECENT_LOGIN_MAX_AGE_MINUTES * 60 - 1));
    const response = await POST(request());
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error).toBe("recent-login-required");
    expect(body.message).toContain("다시 로그인");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.rateLimit).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("문턱 안이면 바꾼다(고령 사용자가 두 번 입력하는 시간)", async () => {
    mocks.user.mockResolvedValue(actor(nowSeconds - RECENT_LOGIN_MAX_AGE_MINUTES * 60 + 5));
    expect((await POST(request())).status).toBe(200);
  });

  it.each([
    [5, 400], [6, 200], [128, 200], [129, 400],
  ])("새 비밀번호 %i자는 %i — 가입과 같은 길이 규칙(6~128자)", async (length, status) => {
    const response = await POST(request(JSON.stringify({ newPassword: "a".repeat(length) })));
    expect(response.status).toBe(status);
    if (status === 400) expect(await response.json()).toEqual({ error: "invalid-password" });
  });

  it("새 비밀번호가 문자열이 아니면 400 invalid-password", async () => {
    const response = await POST(request(JSON.stringify({ newPassword: 123456 })));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-password" });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("본문이 null이면 TypeError 500이 아니라 400", async () => {
    const response = await POST(request("null"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-json" });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("임시 표시·변경 이력 기록이 한 번 실패하면 새 배치로 한 번 더 쓴다(E69)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.batchCommit.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce(undefined);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.updateUser).toHaveBeenCalledTimes(1);
    expect(mocks.batchCommit).toHaveBeenCalledTimes(2);
    expect(mocks.batchUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.batchSet).toHaveBeenCalledTimes(2);
  });

  it("다시 써도 실패하면 500 password-changed-record-failed — 비밀번호는 이미 바뀌었다(E69)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.batchCommit.mockRejectedValue(new Error("unavailable"));
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "password-changed-record-failed" });
    expect(mocks.updateUser).toHaveBeenCalledWith("u1", { password: "새비밀번호123" });
    expect(mocks.batchCommit).toHaveBeenCalledTimes(2);
  });

  it("Auth가 거부하면 기록을 쓰지 않는다(임시 표시가 풀리지 않는다)", async () => {
    mocks.updateUser.mockRejectedValue(new Error("auth/internal-error"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("인증 경계의 거부(폐기된 토큰 등)는 그대로 전달한다", async () => {
    mocks.user.mockRejectedValue(new Error("invalid-token"));
    expect((await POST(request())).status).toBe(401);
  });
});
