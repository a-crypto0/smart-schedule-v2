// src/server/routes/admin/reset-password.test.ts
// 비밀번호 재설정 경로 — 행위자 역할 × 대상 겸직 × 담당 공유. 사회복지사가 worker를 겸한
// 계정을 재설정해 응답의 임시 비밀번호로 겸한 역할의 권한을 얻던 사고(A3-001)를 막는다
// (admin·staff 겸직은 관리자 탈취, coach 겸직은 staff에게 막아 둔 전 대상자 검색·근무 열람). 담당 공유는 **활성** 대상자만 센다 —
// 소속·메모 수정과 같은 술어(`staffLinkedToWorker`, 설계 D3-05).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  editor: vi.fn(),
  userGet: vi.fn(),
  clientsGet: vi.fn(),
  clientWheres: [] as unknown[][],
  updateUser: vi.fn(),
  revokeRefreshTokens: vi.fn(),
  batchUpdate: vi.fn(),
  batchSet: vi.fn(),
  batchDelete: vi.fn(),
  batchCommit: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.editor,
  getAdminAuth: () => ({ updateUser: mocks.updateUser, revokeRefreshTokens: mocks.revokeRefreshTokens }),
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id = "auto-id") => ({ id, path: `${name}/${id}`, get: mocks.userGet }),
      where: function where(...condition: unknown[]) {
        mocks.clientWheres.push(condition);
        return { where, get: mocks.clientsGet };
      },
    }),
    batch: () => ({
      update: mocks.batchUpdate,
      set: mocks.batchSet,
      delete: mocks.batchDelete,
      commit: mocks.batchCommit,
    }),
  }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rateLimit }));
vi.mock("@/server/firebase/firestore", () => ({ FieldValue: { delete: () => "<delete>" } }));

import { POST } from "./reset-password";

const STAFF = { uid: "staff1", name: "직원", role: "staff" as const };
const ADMIN = { uid: "admin1", name: "관리자", role: "admin" as const };

function request(uid = "target1"): NextRequest {
  return new NextRequest("https://example.test/api/admin/reset-password", {
    method: "POST",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify({ uid }),
  });
}

function targetDoc(roles: UserRole[]) {
  return { exists: true, data: () => ({ name: "대상", role: roles[0], roles, isActive: true }) };
}

/** 사회복지사 담당 대상자 문서 — target1이 함께 배정됐는지(공유)·그 대상자가 활성인지를 정한다. */
function myClients(shared: boolean, isActive = true) {
  const assignedStaffIds = shared ? ["staff1", "target1"] : ["staff1", "someone-else"];
  return { docs: [{ data: () => ({ assignedStaffIds, isActive }) }] };
}

describe("POST /api/admin/reset-password", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.clientWheres.length = 0;
    mocks.editor.mockResolvedValue(STAFF);
    mocks.clientsGet.mockResolvedValue(myClients(true));
    mocks.batchCommit.mockResolvedValue(undefined);
    mocks.updateUser.mockResolvedValue({});
    mocks.revokeRefreshTokens.mockResolvedValue(undefined);
    mocks.rateLimit.mockResolvedValue(undefined);
  });

  it.each<[string, UserRole[]]>([
    ["admin+worker", ["admin", "worker"]],
    ["staff+worker", ["staff", "worker"]],
    ["coach+worker", ["coach", "worker"]],
  ])("사회복지사는 담당을 공유해도 %s 겸직 계정을 재설정할 수 없다", async (_label, roles) => {
    mocks.userGet.mockResolvedValue(targetDoc(roles));

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "worker-target-required" });
    // 비밀번호·문서·감사 로그 어느 것도 바뀌지 않아야 한다.
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.revokeRefreshTokens).not.toHaveBeenCalled();
    expect(mocks.batchUpdate).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("사회복지사는 담당을 공유하는 순수 지원인력을 재설정하고 기존 세션을 끊는다", async () => {
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));

    const response = await POST(request());

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.newPassword).toMatch(/^.{16}$/);
    expect(mocks.batchUpdate).toHaveBeenCalledWith(expect.objectContaining({ path: "users/target1" }), { mustChangePassword: true });
    expect(mocks.updateUser).toHaveBeenCalledWith("target1", { password: body.newPassword });
    expect(mocks.revokeRefreshTokens).toHaveBeenCalledWith("target1");
    // 행위자 토큰도 폐기 여부를 확인한다 — 재설정을 당한 사회복지사의 옛 토큰으로 남을 재설정하지 못하게(B5-005).
    expect(mocks.editor).toHaveBeenCalledWith("Bearer token", { checkRevoked: true });
    // 비밀번호를 바꾼 뒤에 세션을 끊어야 옛 비밀번호로 다시 받은 토큰이 남지 않는다.
    expect(mocks.updateUser.mock.invocationCallOrder[0]).toBeLessThan(mocks.revokeRefreshTokens.mock.invocationCallOrder[0]);
  });

  it("담당 공유는 그 사회복지사의 활성 담당 대상자에서 찾는다 — 쿼리에 활성 조건을 건다", async () => {
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));

    expect((await POST(request())).status).toBe(200);
    expect(mocks.clientWheres).toEqual([["assignedStaffIds", "array-contains", "staff1"], ["isActive", "==", true]]);
  });

  it("지운(비활성) 대상자로만 이어진 지원인력은 재설정할 수 없다 — 지운 대상자는 사회복지사에게 없는 대상자다(설계 D3-05)", async () => {
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));
    mocks.clientsGet.mockResolvedValue(myClients(true, false));

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "unassigned-client" });
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("사회복지사는 담당을 공유하지 않는 지원인력을 재설정할 수 없다", async () => {
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));
    mocks.clientsGet.mockResolvedValue(myClients(false));

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "unassigned-client" });
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it.each<[string, UserRole[]]>([
    ["admin+worker", ["admin", "worker"]],
    ["staff+worker", ["staff", "worker"]],
    ["coach+worker", ["coach", "worker"]],
  ])("관리자는 담당과 무관하게 %s 겸직 계정을 재설정한다", async (_label, roles) => {
    mocks.editor.mockResolvedValue(ADMIN);
    mocks.userGet.mockResolvedValue(targetDoc(roles));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(mocks.clientsGet).not.toHaveBeenCalled();
    expect(mocks.updateUser).toHaveBeenCalledWith("target1", { password: expect.any(String) });
    expect(mocks.revokeRefreshTokens).toHaveBeenCalledWith("target1");
  });

  it("세션 끊기가 실패해도 이미 바뀐 비밀번호는 돌려주고 오류를 기록한다", async () => {
    // 여기서 실패로 끝내면 아무도 새 비밀번호를 모르는 계정이 남는다.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));
    mocks.revokeRefreshTokens.mockRejectedValue(new Error("auth/internal-error"));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect((await response.json()).newPassword).toMatch(/^.{16}$/);
    expect(consoleError).toHaveBeenCalledWith(
      "Password reset succeeded but revoking sessions failed",
      expect.objectContaining({ uid: "target1" }),
    );
    consoleError.mockRestore();
  });

  it("비밀번호 변경이 실패하면 문서를 되돌리고 세션은 건드리지 않는다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.userGet.mockResolvedValue(targetDoc(["worker"]));
    mocks.updateUser.mockRejectedValue(new Error("auth/internal-error"));

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "account-mutation-failed" });
    expect(mocks.batchCommit).toHaveBeenCalledTimes(2); // 재설정 + 보상
    expect(mocks.revokeRefreshTokens).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
