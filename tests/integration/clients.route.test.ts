// tests/integration/clients.route.test.ts
// 대상자 저장(POST·DELETE /api/clients) 통합 테스트(A3-008) — 원본과 **검색용 요약(`directories/clients`)의 병합**을 실제 Firestore로 본다.
//
// 요약은 문서 1건에 전 대상자의 이름·팀이 `entries.{id}`로 들어 있고, 라우트는 원본과 같은 트랜잭션에서 그 항목만 `merge: true`로 고친다.
// merge는 맵을 **깊게** 병합하므로 비운 팀은 `FieldValue.delete()`로 명시해야 지워지고(옛 팀이 남던 사고), 비활성·삭제는 항목째 지운다.
// 단위 테스트(`src/server/routes/clients.test.ts`)는 그 **payload**를 보고, 여기서는 에뮬레이터의 **결과**를 본다: 원본 키가 정말 사라지는지,
// 요약의 다른 항목·전체 재작성 표시(`complete`)가 그대로인지, 증분 갱신이 없는 문서를 만들 때 조각을 전체로 위장하지 않는지,
// 한 항목이라도 막히면 원본·요약·감사 로그 어느 것도 바뀌지 않는지(트랜잭션 원자성). 완전 삭제가 그 대상자의 캐시·게이트·신호를
// 함께 지우는지(설계 D8-06 · 실행 목록 E59 ③ — `src/server/schedules/clientCachePurge.ts`).
// 토큰 확인(`verifyIdToken` — `Bearer <uid>`면 그 uid)만 가짜이고 사용자 문서·트랜잭션은 에뮬레이터 그대로다.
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

