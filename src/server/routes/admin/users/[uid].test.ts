// src/server/routes/admin/users/[uid].test.ts
// 계정 수정 경로의 소속·메모 — 사회복지사는 **활성 담당 대상자를 함께 맡은** 순수 지원인력만 고친다(비밀번호 재설정과 같은 두 판정 —
// 계정 모양 A3-001·A3-055, 담당 공유 `staffLinkedToWorker` 설계 D3-05). worker를 겸한 admin·staff·coach 계정은 관리자만 다룬다. 이름·역할·팀은 관리자 전용이고
// (사회복지사는 대상 문서를 읽기 전에 막힌다) 본인의 관리자 역할은 뺄 수 없다(A3-008). 마지막 활성 관리자의 관리자 역할도 뺄 수 없다
// (409 cannot-remove-last-admin — 남은 관리자를 쓰기와 같은 트랜잭션에서 센다, B5-015). 경로의 uid 형식이 틀리면 400 invalid-uid.
// 역할 행렬은 `accountRoutes.access.test.ts`. 인증 경계는 진짜이고 Admin SDK만 메모리 대역이다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeAuthModule, fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { PATCH } from "./[uid]";

const STAFF = "Bearer staff1";
const ADMIN = "Bearer admin1";

function patch(body: Record<string, unknown>, uid = "target1", authorization = STAFF) {
  return PATCH(new NextRequest(`https://example.test/api/admin/users/${encodeURIComponent(uid)}`, {
    method: "PATCH",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ uid }) });
}

async function expectRejected(response: Response, status: number, code: string) {
  expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
  expect(fakeFirebase.writes).toEqual([]);
}

function seedTarget(roles: UserRole[], over: Record<string, unknown> = {}) {
  seedFakeUser("target1", roles, { name: "대상", ...over });
}

/** 인증 경계가 읽는 것(본인 사용자 문서·점검 플래그) 밖의 읽기 기록. */
const routeLog = (actor: string) => fakeFirebase.log.filter((entry) => entry !== `get users/${actor}` && entry !== "get systemOperations/data-reset");

const usersUpdate = () => fakeWritesTo("users/target1").filter((write) => write.kind === "update").map((write) => write.data);

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.spyOn(console, "error").mockImplementation(() => {});
  seedFakeUser("admin1", ["admin"]);
  seedFakeUser("staff1", ["staff"]);
  fakeFirebase.docs.set("directories/workers", { complete: true, entries: {} });
  // staff1과 target1이 함께 맡은 활성 대상자 — 지우면(비활성) 담당 공유가 끊긴다.
  fakeFirebase.docs.set("clients/shared", { name: "함께", isActive: true, assignedStaffIds: ["staff1", "target1"] });
});
afterEach(() => vi.restoreAllMocks());

