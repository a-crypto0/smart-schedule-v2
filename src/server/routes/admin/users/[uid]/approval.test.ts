// src/server/routes/admin/users/[uid]/approval.test.ts
// 가입 신청 승인·거절(A3-008 · A3-005) — 관리자 전용(역할 행렬은 `accountRoutes.access.test.ts`), 승인 대기 계정만.
// 승인은 Auth를 풀고 문서를 활성·승인으로(역할 조정은 `normalizeRoles` — 빈 결과는 400), 인력 디렉터리에 넣고, 문서 커밋이 실패하면 푼
// Auth를 다시 막는다. 거절은 문서·Auth를 지워 아이디를 다시 쓰게 하고, Auth 삭제가 실패하면 지운 문서·디렉터리를 되돌린다(두 저장소가
// 어긋나지 않게 — 되돌리기마저 실패하면 `account-consistency-repair-required`).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { POST } from "./approval";

function post(uid: string, body: unknown): Promise<Response> {
  return POST(new NextRequest(`https://example.test/api/admin/users/${encodeURIComponent(uid)}/approval`, {
    method: "POST",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ uid }) });
}

const PENDING = { name: "신청자", loginId: "newbie", role: "worker", roles: ["worker"], isActive: false, approvalStatus: "pending" };
const directoryEntries = () => (fakeFirebase.docs.get("directories/workers")?.entries ?? {}) as Record<string, unknown>;

async function expectUnchanged(response: Response, status: number, code: string) {
  expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
  expect(fakeFirebase.writes).toEqual([]);
  expect(fakeFirebase.authCalls.filter((call) => !call.startsWith("getUser"))).toEqual([]);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.spyOn(console, "error").mockImplementation(() => {});
  seedFakeUser("admin", ["admin"]);
  fakeFirebase.docs.set("users/p1", PENDING);
  fakeFirebase.authUsers.set("p1", { uid: "p1", email: "newbie@center.local", disabled: true });
  fakeFirebase.docs.set("directories/workers", { complete: true, entries: {} });
});

