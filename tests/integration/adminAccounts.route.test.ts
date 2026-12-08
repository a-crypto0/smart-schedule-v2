// tests/integration/adminAccounts.route.test.ts
// 관리자 안전장치(B5-015 · A3-016) 통합 테스트 — 마지막 활성 관리자 판정이 **실제 Firestore 트랜잭션**에서 경합을 막는지 본다.
//
// 두 관리자가 서로를 거의 동시에 끄거나 강등하면, 따로 읽은 수로 판정할 때는 둘 다 "다른 관리자가 남는다"고 보고 통과해 활성 관리자가
// 0명이 된다. 라우트는 남은 활성 관리자를 대상 문서 쓰기와 같은 트랜잭션에서 센다(`server/access/activeAdmins.ts`) — 에뮬레이터의
// 트랜잭션이 한쪽을 다시 돌리고, 다시 돈 쪽은 이미 꺼진 상대를 보고 409 `cannot-remove-last-admin`으로 막혀야 한다(먼저 바꾼 Auth도 되돌린다).
// 판정 하나하나(본인 사용 중지·옛 `role` 문서·비활성 관리자 제외)는 핸들러 테스트(`server/routes/admin/users/[uid]/active.test.ts`·
// `[uid].test.ts`)가 본다. 여기서는 경합만 — 매번 세계를 새로 심고 여러 번 돌린다.
// Auth는 메모리 대역(토큰 = uid, 사용 중지 여부만 기억)이고 사용자 문서·디렉터리·감사 로그·트랜잭션은 에뮬레이터 그대로다.
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getApps, initializeApp } from "firebase-admin/app";

const auth = vi.hoisted(() => ({ disabled: new Map<string, boolean>() }));

vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => ({ uid: token, auth_time: Math.floor(Date.now() / 1000) }),
    getUser: async (uid: string) => ({ uid, displayName: uid, disabled: auth.disabled.get(uid) ?? false }),
    updateUser: async (uid: string, props: { disabled?: boolean }) => {
      if (props.disabled !== undefined) auth.disabled.set(uid, props.disabled);
      return { uid };
    },
  }),
}));

import { PATCH as patchActive } from "@/app/api/admin/users/[uid]/active/route";
import { PATCH as patchAccount } from "@/app/api/admin/users/[uid]/route";
import { getAdminDb, invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import type { Firestore } from "@/server/firebase/firestore";

// 다른 통합 테스트 파일과 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다. 실제 `getAdminDb`는 첫 앱을 쓰므로
// 이 앱이 첫 앱이어야 한다(beforeAll에서 확인).
const APP_NAME = "admin-accounts";
const app = getApps().find((candidate) => candidate.name === APP_NAME)
  ?? initializeApp({ projectId: "admin-accounts-integration" }, APP_NAME);

function db(): Firestore {
  return getAdminDb();
}

type Handler = (request: NextRequest, context: { params: Promise<{ uid: string }> }) => Promise<Response>;

async function send(handler: Handler, actor: string, uid: string, body: unknown) {
  const response = await handler(new NextRequest(`https://example.test/api/admin/users/${uid}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${actor}` },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ uid }) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

const deactivate = (actor: string, uid: string) => send(patchActive, actor, uid, { isActive: false });
const demote = (actor: string, uid: string) => send(patchAccount, actor, uid, { roles: ["worker"] });

async function seedAdmins(uids: string[]) {
  const batch = db().batch();
  for (const uid of uids) {
    batch.set(db().collection("users").doc(uid), { name: uid, role: "admin", roles: ["admin"], isActive: true, createdAt: "2026-11-01T00:00:00.000Z" });
  }
  await batch.commit();
}

/** 지금 활성 관리자(문서 기준 — 인증 경계가 보는 것). */
async function activeAdmins(): Promise<string[]> {
  const snap = await db().collection("users").where("roles", "array-contains", "admin").get();
  return snap.docs.filter((doc) => doc.data().isActive === true).map((doc) => doc.id).sort();
}

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
  expect(getApps()[0]).toBe(app);
});

beforeEach(async () => {
  invalidateMaintenanceFlagCache();
  auth.disabled.clear();
  for (const collection of await db().listCollections()) await db().recursiveDelete(collection);
});

const ROUNDS = 3;

describe("마지막 활성 관리자 — 서로를 동시에 끄거나 강등해도 한 명은 남는다", () => {
  it.each([
    ["서로 사용 중지", deactivate, deactivate],
    ["한쪽은 사용 중지 · 다른 쪽은 관리자 역할 빼기", deactivate, demote],
    ["서로 관리자 역할 빼기", demote, demote],
  ] as const)("%s — 하나만 통과하고 활성 관리자가 남는다(먼저 바꾼 Auth도 그대로)", async (_label, first, second) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      for (const collection of await db().listCollections()) await db().recursiveDelete(collection);
      auth.disabled.clear();
      await seedAdmins(["admin-a", "admin-b"]);

      const results = await Promise.all([first("admin-a", "admin-b"), second("admin-b", "admin-a")]);

      const statuses = results.map((result) => result.status);
      // 한쪽은 커밋하고, 다른 쪽은 트랜잭션 안에서 막히거나(409) 이미 꺼진 뒤 인증 경계에서 막힌다(403).
      expect(statuses.filter((status) => status === 200), `round ${round} ${JSON.stringify(results)}`).toHaveLength(1);
      for (const result of results.filter((entry) => entry.status !== 200)) {
        expect([
          { status: 409, body: { error: "cannot-remove-last-admin" } },
          { status: 403, body: { error: "active-user-required" } },
        ], `round ${round}`).toContainEqual(result);
      }
      const remaining = await activeAdmins();
      expect(remaining, `round ${round}`).toHaveLength(1);
      // 남은 관리자의 Auth는 막혀 있지 않다(막힌 요청이 먼저 바꾼 Auth를 되돌렸다).
      expect(auth.disabled.get(remaining[0]) ?? false, `round ${round}`).toBe(false);
    }
  });

  it("관리자가 셋이면 둘이 동시에 서로를 꺼도 둘 다 통과한다 — 막는 것은 0명이 될 때뿐이다", async () => {
    await seedAdmins(["admin-a", "admin-b", "admin-c"]);
    const results = await Promise.all([deactivate("admin-a", "admin-b"), deactivate("admin-c", "admin-a")]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 200]);
    expect(await activeAdmins()).toEqual(["admin-c"]);
  });

  it("본인은 끌 수 없다 — 400 cannot-deactivate-self, 문서 그대로", async () => {
    await seedAdmins(["admin-a"]);
    expect(await deactivate("admin-a", "admin-a")).toEqual({ status: 400, body: { error: "cannot-deactivate-self" } });
    expect(await activeAdmins()).toEqual(["admin-a"]);
  });
});
