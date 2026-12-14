// tests/integration/workerAvailability.route.test.ts
// 근무 불가(GET·PUT·DELETE /api/worker-availability) 통합 테스트(A3-008) — **한 문서를 여러 사람이 나눠 쓰는** 병합을 실제 Firestore로 본다.
//
// `workerAvailability/weekly`·`workerAvailability/{YYYY-MM}`는 문서 1건에 전 인력의 값이 `byWorker.{uid}`로 들어 있다. 라우트는
// 문서를 통째로 덮지 않고 그 인력의 경로만 `mergeFields`로 바꾼다 — 단위 테스트(`worker-availability.test.ts`)는 그 **옵션**을 보고,
// 여기서는 에뮬레이터의 **결과**를 본다: 다른 사람이 쓴 인력이 지워지지 않는지(동시 저장 포함), 요일을 뺀 저장이 깊은 병합으로
// 옛 요일을 남기지 않는지, `weekly: null`·DELETE(미설정 — 키 삭제)와 `{}`(모든 요일 불가 — 빈 값)가 실제로 다르게 남는지,
// 백틱·공백이 든 id가 정확히 그 키로 남는지, `.`이 든 id와 대상이 아닌 id가 공유 문서에 키를 남기지 않는지(A3-027).
// 토큰 확인(`verifyIdToken` — `Bearer <uid>`면 그 uid)만 가짜이고 사용자 문서·레이트리밋 버킷·트랜잭션은 에뮬레이터 그대로다.
// 달 문서는 TTL 정책 필드 `expireAt`(그 달 끝 + 1년)을 Timestamp로 싣고, 보존 기간이 지난 달에는 적지 않는다(설계 D8-06 · E59 ①).
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getApps, initializeApp } from "firebase-admin/app";

vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => ({ uid: token, auth_time: Math.floor(Date.now() / 1000) }),
  }),
}));

import { DELETE, GET, PUT } from "@/app/api/worker-availability/route";
import { GET as GET_MINE } from "@/app/api/worker-availability/mine/route";
import { POST as RETENTION } from "@/app/api/admin/retention/route";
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

