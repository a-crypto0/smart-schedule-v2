// src/server/routes/admin/users/[uid]/active.test.ts
// 계정 사용 중지·재개(A3-008 · A3-005) — 관리자 전용(역할 행렬은 `accountRoutes.access.test.ts`). Auth의 사용 중지와 사용자 문서의
// 활성 여부·인력 디렉터리 항목을 함께 바꾸고, 문서 쪽 커밋이 실패하면 먼저 바꾼 Auth를 되돌린다(두 저장소가 어긋나지 않게).
// 관리자 본인·마지막 관리자 사용 중지를 막지 않는 것은 대장 A3-016(미해결)이라 여기서 고정하지 않는다.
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
import { PATCH } from "./active";

function patch(uid: string, body: unknown): Promise<Response> {
  return PATCH(new NextRequest(`https://example.test/api/admin/users/${uid}/active`, {
    method: "PATCH",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ uid }) });
}

const directoryEntries = () => (fakeFirebase.docs.get("directories/workers")?.entries ?? {}) as Record<string, unknown>;

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.spyOn(console, "error").mockImplementation(() => {});
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("w1", ["worker"], { name: "김인력" });
  fakeFirebase.docs.set("directories/workers", { complete: true, entries: { w1: { name: "김인력", roles: ["worker"] } } });
});

describe("PATCH /api/admin/users/[uid]/active", () => {
  it("사용 중지 — Auth를 막고, 문서를 비활성으로, 디렉터리에서 빼고, 감사 로그를 남긴다", async () => {
    expect((await patch("w1", { isActive: false })).status).toBe(200);
    expect(fakeFirebase.authUsers.get("w1")?.disabled).toBe(true);
    expect(fakeFirebase.docs.get("users/w1")).toMatchObject({ isActive: false });
    expect(directoryEntries()).not.toHaveProperty("w1");
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "admin.user.active.update", resourceId: "w1" });
  });

  it("재개 — Auth를 풀고 디렉터리에 다시 넣는다", async () => {
    fakeFirebase.docs.set("users/w1", { ...fakeFirebase.docs.get("users/w1"), isActive: false });
    fakeFirebase.authUsers.set("w1", { uid: "w1", disabled: true });
    fakeFirebase.docs.set("directories/workers", { complete: true, entries: {} });
    expect((await patch("w1", { isActive: true })).status).toBe(200);
    expect(fakeFirebase.authUsers.get("w1")?.disabled).toBe(false);
    expect(directoryEntries()).toHaveProperty("w1", expect.objectContaining({ name: "김인력" }));
  });

  it("문서 커밋이 실패하면 Auth를 원래대로 되돌리고 500 account-mutation-failed — 문서·디렉터리도 그대로다", async () => {
    fakeFirebase.commitFailures.push({ match: (writes) => writes.some((write) => write.path === "users/w1"), error: new Error("13 INTERNAL") });
    const response = await patch("w1", { isActive: false });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-mutation-failed" } });
    expect(fakeFirebase.authUsers.get("w1")?.disabled).toBe(false);
    expect(fakeFirebase.docs.get("users/w1")).toMatchObject({ isActive: true });
    expect(directoryEntries()).toHaveProperty("w1");
  });

  it("되돌리기마저 실패하면 운영자가 고쳐야 한다는 코드(account-consistency-repair-required)로 알린다", async () => {
    fakeFirebase.commitFailures.push({ match: (writes) => writes.some((write) => write.path === "users/w1"), error: new Error("13 INTERNAL") });
    // 사용 중지(disabled: true)는 통과하고, 되돌리는 호출(disabled: false)만 실패한다.
    fakeFirebase.authFailures.push({ method: "updateUser", match: (_uid, detail) => (detail as { disabled?: boolean }).disabled === false, error: new Error("auth down") });
    const response = await patch("w1", { isActive: false });
    expect(await response.json()).toEqual({ error: "account-consistency-repair-required" });
  });

  it("없는 계정은 404 user-not-found — Auth를 건드리지 않는다", async () => {
    const response = await patch("nobody", { isActive: false });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 404, body: { error: "user-not-found" } });
    expect(fakeFirebase.authCalls).toEqual([]);
    expect(fakeFirebase.writes).toEqual([]);
  });

  it.each([["false"], [0], [null]])("활성 여부 %j는 400 — 아무것도 바꾸지 않는다", async (isActive) => {
    expect((await patch("w1", { isActive })).status).toBe(400);
    expect(fakeFirebase.authCalls).toEqual([]);
    expect(fakeFirebase.writes).toEqual([]);
  });
});
