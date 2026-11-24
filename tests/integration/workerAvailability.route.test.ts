// 근무 불가(GET·PUT·DELETE /api/worker-availability) 통합 테스트(A3-008) — **한 문서를 여러 사람이 나눠 쓰는** 병합을 실제 Firestore로 본다.
//
// `workerAvailability/weekly`·`workerAvailability/{YYYY-MM}`는 문서 1건에 전 인력의 값이 `byWorker.{uid}`로 들어 있다. 라우트는
// 문서를 통째로 덮지 않고 그 인력의 경로만 `mergeFields`로 바꾼다 — 단위 테스트(`worker-availability.test.ts`)는 그 **옵션**을 보고,
// 여기서는 에뮬레이터의 **결과**를 본다: 다른 사람이 쓴 인력이 지워지지 않는지(동시 저장 포함), 요일을 뺀 저장이 깊은 병합으로
// 옛 요일을 남기지 않는지, `weekly: null`(미설정 — 키 삭제)과 `{}`·DELETE(모든 요일 불가 — 빈 값)가 실제로 다르게 남는지.
// 토큰 확인(`verifyIdToken` — `Bearer <uid>`면 그 uid)만 가짜이고 사용자 문서·레이트리밋 버킷·트랜잭션은 에뮬레이터 그대로다.
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getApps, initializeApp } from "firebase-admin/app";

vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => ({ uid: token, auth_time: Math.floor(Date.now() / 1000) }),
  }),
}));

import { DELETE, GET, PUT } from "@/app/api/worker-availability/route";
import { getAdminDb, invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import type { Firestore } from "@/server/firebase/firestore";

// 다른 통합 테스트 파일과 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다. 실제 `getAdminDb`는 첫 앱을 쓰므로
// 이 앱이 첫 앱이어야 한다(beforeAll에서 확인).
const APP_NAME = "worker-availability";
const app = getApps().find((candidate) => candidate.name === APP_NAME)
  ?? initializeApp({ projectId: "worker-availability-integration" }, APP_NAME);

function db(): Firestore {
  return getAdminDb();
}

const NOW = "2026-07-01T00:00:00.000Z";
const MON = { 1: [{ startTime: "09:00", endTime: "18:00" }] };
const TUE = { 2: [{ startTime: "10:00", endTime: "15:00" }] };
const BLOCK = { date: "2026-07-03", startTime: "09:00", endTime: "12:00", reason: "병원" };

async function send(method: "GET" | "PUT" | "DELETE", body: unknown, actor = "staff-1", query = "") {
  const handler = method === "GET" ? GET : method === "PUT" ? PUT : DELETE;
  const response = await handler(new NextRequest(`https://example.test/api/worker-availability${query}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${actor}` },
    ...(method !== "GET" && { body: JSON.stringify(body) }),
  }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
const put = (body: unknown, actor?: string) => send("PUT", body, actor);
const del = (body: unknown, actor?: string) => send("DELETE", body, actor);

async function byWorker(docId: string): Promise<Record<string, unknown> | undefined> {
  return (await db().collection("workerAvailability").doc(docId).get()).data()?.byWorker as Record<string, unknown> | undefined;
}

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
  expect(getApps()[0]).toBe(app);
});

beforeEach(async () => {
  invalidateMaintenanceFlagCache();
  for (const collection of await db().listCollections()) await db().recursiveDelete(collection);
  const batch = db().batch();
  const user = (uid: string, roles: string[], over: Record<string, unknown> = {}) => batch.set(db().collection("users").doc(uid), {
    name: uid, role: roles[0], roles, isActive: true, createdAt: NOW, ...over,
  });
  user("admin-1", ["admin"]);
  user("staff-1", ["staff"]);
  user("staff-2", ["staff"]);
  user("coach-1", ["coach"]);
  user("worker-1", ["worker"]);
  user("w1", ["worker"]);
  user("w2", ["worker"]);
  user("hc1", ["coach"]);
  await batch.commit();
});

