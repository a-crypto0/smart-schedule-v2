// src/server/routes/todos/[id]/done.test.ts
// 할 일 완료 표시(A3-008) — 완료 여부·고친 사람·시각만 바꾸고(내용·공개 범위는 그대로), 사회복지사는 담당 대상자의 할 일만 표시한다.
// 지원인력·주거코치는 편집자 경계에서 막힌다(`editRoutes.access.test.ts`). 인증 경계는 진짜이고 Admin SDK만 메모리 대역이다.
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
import { PATCH } from "./done";

function patch(id: string, body: unknown, authorization = "Bearer staff1"): Promise<Response> {
  return PATCH(new NextRequest(`https://example.test/api/todos/${id}/done`, {
    method: "PATCH",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) });
}

const STORED = {
  date: "2026-11-20", content: "보호자 상담", isDone: false, visibleToWorkers: true,
  createdBy: "admin", updatedBy: "admin", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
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
  fakeFirebase.docs.set("clients/mine", { name: "김담당", isActive: true, assignedStaffIds: ["staff1"] });
  fakeFirebase.docs.set("clients/other", { name: "박남의", isActive: true, assignedStaffIds: ["staff2"] });
  fakeFirebase.docs.set("todos/t-mine", { ...STORED, clientId: "mine", clientName: "김담당" });
  fakeFirebase.docs.set("todos/t-other", { ...STORED, clientId: "other", clientName: "박남의" });
  fakeFirebase.docs.set("todos/t-center", { ...STORED, clientId: null, clientName: "" });
  // 지운 대상자 — staff1 담당(gone)·담당 밖(gone-other), 문서가 없는 대상자(nobody)의 할 일.
  fakeFirebase.docs.set("clients/gone", { name: "이지움", isActive: false, assignedStaffIds: ["staff1"] });
  fakeFirebase.docs.set("clients/gone-other", { name: "최지움", isActive: false, assignedStaffIds: ["staff2"] });
  fakeFirebase.docs.set("todos/t-gone", { ...STORED, clientId: "gone", clientName: "이지움" });
  fakeFirebase.docs.set("todos/t-gone-other", { ...STORED, clientId: "gone-other", clientName: "최지움" });
  fakeFirebase.docs.set("todos/t-orphan", { ...STORED, clientId: "nobody", clientName: "없음" });
});

describe("PATCH /api/todos/[id]/done", () => {
  it("담당 대상자의 할 일 — 완료 여부·고친 사람·시각만 바꾸고 감사 로그를 남긴다", async () => {
    expect((await patch("t-mine", { isDone: true })).status).toBe(200);
    const [update] = fakeWritesTo("todos/");
    expect(update.kind).toBe("update");
    expect(Object.keys(update.data ?? {}).sort()).toEqual(["isDone", "updatedAt", "updatedBy"]);
    expect(fakeFirebase.docs.get("todos/t-mine")).toMatchObject({ ...STORED, isDone: true, updatedBy: "staff1", updatedAt: expect.not.stringMatching(STORED.updatedAt) });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "todo.update" });
  });

  it.each([["t-other"], ["t-center"]])("사회복지사는 %s(담당 밖·센터 공통)를 표시할 수 없다 — 403 unassigned-client", async (id) => {
    await expectRejected(await patch(id, { isDone: true }), 403, "unassigned-client");
  });

  // 사용자 결정 2026-11-25 — 사회복지사에게 지운(비활성) 담당 대상자는 없는 대상자다. 범위 밖은 지웠든 없든 403(설계 D3-05).
  it.each([
    ["t-gone", 404, "client-not-found"],
    ["t-gone-other", 403, "unassigned-client"],
    ["t-orphan", 403, "unassigned-client"],
  ] as const)("사회복지사는 지운·없는 대상자의 할 일(%s)을 표시할 수 없다 — %s %s", async (id, status, code) => {
    await expectRejected(await patch(id, { isDone: true }), status, code);
  });

  it("관리자는 지운 대상자의 할 일도 표시한다(정리는 관리자 몫)", async () => {
    expect((await patch("t-gone", { isDone: true }, "Bearer admin")).status).toBe(200);
    expect(fakeFirebase.docs.get("todos/t-gone")).toMatchObject({ isDone: true, updatedBy: "admin" });
  });

  it("관리자는 센터 공통 할 일도 표시한다", async () => {
    expect((await patch("t-center", { isDone: true }, "Bearer admin")).status).toBe(200);
    expect(fakeFirebase.docs.get("todos/t-center")).toMatchObject({ isDone: true, updatedBy: "admin" });
  });

  it("없는 할 일은 404 todo-not-found", async () => {
    await expectRejected(await patch("t-none", { isDone: true }), 404, "todo-not-found");
  });

  it.each([
    ["완료 여부가 불리언이 아니다", "t-mine", { isDone: "yes" }],
    ["완료 여부가 없다", "t-mine", {}],
    ["id 형식", "__bad__", { isDone: true }],
  ])("%s — 400 invalid-todo-input, 읽기 전에 끊는다", async (_label, id, body) => {
    fakeFirebase.log.length = 0;
    await expectRejected(await patch(id, body), 400, "invalid-todo-input");
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx."))).toEqual([]);
  });
});