import { DELETE, POST } from "@/app/api/clients/route";
import { getAdminDb, invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import type { Firestore } from "@/server/firebase/firestore";

// 다른 통합 테스트 파일과 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다. 실제 `getAdminDb`는 첫 앱을 쓰므로
// 이 앱이 첫 앱이어야 한다(beforeAll에서 확인).
const APP_NAME = "clients-route";
const app = getApps().find((candidate) => candidate.name === APP_NAME)
  ?? initializeApp({ projectId: "clients-route-integration" }, APP_NAME);

function db(): Firestore {
  return getAdminDb();
}

const NOW = "2026-07-01T00:00:00.000Z";

async function send(method: "POST" | "DELETE", body: unknown, actor = "admin-1") {
  const handler = method === "POST" ? POST : DELETE;
  const response = await handler(new NextRequest("https://example.test/api/clients", {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${actor}` },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
const save = (items: unknown[], actor?: string) => send("POST", { items }, actor);

async function client(id: string) {
  return (await db().collection("clients").doc(id).get()).data();
}
async function directory() {
  return (await db().collection("directories").doc("clients").get()).data();
}

/** 모든 문서(경로 → 데이터) — 거부된 요청의 앞뒤가 같아야 한다. */
async function allDocuments(): Promise<Record<string, unknown>> {
  const documents: Record<string, unknown> = {};
  for (const collection of await db().listCollections()) {
    for (const doc of (await collection.get()).docs) documents[doc.ref.path] = doc.data();
  }
  return documents;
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
  batch.set(db().collection("users").doc("admin-1"), { name: "관리자", role: "admin", roles: ["admin"], isActive: true, createdAt: NOW });
  batch.set(db().collection("users").doc("staff-1"), { name: "사회복지사", role: "staff", roles: ["staff"], isActive: true, createdAt: NOW });
  batch.set(db().collection("clients").doc("c1"), {
    name: "김민수", team: "1팀", isActive: true, assigneeIds: ["staff-1"], createdAt: NOW,
    serviceLimits: { 활동지원: 40 }, longTermCareGrade: "3등급", longTermCareDaycareBonus: true,
  });
  batch.set(db().collection("clients").doc("c2"), { name: "이영희", team: "2팀", isActive: true, assigneeIds: [], createdAt: NOW });
  // 전체 재작성으로 만든 요약(complete) — 증분 갱신은 이 표시와 다른 항목을 건드리지 않아야 한다.
  batch.set(db().collection("directories").doc("clients"), {
    complete: true, updatedAt: NOW,
    entries: { c1: { name: "김민수", team: "1팀" }, c2: { name: "이영희", team: "2팀" } },
  });
  await batch.commit();
});

describe("원본 키 지우기 — 빈 칸 = 삭제", () => {
  it("팀을 비우면 원본과 요약 항목 모두에서 팀 키가 사라지고, 요약의 다른 항목·complete 표시는 그대로다", async () => {
    expect(await save([{ id: "c1", data: {}, deleteFields: ["team"] }])).toEqual({ status: 200, body: { success: true } });

    const stored = await client("c1");
    expect(stored).not.toHaveProperty("team");
    expect(stored).toMatchObject({ name: "김민수", longTermCareGrade: "3등급" });
    const summary = await directory();
    expect(summary!.complete).toBe(true);
    expect(summary!.entries).toEqual({ c1: { name: "김민수" }, c2: { name: "이영희", team: "2팀" } });
  });

  it("사회복지사가 담당 대상자의 서비스 설정을 비우면 그 키만 사라지고 나머지·요약은 그대로다", async () => {
    const summaryBefore = (await directory())!.entries;
    expect(await save([{ id: "c1", data: { defaultSessionHours: 2 }, deleteFields: ["longTermCareGrade", "longTermCareDaycareBonus"] }], "staff-1"))
      .toEqual({ status: 200, body: { success: true } });

    const stored = await client("c1");
    expect(stored).not.toHaveProperty("longTermCareGrade");
    expect(stored).not.toHaveProperty("longTermCareDaycareBonus");
    expect(stored).toMatchObject({ name: "김민수", team: "1팀", defaultSessionHours: 2, serviceLimits: { 활동지원: 40 } });
    expect((await directory())!.entries).toEqual(summaryBefore);
  });

  it("서비스 한도는 맵째 바뀐다 — 보내지 않은 서비스의 옛 한도가 남지 않는다", async () => {
    expect(await save([{ id: "c1", data: { serviceLimits: { 돌봄코치: 12 } } }], "staff-1")).toMatchObject({ status: 200 });
    expect((await client("c1"))!.serviceLimits).toEqual({ 돌봄코치: 12 });
  });
});

describe("요약 항목 — 활성 대상자만, 이름·팀만", () => {
  it("비활성화하면 요약에서 빠지고(원본은 남는다), 다시 활성으로 고치면 돌아온다", async () => {
    expect(await send("DELETE", { ids: ["c1"] })).toEqual({ status: 200, body: { success: true } });
    expect(await client("c1")).toMatchObject({ isActive: false, name: "김민수" });
    expect((await directory())!.entries).toEqual({ c2: { name: "이영희", team: "2팀" } });

    expect(await save([{ id: "c1", data: { isActive: true } }])).toMatchObject({ status: 200 });
    expect((await directory())!.entries).toEqual({ c1: { name: "김민수", team: "1팀" }, c2: { name: "이영희", team: "2팀" } });
  });

  it("요약이 없을 때 만든 대상자는 그 한 명만 담고 complete를 찍지 않는다 — 조각이 전체로 위장되지 않게(읽는 쪽은 원본으로 폴백한다)", async () => {
    await db().collection("directories").doc("clients").delete();
    expect(await save([{ data: { name: "최대상", team: "3팀", longTermCareGrade: "2등급", longTermCareDaycareBonus: true } }])).toMatchObject({ status: 200 });

    const summary = await directory();
    expect(summary).not.toHaveProperty("complete");
    const entries = Object.values(summary!.entries as Record<string, unknown>);
    expect(entries).toEqual([{ name: "최대상", team: "3팀" }]);
  });

  it("완전 삭제는 원본과 요약 항목을 함께 지운다", async () => {
    expect(await send("DELETE", { ids: ["c2"], mode: "hard" })).toEqual({ status: 200, body: { success: true } });
    expect(await client("c2")).toBeUndefined();
    expect((await directory())!.entries).toEqual({ c1: { name: "김민수", team: "1팀" } });
  });

  it("완전 삭제는 그 대상자의 대상자-월 캐시(근무가 없던 달 포함)·게이트·신호를 함께 지우고, 다른 대상자 것은 그대로 둔다", async () => {
    const batch = db().batch();
    // 근무를 모두 지운 뒤 남은 것 — 신호의 달(2026-03)에 게이트, 달력을 열었던 달마다 캐시(근무가 없던 2026-08 포함).
    batch.set(db().collection("scheduleVersions").doc("c2"), { clientId: "c2", version: 3, trackedVersion: 3, months: { "2026-03": 3 } });
    batch.set(db().collection("reportSources").doc("schedulesClient-c2-2026-03"), { version: 3 });
    for (const month of ["2026-02", "2026-03", "2026-08"]) {
      batch.set(db().collection("reportCaches").doc(`clientMonth-c2-${month}`), { scope: "clientMonth", clientId: "c2", schedules: [] });
    }
    batch.set(db().collection("scheduleVersions").doc("c1"), { clientId: "c1", version: 1, trackedVersion: 1, months: { "2026-03": 1 } });
    batch.set(db().collection("reportSources").doc("schedulesClient-c1-2026-03"), { version: 1 });
    batch.set(db().collection("reportCaches").doc("clientMonth-c1-2026-03"), { scope: "clientMonth", clientId: "c1", schedules: [] });
    await batch.commit();

    expect(await send("DELETE", { ids: ["c2"], mode: "hard" })).toEqual({ status: 200, body: { success: true } });
    const paths = Object.keys(await allDocuments()).filter((path) => /^(scheduleVersions|reportSources|reportCaches)\//.test(path));
    expect(paths.sort()).toEqual([
      "reportCaches/clientMonth-c1-2026-03",
      "reportSources/schedulesClient-c1-2026-03",
      "scheduleVersions/c1",
    ]);
  });
});

describe("원자성 — 한 항목이라도 막히면 원본·요약·감사 로그 어느 것도 바뀌지 않는다", () => {
  it("사회복지사가 담당 대상자와 담당 밖 대상자를 한 요청에 보낸다", async () => {
    const before = await allDocuments();
    expect(await save([
      { id: "c1", data: { defaultSessionHours: 2 } },
      { id: "c2", data: { defaultSessionHours: 2 } },
    ], "staff-1")).toEqual({ status: 403, body: { error: "unassigned-client" } });
    expect(await allDocuments()).toEqual(before);
  });

  it("관리자가 고치기와 없는 대상자를 한 요청에 보낸다", async () => {
    const before = await allDocuments();
    expect(await save([
      { id: "c1", data: {}, deleteFields: ["team"] },
      { id: "gone", data: { name: "없음" } },
    ])).toEqual({ status: 404, body: { error: "client-not-found" } });
    expect(await allDocuments()).toEqual(before);
  });

  it("이력이 있는 대상자의 완전 삭제는 409이고, 함께 보낸 다른 대상자도 지우지 않는다", async () => {
    await db().collection("todos").doc("t1").set({ clientId: "c1", date: "2026-07-02", title: "방문" });
    const before = await allDocuments();
    expect(await send("DELETE", { ids: ["c2", "c1"], mode: "hard" })).toEqual({ status: 409, body: { error: "client-has-records" } });
    expect(await allDocuments()).toEqual(before);
  });
});
