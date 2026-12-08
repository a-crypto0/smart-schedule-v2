// src/server/routes/patterns/[id]/active.test.ts
// 반복 패턴 켜기·끄기(A3-008) — 활성 여부와 시각만 바꾸고, 사회복지사는 담당 대상자의 패턴만(범위 밖은 지웠든 없든 403 — 설계 D3-05, 지운
// 담당 대상자는 404). 끄기는 지운 대상자의 패턴도 관리자가 하고(A3-028), 켜기는 활성 대상자만(누구나 400 invalid-client).
// 인증 경계는 진짜이고 Admin SDK만 메모리 대역이다.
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

function patch(id: string, body: unknown, authorization = "Bearer staff1"): Promise<Response> {
  return PATCH(new NextRequest(`https://example.test/api/patterns/${id}/active`, {
    method: "PATCH",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) });
}

const STORED = {
  dayOfWeek: [1], service: "활동지원", workerId: "w1", workerName: "김인력", startTime: "09:00", endTime: "12:00",
  skipHolidays: false, holidayPolicy: "include", note: "", isActive: true, createdAt: "2026-11-01T00:00:00.000Z",
};

async function expectRejected(response: Response, status: number, code: string) {
  expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
  expect(fakeFirebase.writes).toEqual([]);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("staff1", ["staff"]);
  fakeFirebase.docs.set("clients/mine", { name: "김담당", isActive: true, assignedStaffIds: ["staff1", "w1"] });
  fakeFirebase.docs.set("clients/other", { name: "박남의", isActive: true, assignedStaffIds: ["staff2", "w1"] });
  fakeFirebase.docs.set("patterns/p-mine", { ...STORED, clientId: "mine", clientName: "김담당" });
  fakeFirebase.docs.set("patterns/p-other", { ...STORED, clientId: "other", clientName: "박남의" });
  fakeFirebase.docs.set("clients/gone", { name: "이지움", isActive: false, assignedStaffIds: ["staff1", "w1"] });
  fakeFirebase.docs.set("clients/gone-other", { name: "최지움", isActive: false, assignedStaffIds: ["staff2", "w1"] });
  fakeFirebase.docs.set("patterns/p-gone", { ...STORED, clientId: "gone", clientName: "이지움" });
  fakeFirebase.docs.set("patterns/p-gone-other", { ...STORED, clientId: "gone-other", clientName: "최지움" });
  fakeFirebase.docs.set("patterns/p-orphan", { ...STORED, clientId: "nobody", clientName: "없음" });
});

describe("PATCH /api/patterns/[id]/active", () => {
  it("담당 대상자의 패턴을 끈다 — 활성 여부·시각만 바꾸고 감사 로그를 남긴다", async () => {
    expect((await patch("p-mine", { isActive: false })).status).toBe(200);
    const [update] = fakeWritesTo("patterns/");
    expect(update.kind).toBe("update");
    expect(Object.keys(update.data ?? {}).sort()).toEqual(["isActive", "updatedAt"]);
    expect(fakeFirebase.docs.get("patterns/p-mine")).toMatchObject({ ...STORED, isActive: false });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "pattern.update" });
  });

  it("사회복지사는 담당 밖 패턴을 끌 수 없다 — 403 unassigned-client", async () => {
    await expectRejected(await patch("p-other", { isActive: false }), 403, "unassigned-client");
  });

  it("관리자는 담당과 무관하게 켜고 끈다", async () => {
    expect((await patch("p-other", { isActive: false }, "Bearer admin")).status).toBe(200);
    expect(fakeFirebase.docs.get("patterns/p-other")).toMatchObject({ isActive: false });
  });

  it.each([
    ["p-gone", 404, "client-not-found"],
    ["p-gone-other", 403, "unassigned-client"],
    ["p-orphan", 403, "unassigned-client"],
  ] as const)("사회복지사는 지운·없는 대상자의 패턴(%s)을 끌 수 없다 — %s %s", async (id, status, code) => {
    await expectRejected(await patch(id, { isActive: false }), status, code);
  });

  it("관리자는 지운·없는 대상자의 패턴을 끈다(정리, A3-028)", async () => {
    expect((await patch("p-gone", { isActive: false }, "Bearer admin")).status).toBe(200);
    expect((await patch("p-orphan", { isActive: false }, "Bearer admin")).status).toBe(200);
    expect(fakeFirebase.docs.get("patterns/p-gone")).toMatchObject({ isActive: false });
  });

  it.each([["Bearer admin"], ["Bearer staff1"]])("지운 대상자의 패턴은 켤 수 없다(%s) — 400 invalid-client, 그 대상자에게 저장이다", async (authorization) => {
    fakeFirebase.docs.set("patterns/p-gone", { ...STORED, clientId: "gone", clientName: "이지움", isActive: false });
    await expectRejected(await patch("p-gone", { isActive: true }, authorization), 400, "invalid-client");
  });

  it("없는 패턴은 404 pattern-not-found", async () => {
    await expectRejected(await patch("p-none", { isActive: false }), 404, "pattern-not-found");
  });

  it.each([
    ["활성 여부가 불리언이 아니다", "p-mine", { isActive: "off" }],
    ["id 형식", "__bad__", { isActive: false }],
  ])("%s — 400 invalid-pattern-input, 읽기 전에 끊는다", async (_label, id, body) => {
    fakeFirebase.log.length = 0;
    await expectRejected(await patch(id, body), 400, "invalid-pattern-input");
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx."))).toEqual([]);
  });
});
