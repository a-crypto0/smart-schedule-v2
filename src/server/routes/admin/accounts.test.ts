// src/server/routes/admin/accounts.test.ts
// 관리자 계정 추가 — 이미 있는 아이디는 409 `login-id-taken`(가입과 같은 계약). 오류 원문을 응답에서
// 지운 뒤(B5-017) 이 경우가 설명 없는 500 "Internal server error"가 되던 것을 막는다.
// Auth 계정을 만든 뒤 문서 커밋이 실패하면 그 Auth 계정을 지운다(아이디를 막는 고아 계정 방지 — 되돌리기마저 실패하면
// `account-consistency-repair-required`). 계정 불일치 점검(GET)은 Auth 전체(페이지를 끝까지)와 users 전체를 견줘 uid·종류만
// 돌려준다(A3-008). 역할 행렬은 `accountRoutes.access.test.ts`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  batchSet: vi.fn(),
  batchCommit: vi.fn(),
  rateLimit: vi.fn(),
  listUsers: vi.fn(),
  usersGet: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireAdmin: mocks.admin,
  getAdminAuth: () => ({ createUser: mocks.createUser, deleteUser: mocks.deleteUser, listUsers: mocks.listUsers }),
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id = "auto-id") => ({ id, path: `${name}/${id}` }), get: mocks.usersGet }),
    batch: () => ({ set: mocks.batchSet, commit: mocks.batchCommit }),
  }),
}));
vi.mock("@/server/directory/workerDirectory", () => ({ queueWorkerDirectoryUpdate: vi.fn() }));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rateLimit }));

import { GET, POST } from "./accounts";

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

  it("문서 커밋이 실패하면 만든 Auth 계정을 지운다 — 500 account-mutation-failed(아이디를 막는 고아 계정이 남지 않게)", async () => {
    mocks.createUser.mockResolvedValue({ uid: "new-uid" });
    mocks.batchCommit.mockRejectedValue(new Error("13 INTERNAL"));
    mocks.deleteUser.mockResolvedValue(undefined);
    const response = await POST(request(VALID));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-mutation-failed" } });
    expect(mocks.deleteUser.mock.calls).toEqual([["new-uid"]]);
  });

  it("Auth 계정 삭제마저 실패하면 운영자가 고쳐야 한다는 코드(account-consistency-repair-required)로 알린다", async () => {
    mocks.createUser.mockResolvedValue({ uid: "new-uid" });
    mocks.batchCommit.mockRejectedValue(new Error("13 INTERNAL"));
    mocks.deleteUser.mockRejectedValue(new Error("auth down"));
    const response = await POST(request(VALID));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-consistency-repair-required" } });
    expect(mocks.deleteUser.mock.calls).toEqual([["new-uid"]]);
  });
});

describe("GET /api/admin/accounts — Auth·users 불일치 점검", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin" });
  });

  const doc = (uid: string, data: Record<string, unknown>) => ({ id: uid, data: () => data });

  it("Auth 계정을 페이지 끝까지 받아 users와 견주고, uid·종류·이름만 돌려준다(이메일은 싣지 않는다)", async () => {
    mocks.listUsers
      .mockResolvedValueOnce({ users: [{ uid: "a", disabled: false, displayName: "가", email: "a@center.local" }], pageToken: "p2" })
      .mockResolvedValueOnce({ users: [{ uid: "b", disabled: true, displayName: "나" }, { uid: "c", disabled: false, displayName: "다" }] });
    mocks.usersGet.mockResolvedValue({ docs: [
      doc("a", { isActive: true, name: "가" }),
      doc("b", { isActive: true, name: "나" }),
      doc("d", { isActive: true, name: "라" }),
    ] });
    const response = await GET(new NextRequest("https://example.test/api/admin/accounts", { headers: { Authorization: "Bearer token" } }));
    expect(await response.json()).toEqual({
      consistent: false,
      issues: [
        { kind: "active-mismatch", uid: "b", name: "나" },
        { kind: "missing-firestore", uid: "c", name: "다" },
        { kind: "missing-auth", uid: "d", name: "라" },
      ],
    });
    expect(mocks.listUsers.mock.calls).toEqual([[1000, undefined], [1000, "p2"]]);
    expect(mocks.admin).toHaveBeenCalledWith("Bearer token", { checkRevoked: true });
  });

  it("어긋난 것이 없으면 consistent: true", async () => {
    mocks.listUsers.mockResolvedValue({ users: [{ uid: "a", disabled: false, displayName: "가" }] });
    mocks.usersGet.mockResolvedValue({ docs: [doc("a", { isActive: true, name: "가" })] });
    const response = await GET(new NextRequest("https://example.test/api/admin/accounts", { headers: { Authorization: "Bearer token" } }));
    expect(await response.json()).toEqual({ consistent: true, issues: [] });
  });

  it("관리자가 아니면 Auth·users를 읽지 않는다", async () => {
    mocks.admin.mockRejectedValue(new Error("admin-required"));
    const response = await GET(new NextRequest("https://example.test/api/admin/accounts", { headers: { Authorization: "Bearer token" } }));
    expect(response.status).toBe(403);
    expect(mocks.listUsers).not.toHaveBeenCalled();
    expect(mocks.usersGet).not.toHaveBeenCalled();
  });
});