// 아래 달(2026-07·08)이 보존 기간 안에 있도록 Date만 고정한다 — 그렇지 않으면 2027-08부터 '지난 달'로 거부된다.
afterEach(() => vi.useRealTimers());

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T00:00:00.000Z"));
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

  it("DELETE는 그 인력의 키를 지운다(미설정 — 설계 D1-01) — 다른 인력은 그대로", async () => {
    await put({ workerId: "w1", weekly: MON });
    await put({ workerId: "w2", weekly: TUE });

    expect(await del({ workerId: "w1" })).toEqual({ status: 200, body: { success: true } });
    const after = await byWorker("weekly");
    expect(after).toEqual({ w2: TUE });
    expect(Object.hasOwn(after!, "w1")).toBe(false);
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

  it("달 문서는 만료 시각(그 달 끝 + 1년, Timestamp)을 싣고, 상시 문서는 싣지 않는다 — 보존 기간이 지난 달은 400이고 쓰지 않는다", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w1", weekly: MON });
    const stored = (await db().collection("workerAvailability").doc("2026-07").get()).data();
    expect(stored!.expireAt.toDate()).toEqual(new Date("2027-07-31T15:00:00.000Z"));
    expect((await db().collection("workerAvailability").doc("weekly").get()).data()).not.toHaveProperty("expireAt");

    expect(await put({ workerId: "w1", monthKey: "2025-11", blocks: [{ date: "2025-11-03" }] }))
      .toEqual({ status: 400, body: { error: "availability-month-expired" } });
    expect((await db().collection("workerAvailability").doc("2025-11").get()).exists).toBe(false);
  });

  it("DELETE와 빈 목록 저장은 그 달 그 인력의 키만 지운다 — 다른 달·다른 인력은 그대로", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w2", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w1", monthKey: "2026-08", blocks: [{ date: "2026-08-03" }] });

    expect(await del({ workerId: "w1", monthKey: "2026-07" })).toMatchObject({ status: 200 });
    expect(await byWorker("2026-07")).toEqual({ w2: [BLOCK] });
    expect(await byWorker("2026-08")).toEqual({ w1: [{ date: "2026-08-03" }] });

    expect(await put({ workerId: "w2", monthKey: "2026-07", blocks: [] })).toMatchObject({ status: 200 });
    expect(await byWorker("2026-07")).toEqual({});
  });

  it("GET은 상시와 그 달을 byWorker만 돌려준다(작성 기록은 싣지 않는다)", async () => {
    await put({ workerId: "w1", weekly: MON });
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });

    expect(await send("GET", undefined, "admin-1", "?month=2026-07")).toEqual({
      status: 200,
      body: { weekly: { byWorker: { w1: MON } }, month: { id: "2026-07", year: 2026, month: 7, byWorker: { w1: [BLOCK] } } },
    });
  });

  // 계정을 끄면 문서에 키가 남는다 — GET이 그 키(사유 포함)를 돌려주지 않는지 본다(설계 D4-07).
  it("GET은 사용 중지된 인력의 키를 돌려주지 않는다 — 디렉터리가 없으면 사용자 문서로 판정한다", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w2", weekly: MON });
    await put({ workerId: "w2", monthKey: "2026-07", blocks: [{ date: "2026-07-09", reason: "병원" }] });
    await db().collection("users").doc("w2").update({ isActive: false });

    expect(await send("GET", undefined, "staff-1", "?month=2026-07")).toEqual({
      status: 200,
      body: { weekly: { byWorker: {} }, month: { id: "2026-07", year: 2026, month: 7, byWorker: { w1: [BLOCK] } } },
    });
    // 문서에서는 지우지 않는다 — 비우기(DELETE·빈 목록·상시 미설정)는 사용 중지 계정에도 된다(설계 D4-02 ③).
    expect(await byWorker("2026-07")).toMatchObject({ w2: [{ date: "2026-07-09", reason: "병원" }] });
    expect(await del({ workerId: "w2" })).toMatchObject({ status: 200 });
    expect(await put({ workerId: "w2", monthKey: "2026-07", blocks: [] })).toMatchObject({ status: 200 });
    expect(await byWorker("weekly")).toEqual({});
    expect(await byWorker("2026-07")).toEqual({ w1: [BLOCK] });
  });

  it("GET은 완전한 인력 디렉터리가 있으면 그 목록으로 거른다", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w2", monthKey: "2026-07", blocks: [{ date: "2026-07-10" }] });
    await db().collection("directories").doc("workers").set({
      complete: true, entries: { w1: { name: "w1", roles: ["worker"] } }, updatedAt: NOW,
    });

    // w2는 사용자 문서로는 활성이지만 디렉터리에 없다 — 디렉터리를 믿는다(사용자 문서를 읽지 않는다).
    const { body } = await send("GET", undefined, "staff-1", "?month=2026-07");
    expect((body.month as { byWorker: unknown }).byWorker).toEqual({ w1: [BLOCK] });
  });

  it("PUT은 앞뒤 공백을 뗀 사유 20자까지 받고, 넘으면 400이며 아무것도 쓰지 않는다(D4-07)", async () => {
    const reason = "가".repeat(20);
    expect(await put({ workerId: "w1", monthKey: "2026-07", blocks: [{ date: "2026-07-03", reason: ` ${reason} ` }] }))
      .toMatchObject({ status: 200 });
    expect(await put({ workerId: "w1", monthKey: "2026-07", blocks: [{ date: "2026-07-04", reason: `${reason}가` }] }))
      .toEqual({ status: 400, body: { error: "invalid-worker-availability-input" } });
    expect(await byWorker("2026-07")).toEqual({ w1: [{ date: "2026-07-03", reason }] });
  });
});