describe("PATCH /api/admin/users/[uid] — 소속·메모", () => {
  it.each<[string, UserRole[]]>([
    ["admin+worker", ["admin", "worker"]],
    ["staff+worker", ["staff", "worker"]],
    ["coach+worker", ["coach", "worker"]],
  ])("사회복지사는 %s 겸직 계정의 소속·메모를 고칠 수 없다", async (_label, roles) => {
    seedTarget(roles);
    await expectRejected(await patch({ organizations: ["가기관"], memo: "바꾼 메모" }), 403, "worker-target-required");
  });

  it("사회복지사는 순수 지원인력의 소속·메모를 고친다", async () => {
    seedTarget(["worker"]);
    expect((await patch({ organizations: ["가기관"], memo: "  수요일 17시까지  " })).status).toBe(200);
    expect(usersUpdate()).toEqual([{ organizations: ["가기관"], memo: "수요일 17시까지" }]);
    expect(fakeWritesTo("directories/workers")).toHaveLength(1);
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "admin.account.update", resourceId: "target1" });
    // 계정 관리(/api/admin/*)는 민감 경로 — 재설정·비활성으로 폐기된 토큰을 Auth 백엔드에 확인한다(B5-005).
    expect(fakeFirebase.checkRevoked).toEqual([true]);
    // 담당 공유는 대상 문서와 같은 트랜잭션에서 그 사회복지사의 활성 담당 대상자로 본다.
    expect(routeLog("staff1")).toContain('tx.query clients assignedStaffIds array-contains "staff1" isActive == true');
  });

  it.each([
    ["담당을 함께 맡지 않은 지원인력", () => fakeFirebase.docs.set("clients/shared", { name: "함께", isActive: true, assignedStaffIds: ["staff1"] })],
    ["지운(비활성) 대상자로만 이어진 지원인력", () => fakeFirebase.docs.set("clients/shared", { name: "함께", isActive: false, assignedStaffIds: ["staff1", "target1"] })],
    ["사용 중지·승인 대기라 담당이 없는 지원인력", () => fakeFirebase.docs.delete("clients/shared")],
  ])("사회복지사는 %s의 소속·메모를 고칠 수 없다 — 403 unassigned-client(설계 D3-05)", async (_label, arrange) => {
    seedTarget(["worker"]);
    arrange();
    await expectRejected(await patch({ organizations: ["가기관"], memo: "바꾼 메모" }), 403, "unassigned-client");
  });

  it("관리자는 담당과 무관하게 고친다 — 담당 조회도 하지 않는다", async () => {
    seedTarget(["worker"]);
    fakeFirebase.docs.delete("clients/shared");
    fakeFirebase.log.length = 0;
    expect((await patch({ memo: "관리자 메모" }, "target1", ADMIN)).status).toBe(200);
    expect(routeLog("admin1").filter((entry) => entry.includes("clients"))).toEqual([]);
  });

  it("관리자는 겸직 계정의 소속·메모도 고친다", async () => {
    seedTarget(["admin", "worker"]);
    expect((await patch({ memo: "관리자 메모" }, "target1", ADMIN)).status).toBe(200);
    expect(usersUpdate()).toEqual([{ memo: "관리자 메모" }]);
  });

  it("비운 소속·메모는 키를 지운다 — '없음'은 키 삭제 하나(D1-01)", async () => {
    seedTarget(["worker"], { organizations: ["가기관"], memo: "옛 메모", isActive: true });
    expect((await patch({ organizations: [], memo: "   " })).status).toBe(200);
    const stored = fakeFirebase.docs.get("users/target1")!;
    expect(stored).not.toHaveProperty("organizations");
    expect(stored).not.toHaveProperty("memo");
    const entry = (fakeFirebase.docs.get("directories/workers")!.entries as Record<string, object>).target1;
    expect(entry).toMatchObject({ name: "대상" });
    expect(entry).not.toHaveProperty("organizations");
    expect(entry).not.toHaveProperty("memo");
  });
});

