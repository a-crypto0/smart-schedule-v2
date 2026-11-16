// src/server/routes/admin/accounts.test.ts
// 관리자 계정 추가 — 이미 있는 아이디는 409 `login-id-taken`(가입과 같은 계약). 오류 원문을 응답에서
// 지운 뒤(B5-017) 이 경우가 설명 없는 500 "Internal server error"가 되던 것을 막는다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  batchSet: vi.fn(),
  batchCommit: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireAdmin: mocks.admin,
  getAdminAuth: () => ({ createUser: mocks.createUser, deleteUser: mocks.deleteUser }),
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id = "auto-id") => ({ id, path: `${name}/${id}` }) }),
    batch: () => ({ set: mocks.batchSet, commit: mocks.batchCommit }),
  }),
}));
vi.mock("@/server/directory/workerDirectory", () => ({ queueWorkerDirectoryUpdate: vi.fn() }));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rateLimit }));

import { POST } from "./accounts";

function request(body: Record<string, unknown>): NextRequest {
  return new NextRequest("https://example.test/api/admin/accounts", {
    method: "POST",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const VALID = { loginId: "worker01", password: "secret12", name: "새 인력", roles: ["worker"] };

describe("POST /api/admin/accounts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin" });
    mocks.rateLimit.mockResolvedValue(undefined);
    mocks.batchCommit.mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("이미 쓰는 아이디는 409 login-id-taken — 원문 대신 화면이 아는 코드로", async () => {
    mocks.createUser.mockRejectedValue(Object.assign(
      new Error("The email address is already in use by another account."),
      { code: "auth/email-already-exists" },
    ));
    const response = await POST(request(VALID));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "login-id-taken" });
    // Auth 계정이 만들어지지 않았으니 문서·감사 기록도 쓰지 않는다.
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("그 밖의 Auth 오류는 원문 없이 500", async () => {
    mocks.createUser.mockRejectedValue(Object.assign(new Error("Internal backend error: project-x"), { code: "auth/internal-error" }));
    const response = await POST(request(VALID));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("project-x");
  });

  it("역할은 roles로만 받는다 — 옛 단일 role만 보내면 400 invalid-roles이고 계정을 만들지 않는다", async () => {
    const { roles: _roles, ...withoutRoles } = VALID;
    const response = await POST(request({ ...withoutRoles, role: "worker" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-roles" });
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("성공하면 uid를 돌려준다", async () => {
    mocks.createUser.mockResolvedValue({ uid: "new-uid" });
    const response = await POST(request(VALID));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, uid: "new-uid" });
  });
});