// `byWorker.{id}` 경로는 `FieldPath`로 써서 백틱·공백이 든 id도 한 키다. `.`이 든 id는 SDK가 거부해 500이었고, DELETE는 대상을 확인하지
// 않아 아무 id나 공유 문서에 키를 쌓았다(A3-027) — 이제 `.`은 입구 400, DELETE도 계정 문서를 확인한다(비우기라 사용 중지 계정도 된다 — D4-02 ③).
describe("인력 id — 공유 문서의 키", () => {
  beforeEach(async () => {
    const batch = db().batch();
    for (const uid of ["w`1", "w 2", "w.3"]) {
      batch.set(db().collection("users").doc(uid), { name: uid, role: "worker", roles: ["worker"], isActive: true, createdAt: NOW });
    }
    await batch.commit();
  });

  it("백틱·공백이 든 id는 정확히 그 키로 저장·삭제되고 다른 인력은 그대로다", async () => {
    await put({ workerId: "w1", weekly: MON });
    expect(await put({ workerId: "w`1", weekly: TUE })).toEqual({ status: 200, body: { success: true } });
    expect(await put({ workerId: "w 2", weekly: {} })).toEqual({ status: 200, body: { success: true } });
    const stored = await byWorker("weekly");
    expect(stored).toEqual({ w1: MON, "w`1": TUE, "w 2": {} });
    expect(Object.keys(stored!).sort()).toEqual(["w 2", "w1", "w`1"]);

    expect(await put({ workerId: "w`1", weekly: null })).toMatchObject({ status: 200 });
    expect(await del({ workerId: "w 2" })).toMatchObject({ status: 200 });
    expect(await byWorker("weekly")).toEqual({ w1: MON });

    expect(await put({ workerId: "w`1", monthKey: "2026-07", blocks: [BLOCK] })).toMatchObject({ status: 200 });
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [{ date: "2026-07-10" }] });
    expect(await del({ workerId: "w`1", monthKey: "2026-07" })).toMatchObject({ status: 200 });
    expect(await byWorker("2026-07")).toEqual({ w1: [{ date: "2026-07-10" }] });
  });

  it("`.`이 든 id는 활성 지원인력이어도 PUT·DELETE 모두 400이고 문서·감사 로그를 바꾸지 않는다", async () => {
    await put({ workerId: "w1", weekly: MON });
    const auditsBefore = (await db().collection("auditLogs").get()).size;

    for (const response of [
      await put({ workerId: "w.3", weekly: TUE }),
      await put({ workerId: "w.3", monthKey: "2026-07", blocks: [BLOCK] }),
      await del({ workerId: "w.3" }),
      await del({ workerId: "w.3", monthKey: "2026-07" }),
    ]) {
      expect(response).toEqual({ status: 400, body: { error: "invalid-worker-availability-input" } });
    }
    expect(await byWorker("weekly")).toEqual({ w1: MON });
    expect((await db().collection("workerAvailability").doc("2026-07").get()).exists).toBe(false);
    expect((await db().collection("auditLogs").get()).size).toBe(auditsBefore);
  });

  it("DELETE는 없는 인력의 키를 만들지 않는다 — 400 invalid-worker, 문서·감사 로그 그대로", async () => {
    await put({ workerId: "w1", weekly: MON });
    const auditsBefore = (await db().collection("auditLogs").get()).size;

    expect(await del({ workerId: "ghost" })).toEqual({ status: 400, body: { error: "invalid-worker" } });
    expect(await del({ workerId: "ghost", monthKey: "2026-07" })).toEqual({ status: 400, body: { error: "invalid-worker" } });
    expect(await byWorker("weekly")).toEqual({ w1: MON });
    expect((await db().collection("workerAvailability").doc("2026-07").get()).exists).toBe(false);
    expect((await db().collection("auditLogs").get()).size).toBe(auditsBefore);
  });

  // 비우기는 키를 만들지 않는다 — 사용 중지·역할을 잃은 계정의 남은 키를 지울 길이다(설계 D4-02 ③).
  it("DELETE는 사용 중지 인력·배정 대상이 아닌 계정의 남은 키를 비우고, 다른 인력은 그대로다", async () => {
    await put({ workerId: "w1", weekly: MON });
    await put({ workerId: "w2", weekly: TUE });
    await put({ workerId: "w2", monthKey: "2026-07", blocks: [BLOCK] });
    await db().collection("users").doc("w2").set({ isActive: false }, { merge: true });

    expect(await del({ workerId: "w2" })).toMatchObject({ status: 200 });
    expect(await del({ workerId: "w2", monthKey: "2026-07" })).toMatchObject({ status: 200 });
    expect(await del({ workerId: "staff-2" })).toMatchObject({ status: 200 });
    expect(await byWorker("weekly")).toEqual({ w1: MON });
    expect(await byWorker("2026-07")).toEqual({});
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

describe("내 근무 불가 — GET /api/worker-availability/mine (D8-08)", () => {
  async function mine(actor: string, query = "?month=2026-07") {
    const response = await GET_MINE(new NextRequest(`https://example.test/api/worker-availability/mine${query}`, {
      headers: { Authorization: `Bearer ${actor}` },
    }));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  }

  it("사회복지사가 적은 그 사람의 날짜·사유와 상시 시간만 돌려주고, 같은 문서의 다른 인력은 싣지 않는다", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });
    await put({ workerId: "w2", monthKey: "2026-07", blocks: [{ date: "2026-07-04", reason: "교육" }] });
    await put({ workerId: "w1", weekly: MON });
    await put({ workerId: "w2", weekly: {} });

    expect(await mine("w1")).toEqual({ status: 200, body: { month: "2026-07", blocks: [BLOCK], weekly: MON } });
    expect(await mine("w2")).toEqual({
      status: 200,
      body: { month: "2026-07", blocks: [{ date: "2026-07-04", reason: "교육" }], weekly: {} },
    });
    // 적힌 것이 없는 달·사람은 빈 목록과 미설정이다.
    expect(await mine("worker-1", "?month=2026-08")).toEqual({ status: 200, body: { month: "2026-08", blocks: [], weekly: null } });
  });

  it("지원인력 역할이 없으면 403이고, 다른 사람 id를 물을 길이 없다(토큰의 uid만 본다)", async () => {
    await put({ workerId: "w1", monthKey: "2026-07", blocks: [BLOCK] });
    expect(await mine("staff-1")).toEqual({ status: 403, body: { error: "worker-required" } });
    expect(await mine("coach-1")).toEqual({ status: 403, body: { error: "worker-required" } });
    expect(await mine("w2", "?month=2026-07&workerId=w1")).toEqual({
      status: 200, body: { month: "2026-07", blocks: [], weekly: null },
    });
  });
});