describe("POST /api/admin/users/[uid]/approval", () => {
  it("승인 — Auth를 풀고, 활성·승인으로 바꾸고(역할은 그대로), 인력 디렉터리에 넣고, 감사 로그를 남긴다", async () => {
    expect((await post("p1", { action: "approve" })).status).toBe(200);
    expect(fakeFirebase.authUsers.get("p1")?.disabled).toBe(false);
    expect(fakeFirebase.docs.get("users/p1")).toMatchObject({ isActive: true, approvalStatus: "approved", approvedBy: "admin", roles: ["worker"] });
    expect(directoryEntries()).toHaveProperty("p1", expect.objectContaining({ name: "신청자" }));
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "admin.signup.approve", resourceId: "p1" });
  });

  it("승인하며 역할을 고치면 정규화한 역할과 대표 역할을 싣는다", async () => {
    expect((await post("p1", { action: "approve", roles: ["coach", "worker", "coach"] })).status).toBe(200);
    expect(fakeFirebase.docs.get("users/p1")).toMatchObject({ roles: ["coach", "worker"], role: "coach" });
  });

  it.each([[[]], [["bogus"]], [["worker", "bogus"]], [null]])("승인 역할 %j는 400 invalid-roles — 아무것도 바꾸지 않는다", async (roles) => {
    await expectUnchanged(await post("p1", { action: "approve", roles }), 400, "invalid-roles");
    expect(fakeFirebase.authUsers.get("p1")?.disabled).toBe(true);
  });

  it("거절 — 문서와 Auth 계정을 지우고(아이디 재사용) 디렉터리에서도 빼며, 감사 로그를 남긴다", async () => {
    fakeFirebase.docs.set("directories/workers", { complete: true, entries: { p1: { name: "신청자" } } });
    expect((await post("p1", { action: "reject" })).status).toBe(200);
    expect(fakeFirebase.docs.has("users/p1")).toBe(false);
    expect(fakeFirebase.authUsers.has("p1")).toBe(false);
    expect(directoryEntries()).not.toHaveProperty("p1");
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "admin.signup.reject", resourceId: "p1" });
  });

  it("거절 중 Auth 삭제가 실패하면 지운 문서를 되돌리고 감사 로그를 지운다 — 500 account-mutation-failed", async () => {
    fakeFirebase.authFailures.push({ method: "deleteUser", error: new Error("auth down") });
    const response = await post("p1", { action: "reject" });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-mutation-failed" } });
    expect(fakeFirebase.docs.get("users/p1")).toEqual(PENDING);
    expect([...fakeFirebase.docs.keys()].filter((path) => path.startsWith("auditLogs/"))).toEqual([]);
  });

  it("승인 중 문서 커밋이 실패하면 먼저 푼 Auth를 다시 막는다 — 500 account-mutation-failed, 문서·디렉터리는 승인 대기 그대로", async () => {
    fakeFirebase.commitFailures.push({ match: (writes) => writes.some((write) => write.path === "users/p1"), error: new Error("13 INTERNAL") });
    const response = await post("p1", { action: "approve" });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-mutation-failed" } });
    expect(fakeFirebase.authUsers.get("p1")?.disabled).toBe(true);
    expect(fakeFirebase.authCalls).toEqual(["getUser p1", 'updateUser p1 {"disabled":false}', 'updateUser p1 {"disabled":true}']);
    expect(fakeFirebase.docs.get("users/p1")).toEqual(PENDING);
    expect(directoryEntries()).not.toHaveProperty("p1");
    expect(fakeFirebase.writes).toEqual([]);
  });

  it("승인을 되돌리는 Auth 호출마저 실패하면 운영자가 고쳐야 한다는 코드(account-consistency-repair-required)로 알린다", async () => {
    fakeFirebase.commitFailures.push({ match: (writes) => writes.some((write) => write.path === "users/p1"), error: new Error("13 INTERNAL") });
    // 승인(disabled: false)은 통과하고, 되돌리는 호출(disabled: true)만 실패한다.
    fakeFirebase.authFailures.push({ method: "updateUser", match: (_uid, detail) => (detail as { disabled?: boolean }).disabled === true, error: new Error("auth down") });
    const response = await post("p1", { action: "approve" });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-consistency-repair-required" } });
  });

  it("승인 대기가 아닌 계정은 409 signup-not-pending — 이미 쓰는 계정을 지우거나 바꾸지 않는다", async () => {
    seedFakeUser("w1", ["worker"], { approvalStatus: "approved" });
    await expectUnchanged(await post("w1", { action: "reject" }), 409, "signup-not-pending");
    expect(fakeFirebase.docs.has("users/w1")).toBe(true);
    seedFakeUser("legacy", ["worker"]);
    await expectUnchanged(await post("legacy", { action: "approve" }), 409, "signup-not-pending");
  });

  it("없는 계정은 404 user-not-found", async () => {
    await expectUnchanged(await post("nobody", { action: "approve" }), 404, "user-not-found");
  });

  it.each([["delete"], [undefined]])("동작 %j는 400 invalid-action", async (action) => {
    await expectUnchanged(await post("p1", { action }), 400, "invalid-action");
  });

  it.each([["a/b"], ["__x__"]])("경로의 uid %j는 400 invalid-uid — 아무것도 읽지 않는다(예전에는 SDK 경로 오류로 500)", async (uid) => {
    fakeFirebase.log.length = 0;
    await expectUnchanged(await post(uid, { action: "approve" }), 400, "invalid-uid");
    expect(fakeFirebase.log.filter((entry) => entry !== "get users/admin" && entry !== "get systemOperations/data-reset")).toEqual([]);
    expect(fakeFirebase.authCalls).toEqual([]);
  });
});