describe("PATCH /api/admin/users/[uid] — 이름·역할·팀(관리자 전용)", () => {
  beforeEach(() => seedTarget(["worker"]));

  it.each([
    ["이름", { name: "새 이름" }],
    ["역할", { roles: ["admin"] }],
    ["팀", { teams: ["1팀"] }],
  ])("사회복지사가 %s을 보내면 403 admin-required — 대상 문서를 읽기 전에 막는다(소속·메모를 함께 보내도)", async (_label, body) => {
    fakeFirebase.log.length = 0;
    await expectRejected(await patch({ ...body, memo: "메모" }), 403, "admin-required");
    expect(routeLog("staff1")).toEqual([]);
  });

  it("관리자는 역할을 정규화해 대표 역할과 함께, 팀은 정제해 싣는다", async () => {
    expect((await patch({ roles: ["worker", "coach", "coach"], teams: [" 1팀 ", "1팀", ""] }, "target1", ADMIN)).status).toBe(200);
    expect(usersUpdate()).toEqual([{ roles: ["coach", "worker"], role: "coach", teams: ["1팀"] }]);
  });

  it("역할을 바꾸면 변경 이력에 전·후 역할 목록이 남고, 같은 역할을 다시 보내면 남지 않는다(설계 D4-04)", async () => {
    seedTarget(["coach", "worker"]);
    expect((await patch({ roles: ["coach"] }, "target1", ADMIN)).status).toBe(200);
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({
      action: "admin.account.update",
      summary: { role: "coach", rolesBefore: ["coach", "worker"], rolesAfter: ["coach"] },
    });

    resetFakeFirebase();
    seedFakeUser("admin1", ["admin"]);
    fakeFirebase.docs.set("directories/workers", { complete: true, entries: {} });
    seedTarget(["coach", "worker"]);
    expect((await patch({ roles: ["worker", "coach"], name: "새 이름" }, "target1", ADMIN)).status).toBe(200);
    expect((fakeWritesTo("auditLogs/")[0].data as { summary: object }).summary).not.toHaveProperty("rolesBefore");
  });

  // 팀 정본은 `settings/teamConfig.teams`(없으면 기본 1~3팀) — 목록에 없는 새 팀은 400, 이미 가진 팀은 목록에서 빠졌어도 둔다(설계 D1-03).
  it("팀 목록에 없는 새 팀은 400 invalid-team — 아무것도 쓰지 않는다", async () => {
    await expectRejected(await patch({ teams: ["9팀"] }, "target1", ADMIN), 400, "invalid-team");
    fakeFirebase.docs.set("settings/teamConfig", { teams: ["가팀"] });
    await expectRejected(await patch({ teams: ["1팀"] }, "target1", ADMIN), 400, "invalid-team");
  });

  it("목록에서 빠진 지금 팀은 그대로 두고 목록의 팀을 더할 수 있다", async () => {
    seedTarget(["worker"], { teams: ["옛팀"] });
    fakeFirebase.docs.set("settings/teamConfig", { teams: ["가팀"] });
    expect((await patch({ teams: ["옛팀", "가팀"] }, "target1", ADMIN)).status).toBe(200);
    expect(usersUpdate()).toEqual([{ teams: ["옛팀", "가팀"] }]);
  });

  it("관리자 본인의 관리자 역할은 뺄 수 없다 — 400 cannot-remove-own-admin(셀프 잠금 방지)", async () => {
    await expectRejected(await patch({ roles: ["staff"] }, "admin1", ADMIN), 400, "cannot-remove-own-admin");
  });

  // 모르는 값을 버리고 저장하지 않는다 — 보낸 역할과 저장된 역할이 조용히 달라진다(설계 D5-04). 문자열 하나도 배열이 아니라 거부.
  it.each([[[]], [["bogus"]], [["worker", "bogus"]], ["worker"]])("역할 %j는 400 invalid-roles", async (roles) => {
    expect((await patch({ roles }, "target1", ADMIN)).status).toBe(400);
    expect(fakeFirebase.writes).toEqual([]);
  });

  it("바꿀 필드가 없으면 400 invalid-empty-update, 없는 계정은 404 user-not-found", async () => {
    await expectRejected(await patch({ unknown: 1 }, "target1", ADMIN), 400, "invalid-empty-update");
    await expectRejected(await patch({ memo: "메모" }, "nobody", ADMIN), 404, "user-not-found");
  });

  it("이름은 Auth 표시 이름도 바꾸고, 문서 커밋이 실패하면 옛 표시 이름으로 되돌린다 — 500 account-mutation-failed", async () => {
    fakeFirebase.commitFailures.push({ match: (writes) => writes.some((write) => write.path === "users/target1"), error: new Error("13 INTERNAL") });
    await expectRejected(await patch({ name: "  새 이름 " }, "target1", ADMIN), 500, "account-mutation-failed");
    expect(fakeFirebase.authCalls.filter((call) => call.startsWith("updateUser"))).toEqual([
      `updateUser target1 ${JSON.stringify({ displayName: "새 이름" })}`,
      `updateUser target1 ${JSON.stringify({ displayName: "target1" })}`,
    ]);
  });

  // 급여·자부담 명세는 인력 디렉터리의 현재 이름을 쓴다 — 개명은 명세 캐시의 이름 게이트를 같은 트랜잭션에서 올린다(설계 D3-04).
  it("지원인력 개명은 이름 게이트를 올리고, 소속·메모만 바꾸면 올리지 않는다", async () => {
    seedTarget(["worker"]);
    expect((await patch({ name: "새 이름" }, "target1", ADMIN)).status).toBe(200);
    expect(fakeWritesTo("reportSources/workerNames-all")).toHaveLength(1);
    expect(fakeWritesTo("directories/workers")).toHaveLength(1);

    resetFakeFirebase();
    seedFakeUser("admin1", ["admin"]);
    seedTarget(["worker"]);
    expect((await patch({ memo: "메모" }, "target1", ADMIN)).status).toBe(200);
    expect(fakeWritesTo("reportSources/workerNames-all")).toEqual([]);
  });

  it.each([["a/b"], ["__x__"]])("경로의 uid %j는 400 invalid-uid — 아무것도 읽지 않는다(예전에는 SDK 경로 오류로 500)", async (uid) => {
    fakeFirebase.log.length = 0;
    await expectRejected(await patch({ memo: "메모" }, uid, ADMIN), 400, "invalid-uid");
    expect(routeLog("admin1")).toEqual([]);
    expect(fakeFirebase.authCalls).toEqual([]);
  });
});