// 관리 › 데이터 '오래된 기록 정리'(설계 D8-06·D10-08) — 근무 불가 월 문서와 호출 제한 버킷을 실제 Firestore로 정리한다
// (범위 조회·count()·Timestamp 저장은 가짜 DB가 흉내만 낸다 — 판정은 `src/server/routes/admin/retention.test.ts`).
describe("오래된 기록 정리 — 실제 Firestore", () => {
  async function retention(apply: boolean) {
    const response = await RETENTION(new NextRequest("https://example.test/api/admin/retention", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer admin-1" },
      body: JSON.stringify({ apply }),
    }));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  }

  it("지난 달 문서를 지우고 남는 달에 만료일(Timestamp)을 붙이고, 오래된 버킷만 지운다 — 상시 문서·새 버킷은 그대로", async () => {
    const batch = db().batch();
    batch.set(db().collection("workerAvailability").doc("2025-10"), { byWorker: { w1: [{ date: "2025-10-02", reason: "병원" }] } });
    batch.set(db().collection("workerAvailability").doc("2025-12"), { byWorker: { w1: [{ date: "2025-12-24" }] } });
    batch.set(db().collection("workerAvailability").doc("weekly"), { byWorker: { w1: MON } });
    batch.set(db().collection("scheduleMutationRateLimits").doc("search-staff-1"), { windowStartAt: "2026-11-30T09:00:00.000Z", count: 3 });
    batch.set(db().collection("scheduleMutationRateLimits").doc("staff-1"), { windowStartAt: "2026-12-13T23:59:00.000Z", count: 1 });
    batch.set(db().collection("reportCaches").doc("monthlyUsage-2026"), { usage: {} });
    await batch.commit();

    const counts = { availabilityMonthsTagged: 1, availabilityMonthsExpired: 1, staleRateLimitBuckets: 1, legacyMonthlyUsageCaches: 1 };
    expect(await retention(false)).toEqual({ status: 200, body: { applied: false, counts, bucketsRemaining: false } });
    expect((await db().collection("workerAvailability").doc("2025-10").get()).exists).toBe(true);

    expect(await retention(true)).toEqual({ status: 200, body: { applied: true, counts, bucketsRemaining: false } });
    expect((await db().collection("workerAvailability").listDocuments()).map((ref) => ref.id).sort()).toEqual(["2025-12", "weekly"]);
    const kept = (await db().collection("workerAvailability").doc("2025-12").get()).data()!;
    expect(kept.expireAt.toDate().toISOString()).toBe("2026-12-31T15:00:00.000Z");
    expect(kept.byWorker).toEqual({ w1: [{ date: "2025-12-24" }] });
    expect((await db().collection("workerAvailability").doc("weekly").get()).data()).not.toHaveProperty("expireAt");
    const buckets = (await db().collection("scheduleMutationRateLimits").listDocuments()).map((ref) => ref.id).sort();
    expect(buckets).toEqual(["retention-cleanup-admin-1", "staff-1"]);
    expect((await db().collection("reportCaches").doc("monthlyUsage-2026").get()).exists).toBe(false);
  });
});
