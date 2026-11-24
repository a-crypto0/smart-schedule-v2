// src/server/routes/admin/users/[uid].test.ts
// 계정 수정 경로의 소속·메모 — 사회복지사는 순수 지원인력만 고친다. worker를 겸한 admin·staff·coach
// 계정은 비밀번호 재설정(A3-001)과 같은 기준으로 관리자만 다룬다(A3-055). 이름·역할·팀은 관리자 전용이고
// (사회복지사는 대상 문서를 읽기 전에 막힌다) 본인의 관리자 역할은 뺄 수 없다(A3-008). 역할 행렬은 `accountRoutes.access.test.ts`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  editor: vi.fn(),
  userGet: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  batchUpdate: vi.fn(),
  batchSet: vi.fn(),
  batchCommit: vi.fn(),
  directoryUpdate: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.editor,
  getAdminAuth: () => ({ getUser: mocks.getUser, updateUser: mocks.updateUser }),
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id = "auto-id") => ({ id, path: `${name}/${id}`, get: mocks.userGet }),
    }),
    batch: () => ({ update: mocks.batchUpdate, set: mocks.batchSet, commit: mocks.batchCommit }),
  }),
}));
vi.mock("@/server/directory/workerDirectory", () => ({ queueWorkerDirectoryUpdate: mocks.directoryUpdate }));

import { PATCH } from "./[uid]";

const STAFF = { uid: "staff1", name: "직원", role: "staff" as const };
const ADMIN = { uid: "admin1", name: "관리자", role: "admin" as const };

function patch(body: Record<string, unknown>, uid = "target1") {
  const request = new NextRequest(`https://example.test/api/admin/users/${uid}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return PATCH(request, { params: Promise.resolve({ uid }) });
}

function targetDoc(roles: UserRole[]) {
  return { exists: true, data: () => ({ name: "대상", role: roles[0], roles, isActive: true }) };
}

describe("PATCH /api/admin/users/[uid] — 소속·메모", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editor.mockResolvedValue(STAFF);
    mocks.batchCommit.mockResolvedValue(undefined);
  });

  it.each<[string, UserRole[]]>([
    ["admin+worker", ["admin", "worker"]],
    ["staff+worker", ["staff", "worker"]],
    ["coach+worker", ["coach", "worker"]],
  ])("사회복지사는 %s 겸직 계정의 소속·메모를 고칠 수 없다", async (_label, roles) => {
    mocks.userGet.mockResolvedValue(targetDoc(roles));

    const response = await patch({ organizations: ["가기관"], memo: "바꾼 메모" });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "worker-target-required" });
    expect(mocks.batchUpdate).not.toHaveBeenCalled();
    expect(mocks.directoryUpdate).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("사회복지사는 순수 지원인력의 소속·메모를 고친다", async () => {
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));

    const response = await patch({ organizations: ["가기관"], memo: "  수요일 17시까지  " });

    expect(response.status).toBe(200);
    expect(mocks.batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: "users/target1" }),
      { organizations: ["가기관"], memo: "수요일 17시까지" },
    );
    expect(mocks.directoryUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.batchCommit).toHaveBeenCalledTimes(1);
    // 계정 관리(/api/admin/*)는 민감 경로 — 재설정·비활성으로 폐기된 토큰을 Auth 백엔드에 확인한다(B5-005).
    expect(mocks.editor).toHaveBeenCalledWith("Bearer token", { checkRevoked: true });
  });

  it("관리자는 겸직 계정의 소속·메모도 고친다", async () => {
    mocks.editor.mockResolvedValue(ADMIN);
    mocks.userGet.mockResolvedValue(targetDoc(["admin", "worker"]));

    const response = await patch({ memo: "관리자 메모" });

    expect(response.status).toBe(200);
    expect(mocks.batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: "users/target1" }),
      { memo: "관리자 메모" },
    );
    expect(mocks.batchCommit).toHaveBeenCalledTimes(1);
  });
});

describe("PATCH /api/admin/users/[uid] — 이름·역할·팀(관리자 전용)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.editor.mockResolvedValue(ADMIN);
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));
    mocks.getUser.mockResolvedValue({ uid: "target1", displayName: "대상" });
    mocks.batchCommit.mockResolvedValue(undefined);
  });

  it.each([
    ["이름", { name: "새 이름" }],
    ["역할", { roles: ["admin"] }],
    ["팀", { teams: ["1팀"] }],
  ])("사회복지사가 %s을 보내면 403 admin-required — 대상 문서를 읽기 전에 막는다(소속·메모를 함께 보내도)", async (_label, body) => {
    mocks.editor.mockResolvedValue(STAFF);
    const response = await patch({ ...body, memo: "메모" });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 403, body: { error: "admin-required" } });
    expect(mocks.userGet).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("관리자는 역할을 정규화해 대표 역할과 함께, 팀은 정제해 싣는다", async () => {
    const response = await patch({ roles: ["worker", "coach", "bogus", "coach"], teams: [" 1팀 ", "1팀", ""] });
    expect(response.status).toBe(200);
    expect(mocks.batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: "users/target1" }),
      { roles: ["coach", "worker"], role: "coach", teams: ["1팀"] },
    );
  });

  it("관리자 본인의 관리자 역할은 뺄 수 없다 — 400 cannot-remove-own-admin(셀프 잠금 방지)", async () => {
    const response = await patch({ roles: ["staff"] }, ADMIN.uid);
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "cannot-remove-own-admin" } });
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it.each([[[]], [["bogus"]]])("역할 %j는 400 invalid-roles", async (roles) => {
    expect((await patch({ roles })).status).toBe(400);
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("바꿀 필드가 없으면 400 invalid-empty-update, 없는 계정은 404 user-not-found", async () => {
    expect(await (await patch({ unknown: 1 })).json()).toEqual({ error: "invalid-empty-update" });
    mocks.userGet.mockResolvedValue({ exists: false, data: () => undefined });
    const missing = await patch({ memo: "메모" });
    expect({ status: missing.status, body: await missing.json() }).toEqual({ status: 404, body: { error: "user-not-found" } });
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("이름은 Auth 표시 이름도 바꾸고, 문서 커밋이 실패하면 옛 표시 이름으로 되돌린다 — 500 account-mutation-failed", async () => {
    mocks.batchCommit.mockRejectedValue(new Error("13 INTERNAL"));
    const response = await patch({ name: "  새 이름 " });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-mutation-failed" } });
    expect(mocks.updateUser.mock.calls).toEqual([["target1", { displayName: "새 이름" }], ["target1", { displayName: "대상" }]]);
  });
});