const fakeAuth = fakeAuthModule.getAuth();
const realUpdateUser = fakeAuth.updateUser;
/**
 * 이 요청이 대상의 Auth 표시 이름을 바꾼 직후 **다른 요청이** 행위자를 사용 중지한 것과 같은 상태 — 두 관리자가 서로를 거의 동시에
 * 강등·사용 중지하는 경합. 인증 경계는 이미 통과했으므로 남은 판정은 트랜잭션 안에서 다시 센 활성 관리자 수뿐이다.
 */
function deactivateActorWhenAuthChanges(actor = "admin1") {
  vi.spyOn(fakeAuth, "updateUser").mockImplementation(async (uid, props) => {
    const result = await realUpdateUser(uid, props);
    if (uid === "target1" && props.displayName === "새 이름") {
      fakeFirebase.docs.set(`users/${actor}`, { ...fakeFirebase.docs.get(`users/${actor}`), isActive: false });
    }
    return result;
  });
}

describe("PATCH /api/admin/users/[uid] — 마지막 활성 관리자(B5-015)", () => {
  beforeEach(() => seedTarget(["admin", "worker"]));

  it("다른 활성 관리자가 남으면 관리자 역할을 뺀다", async () => {
    expect((await patch({ roles: ["worker"] }, "target1", ADMIN)).status).toBe(200);
    expect(fakeFirebase.docs.get("users/target1")).toMatchObject({ roles: ["worker"], role: "worker" });
  });

  it("다른 요청이 행위자를 먼저 껐으면 409 cannot-remove-last-admin — 함께 바꾼 Auth 표시 이름도 되돌린다", async () => {
    deactivateActorWhenAuthChanges();
    await expectRejected(await patch({ roles: ["worker"], name: "새 이름" }, "target1", ADMIN), 409, "cannot-remove-last-admin");
    expect(fakeFirebase.docs.get("users/target1")).toMatchObject({ roles: ["admin", "worker"] });
    expect(fakeFirebase.authUsers.get("target1")?.displayName).toBe("target1");
  });

  it("관리자 역할을 그대로 두는 변경·비활성 관리자의 강등은 관리자 문서를 읽지 않는다", async () => {
    expect((await patch({ roles: ["admin"], memo: "메모" }, "target1", ADMIN)).status).toBe(200);
    seedTarget(["admin"], { isActive: false });
    expect((await patch({ roles: ["worker"] }, "target1", ADMIN)).status).toBe(200);
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx.query"))).toEqual([]);
  });
});