describe("상시 가용성 — 문서 하나를 여럿이 나눠 쓴다", () => {
  it("두 사람이 각자 다른 인력을 저장해도 서로 지우지 않는다", async () => {
    expect(await put({ workerId: "w1", weekly: MON }, "staff-1")).toEqual({ status: 200, body: { success: true } });
    expect(await put({ workerId: "w2", weekly: TUE }, "staff-2")).toEqual({ status: 200, body: { success: true } });
    expect(await put({ workerId: "hc1", weekly: MON }, "admin-1")).toEqual({ status: 200, body: { success: true } });

    expect(await byWorker("weekly")).toEqual({ w1: MON, w2: TUE, hc1: MON });
  });

  it("동시에 보내도 모두 남는다 — 각자 자기 경로만 쓰므로 나중 커밋이 앞의 것을 덮지 않는다", async () => {
    const results = await Promise.all([
      put({ workerId: "w1", weekly: MON }, "staff-1"),
      put({ workerId: "w2", weekly: TUE }, "staff-2"),
      put({ workerId: "hc1", weekly: {} }, "admin-1"),
    ]);
    expect(results.map((result) => result.status)).toEqual([200, 200, 200]);
    expect(await byWorker("weekly")).toEqual({ w1: MON, w2: TUE, hc1: {} });
  });

  it("요일을 빼고 저장하면 그 요일이 정말 사라진다 — 깊은 병합이었다면 옛 요일이 남는다", async () => {
    await put({ workerId: "w1", weekly: { ...MON, ...TUE } });
    await put({ workerId: "w2", weekly: TUE });
    expect(await put({ workerId: "w1", weekly: MON })).toMatchObject({ status: 200 });

    expect(await byWorker("weekly")).toEqual({ w1: MON, w2: TUE });
  });

  it("weekly: null은 그 인력의 키를 지워 미설정(제약 없음)으로, {}는 키를 남긴 '모든 요일 불가'로 저장한다", async () => {
    await put({ workerId: "w1", weekly: MON });
    await put({ workerId: "w2", weekly: TUE });

    expect(await put({ workerId: "w1", weekly: null })).toMatchObject({ status: 200 });
    const afterUnset = await byWorker("weekly");
    expect(afterUnset).toEqual({ w2: TUE });
    expect(Object.hasOwn(afterUnset!, "w1")).toBe(false);

    expect(await put({ workerId: "w2", weekly: {} })).toMatchObject({ status: 200 });
    expect(await byWorker("weekly")).toEqual({ w2: {} });
  });

  it("DELETE는 키를 지우지 않고 {}(모든 요일 불가)로 덮는다 — 다른 인력은 그대로", async () => {
    await put({ workerId: "w1", weekly: MON });
    await put({ workerId: "w2", weekly: TUE });

    expect(await del({ workerId: "w1" })).toEqual({ status: 200, body: { success: true } });
    expect(await byWorker("weekly")).toEqual({ w1: {}, w2: TUE });
  });
});

describe("월별 근무 불가 — 달 문서도 그 인력만", () => {
  it("저장은 달 정보를 채우고 다른 인력의 일정을 남긴다. 다시 저장하면 그 인력 목록을 통째로 바꾼다", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] }, "staff-1");
    await put({ workerId: "w2", monthKey: "2026-07", blocks: [{ date: "2026-07-10" }] }, "staff-2");
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [{ date: "2026-07-20", reason: "교육" }] }, "staff-1");

    const stored = (await db().collection("workerAvailability").doc("2026-07").get()).data();
    expect(stored).toMatchObject({ id: "2026-07", year: 2026, month: 7, updatedBy: "staff-1" });
    expect(stored!.byWorker).toEqual({ w1: [{ date: "2026-07-20", reason: "교육" }], w2: [{ date: "2026-07-10" }] });
  });

  it("DELETE는 그 달 그 인력만 []로 비운다 — 다른 달·다른 인력은 그대로", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w2", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w1", monthKey: "2026-08", blocks: [{ date: "2026-08-03" }] });

    expect(await del({ workerId: "w1", monthKey: "2026-07" })).toMatchObject({ status: 200 });
    expect(await byWorker("2026-07")).toEqual({ w1: [], w2: [BLOCK] });
    expect(await byWorker("2026-08")).toEqual({ w1: [{ date: "2026-08-03" }] });
  });

  it("GET은 상시와 그 달을 byWorker만 돌려준다(작성 기록은 싣지 않는다)", async () => {
    await put({ workerId: "w1", weekly: MON });
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });

    expect(await send("GET", undefined, "admin-1", "?month=2026-07")).toEqual({
      status: 200,
      body: { weekly: { byWorker: { w1: MON } }, month: { id: "2026-07", year: 2026, month: 7, byWorker: { w1: [BLOCK] } } },
    });
  });
});

describe("권한·대상 — 실제 편집자 경계", () => {
  it.each(["coach-1", "worker-1"])("%s는 읽지도 쓰지도 못하고 문서는 그대로다", async (actor) => {
    await put({ workerId: "w1", weekly: MON });
    const before = (await db().collection("workerAvailability").doc("weekly").get()).data();

    expect(await send("GET", undefined, actor)).toEqual({ status: 403, body: { error: "editor-required" } });
    expect(await put({ workerId: "w1", weekly: null }, actor)).toEqual({ status: 403, body: { error: "editor-required" } });
    expect(await del({ workerId: "w1" }, actor)).toEqual({ status: 403, body: { error: "editor-required" } });
    expect((await db().collection("workerAvailability").doc("weekly").get()).data()).toEqual(before);
    expect((await db().collection("scheduleMutationRateLimits").doc(actor).get()).exists).toBe(false);
  });

  it("배정 대상이 아닌 계정(사회복지사)·사용 중지 인력에는 기록하지 않는다", async () => {
    await db().collection("users").doc("w2").set({ isActive: false }, { merge: true });

    expect(await put({ workerId: "staff-2", weekly: MON })).toEqual({ status: 400, body: { error: "invalid-worker" } });
    expect(await put({ workerId: "w2", monthKey: "2026-07", blocks: [BLOCK] })).toEqual({ status: 400, body: { error: "invalid-worker" } });
    expect((await db().collection("workerAvailability").get()).size).toBe(0);
    expect((await db().collection("auditLogs").get()).size).toBe(0);
  });
});
