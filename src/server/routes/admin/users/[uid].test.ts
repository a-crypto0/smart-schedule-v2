// src/server/routes/admin/users/[uid].test.ts
// 계정 수정 경로의 소속·메모 — 사회복지사는 순수 지원인력만 고친다. worker를 겸한 admin·staff·coach
// 계정은 비밀번호 재설정(A3-001)과 같은 기준으로 관리자만 다룬다(A3-055).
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
