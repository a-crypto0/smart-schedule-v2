// src/server/routes/admin/users/[uid]/active.test.ts
// 계정 사용 중지·재개(A3-008 · A3-005) — 관리자 전용(역할 행렬은 `accountRoutes.access.test.ts`). Auth의 사용 중지와 사용자 문서의
// 활성 여부·인력 디렉터리 항목을 함께 바꾸고, 문서 쪽 커밋이 실패하면 먼저 바꾼 Auth를 되돌린다(두 저장소가 어긋나지 않게).
// 관리자 안전장치(B5-015 · A3-016): 본인은 끌 수 없고(400 cannot-deactivate-self — 아무것도 읽지 않는다), 마지막 활성 관리자는 끌 수 없다
// (409 cannot-remove-last-admin — 남은 관리자를 쓰기와 같은 트랜잭션에서 센다, 막히면 먼저 바꾼 Auth를 되돌린다). 경로의 uid 형식이 틀리면 400.
// 승인 대기 계정은 켜지 않는다(409 account-pending-approval — 설계 D4-02 ⑤).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeAuthModule, fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { PATCH } from "./active";

function patch(uid: string, body: unknown, authorization = "Bearer admin"): Promise<Response> {
  return PATCH(new NextRequest(`https://example.test/api/admin/users/${encodeURIComponent(uid)}/active`, {
    method: "PATCH",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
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

afterEach(() => vi.restoreAllMocks());

describe("PATCH /api/admin/users/[uid]/active", () => {
  it("사용 중지 — Auth를 막고, 문서를 비활성으로, 디렉터리에서 빼고, 감사 로그를 남긴다", async () => {
    expect((await patch("w1", { isActive: false })).status).toBe(200);
    expect(fakeFirebase.authUsers.get("w1")?.disabled).toBe(true);
    expect(fakeFirebase.docs.get("users/w1")).toMatchObject({ isActive: false });
    expect(directoryEntries()).not.toHaveProperty("w1");
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "admin.user.active.update", resourceId: "w1" });
    // 디렉터리에서 빠지면 명세의 이름이 사본이 된다 — 명세 캐시의 이름 게이트를 같은 트랜잭션에서 올린다(설계 D3-04).
    expect(fakeWritesTo("reportSources/workerNames-all")).toHaveLength(1);
  });

  it("재개 — Auth를 풀고 디렉터리에 다시 넣는다", async () => {
    fakeFirebase.docs.set("users/w1", { ...fakeFirebase.docs.get("users/w1"), isActive: false });
    fakeFirebase.authUsers.set("w1", { uid: "w1", disabled: true });
    fakeFirebase.docs.set("directories/workers", { complete: true, entries: {} });
    expect((await patch("w1", { isActive: true })).status).toBe(200);
    expect(fakeFirebase.authUsers.get("w1")?.disabled).toBe(false);
    expect(directoryEntries()).toHaveProperty("w1", expect.objectContaining({ name: "김인력" }));
    expect(fakeWritesTo("reportSources/workerNames-all")).toHaveLength(1);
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

  it("승인 대기 계정은 켜지 않는다 — 409 account-pending-approval, Auth도 문서도 그대로(설계 D4-02 ⑤ — 가입 승인으로만)", async () => {
    seedFakeUser("applicant", ["worker"], { isActive: false, approvalStatus: "pending" });
    fakeFirebase.authUsers.set("applicant", { uid: "applicant", disabled: true });
    const response = await patch("applicant", { isActive: true });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 409, body: { error: "account-pending-approval" } });
    expect(fakeFirebase.authCalls.filter((call) => call.startsWith("updateUser"))).toEqual([]);
    expect(fakeFirebase.writes).toEqual([]);
    expect(fakeFirebase.docs.get("users/applicant")).toMatchObject({ isActive: false, approvalStatus: "pending" });
  });

  it.each([["false"], [0], [null]])("활성 여부 %j는 400 — 아무것도 바꾸지 않는다", async (isActive) => {
    expect((await patch("w1", { isActive })).status).toBe(400);
    expect(fakeFirebase.authCalls).toEqual([]);
    expect(fakeFirebase.writes).toEqual([]);
  });
});

/** 인증 경계가 읽는 것(본인 사용자 문서·점검 플래그) 밖의 읽기·쓰기 기록. */
const routeLog = (actor = "admin") => fakeFirebase.log.filter((entry) => entry !== `get users/${actor}` && entry !== "get systemOperations/data-reset");

/**
 * 이 요청이 대상 Auth를 바꾼 직후 **다른 요청이** 행위자를 사용 중지한 것과 같은 상태를 만든다 — 두 관리자가 서로를 거의 동시에 끄는 경합.
 * 인증 경계는 이미 통과했으므로 남은 판정은 트랜잭션 안에서 다시 센 활성 관리자 수뿐이다.
 */
const fakeAuth = fakeAuthModule.getAuth();
const realUpdateUser = fakeAuth.updateUser;
function deactivateActorWhenAuthChanges(targetUid: string, actor = "admin") {
  vi.spyOn(fakeAuth, "updateUser").mockImplementation(async (uid, props) => {
    const result = await realUpdateUser(uid, props);
    if (uid === targetUid && props.disabled === true) {
      fakeFirebase.docs.set(`users/${actor}`, { ...fakeFirebase.docs.get(`users/${actor}`), isActive: false });
    }
    return result;
  });
}

describe("PATCH /api/admin/users/[uid]/active — 관리자 안전장치(B5-015)", () => {
  beforeEach(() => {
    seedFakeUser("admin2", ["admin"], { name: "부관리자" });
  });

  it("관리자 본인은 끌 수 없다 — 400 cannot-deactivate-self, 대상 문서도 Auth도 건드리지 않는다", async () => {
    fakeFirebase.log.length = 0;
    const response = await patch("admin", { isActive: false });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "cannot-deactivate-self" } });
    expect(routeLog()).toEqual([]);
    expect(fakeFirebase.authCalls).toEqual([]);
    expect(fakeFirebase.docs.get("users/admin")).toMatchObject({ isActive: true });
  });

  it("관리자 본인을 켜는 요청(이미 켜져 있다)은 막지 않는다", async () => {
    expect((await patch("admin", { isActive: true })).status).toBe(200);
  });

  it("다른 관리자는 끈다 — 남은 활성 관리자(행위자)가 있다", async () => {
    expect((await patch("admin2", { isActive: false })).status).toBe(200);
    expect(fakeFirebase.docs.get("users/admin2")).toMatchObject({ isActive: false });
    expect(fakeFirebase.authUsers.get("admin2")?.disabled).toBe(true);
  });

  it("마지막 활성 관리자는 끌 수 없다 — 다른 요청이 행위자를 먼저 껐으면 409 cannot-remove-last-admin, Auth도 되돌린다", async () => {
    deactivateActorWhenAuthChanges("admin2");
    const response = await patch("admin2", { isActive: false });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 409, body: { error: "cannot-remove-last-admin" } });
    expect(fakeFirebase.docs.get("users/admin2")).toMatchObject({ isActive: true });
    expect(fakeFirebase.authUsers.get("admin2")?.disabled).toBe(false);
    expect(fakeFirebase.writes).toEqual([]);
  });

  it("비활성 관리자·승인 대기 계정은 세지 않고, 역할이 앞에 오지 않은 겸직·옛 `role`만 있는 관리자 문서는 센다", async () => {
    deactivateActorWhenAuthChanges("admin2");
    seedFakeUser("retired", ["admin"], { isActive: false });
    seedFakeUser("applicant", ["admin"], { isActive: false, approvalStatus: "pending" });
    expect((await patch("admin2", { isActive: false })).status).toBe(409);

    resetFakeFirebase();
    seedFakeUser("admin", ["admin"]);
    seedFakeUser("admin2", ["admin"]);
    deactivateActorWhenAuthChanges("admin2");
    fakeFirebase.docs.set("users/legacy", { name: "옛관리자", role: "admin", isActive: true });
    expect((await patch("admin2", { isActive: false })).status).toBe(200);

    resetFakeFirebase();
    seedFakeUser("admin", ["admin"]);
    seedFakeUser("admin2", ["admin"]);
    deactivateActorWhenAuthChanges("admin2");
    seedFakeUser("staff-admin", ["staff", "admin"]);
    expect((await patch("admin2", { isActive: false })).status).toBe(200);
  });

  it("막힌 뒤 Auth 되돌리기마저 실패하면 운영자가 고쳐야 한다는 코드(account-consistency-repair-required)", async () => {
    deactivateActorWhenAuthChanges("admin2");
    fakeFirebase.authFailures.push({ method: "updateUser", match: (_uid, detail) => (detail as { disabled?: boolean }).disabled === false, error: new Error("auth down") });
    const response = await patch("admin2", { isActive: false });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "account-consistency-repair-required" } });
  });

  it("관리자가 아닌 계정을 끌 때는 관리자 문서를 읽지 않는다", async () => {
    expect((await patch("w1", { isActive: false })).status).toBe(200);
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx.query"))).toEqual([]);
  });

  it.each([["a/b"], ["__x__"]])("경로의 uid %j는 400 invalid-uid — 아무것도 읽지 않는다(예전에는 SDK 경로 오류로 500)", async (uid) => {
    fakeFirebase.log.length = 0;
    const response = await patch(uid, { isActive: false });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-uid" } });
    expect(routeLog()).toEqual([]);
    expect(fakeFirebase.authCalls).toEqual([]);
  });
});
