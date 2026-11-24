// src/server/routes/admin/data-reset.test.ts
// 데이터 초기화(A3-008 · A3-005) — 운영 데이터 컬렉션(`RESET_COLLECTIONS`)만 지우고 계정·감사 로그·설정은 남긴다. 지우는 동안 점검
// 플래그(`systemOperations/data-reset` running)가 다른 요청을 막고, 실패하면 어디까지 지웠는지 남겨 같은 단추로 이어서 지운다.
// 역할·점검 중 통과·토큰 폐기 확인은 `accountRoutes.access.test.ts`. 두 관리자의 거의 동시 실행(대장 A3-017)은 고정하지 않는다.
// 인증 경계·레이트리밋은 진짜이고 Admin SDK만 메모리 대역이다.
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
import { DATA_RESET_CONFIRM_TEXT, RESET_COLLECTIONS } from "@/domain/admin/dataReset";
import { GET, POST } from "./data-reset";

const OPERATION = "systemOperations/data-reset";

function post(body: Record<string, unknown> = { confirmText: DATA_RESET_CONFIRM_TEXT }): Promise<Response> {
  return POST(new NextRequest("https://example.test/api/admin/data-reset", {
    method: "POST",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

/** 지우면 안 되는 것 — 계정·감사 로그·설정·월 시급(초기화 대상 밖). */
const KEPT = ["users/admin", "users/w1", "auditLogs/old", "settings/teamConfig", "monthlyRates/payroll-2026-01"];
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const remainingIn = (collection: string) => [...fakeFirebase.docs.keys()].filter((path) => path.startsWith(`${collection}/`));

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.spyOn(console, "error").mockImplementation(() => {});
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("w1", ["worker"]);
  const docs: Array<[string, Record<string, unknown>]> = [
    ["schedules/s1", { clientId: "c1" }], ["schedules/s2", { clientId: "c1" }], ["clients/c1", { name: "김민수" }],
    ["todos/t1", { content: "상담" }], ["holidayIndex/2026", { dates: {} }], ["reportCaches/x", {}], ["directories/workers", { complete: true }],
    ["auditLogs/old", { action: "todo.create" }], ["settings/teamConfig", { teams: ["1팀"] }], ["monthlyRates/payroll-2026-01", { defaultRate: 1 }],
  ];
  docs.forEach(([path, data]) => fakeFirebase.docs.set(path, data));
});

describe("POST /api/admin/data-reset", () => {
  it("운영 데이터 컬렉션만 모두 지우고 계정·감사 로그·설정은 남긴다 — 완료 상태와 감사 로그를 쓴다", async () => {
    let statusWhileDeleting: unknown;
    fakeFirebase.commitFailures.push({ match: (writes) => {
      if (statusWhileDeleting === undefined && writes.some((write) => write.kind === "delete")) statusWhileDeleting = fakeFirebase.docs.get(OPERATION)?.status;
      return false;
    }, error: new Error("never") });

    const response = await post();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ success: true, resumed: false, operationId: expect.any(String) });
    expect(body.deletedCounts).toMatchObject({ schedules: 2, clients: 1, todos: 1, holidayIndex: 1, reportCaches: 1, directories: 1, patterns: 0 });
    // 지우는 동안 점검 플래그가 서 있다 — 다른 요청은 503 maintenance-mode다.
    expect(statusWhileDeleting).toBe("running");
    RESET_COLLECTIONS.forEach((collection) => expect(remainingIn(collection)).toEqual([]));
    KEPT.forEach((path) => expect(fakeFirebase.docs.has(path), path).toBe(true));
    expect(fakeFirebase.docs.get(OPERATION)).toMatchObject({ status: "completed", currentCollectionIndex: RESET_COLLECTIONS.length });
    expect(fakeFirebase.docs.get(OPERATION)).not.toHaveProperty("currentCollection");
    const totalDeleted = Object.values(body.deletedCounts as Record<string, number>).reduce((sum, count) => sum + count, 0);
    expect(fakeWritesTo("auditLogs/").map((write) => write.data)).toEqual([
      expect.objectContaining({ action: "admin.data.reset", summary: { deletedCounts: body.deletedCounts, totalDeleted } }),
    ]);
  });

  it.each([["확인 문구가 다르다", { confirmText: `${DATA_RESET_CONFIRM_TEXT} ` }], ["확인 문구가 없다", {}]])("%s — 400 invalid-confirmation, 아무것도 지우거나 잠그지 않는다", async (_label, body) => {
    const response = await post(body);
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-confirmation" } });
    expect(fakeFirebase.writes).toEqual([]);
  });

  it("다른 초기화가 진행 중이면(10분 안에 갱신) 409 data-reset-in-progress — 지우지 않고 그 진행 상태도 덮지 않는다", async () => {
    const running = { status: "running", operationId: "op-other", ownerUid: "admin2", currentCollectionIndex: 1, updatedAt: minutesAgo(1) };
    fakeFirebase.docs.set(OPERATION, running);
    const response = await post();
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 409, body: { error: "data-reset-in-progress" } });
    expect(fakeFirebase.docs.get(OPERATION)).toEqual(running);
    expect(fakeFirebase.writes.filter((write) => !write.path.startsWith("scheduleMutationRateLimits/"))).toEqual([]);
  });

  it("중간에 실패하면 500 data-reset-failed(작업 id만) — 어디서 멈췄는지 남기고, 다시 누르면 그 컬렉션부터 이어서 끝낸다", async () => {
    fakeFirebase.commitFailures.push({
      match: (writes) => writes.some((write) => write.kind === "delete" && write.path.startsWith("clients/")),
      error: new Error("13 INTERNAL: projects/secret-project/databases/(default) 실패"),
    });
    const failed = await post();
    expect(failed.status).toBe(500);
    const failure = await failed.json();
    expect(failure).toEqual({ error: "data-reset-failed", operationId: expect.any(String) });
    expect(fakeFirebase.docs.get(OPERATION)).toMatchObject({ status: "failed", currentCollection: "clients", lastError: "data-reset-failed" });
    expect(remainingIn("schedules")).toEqual([]);
    expect(remainingIn("clients")).toEqual(["clients/c1"]);
    expect(fakeWritesTo("auditLogs/").map((write) => write.data)).toEqual([
      expect.objectContaining({ action: "admin.data.reset.failed", summary: expect.objectContaining({ currentCollection: "clients" }) }),
    ]);

    const resumed = await post();
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).toMatchObject({ resumed: true, operationId: failure.operationId, deletedCounts: { schedules: 2, clients: 1 } });
    RESET_COLLECTIONS.forEach((collection) => expect(remainingIn(collection)).toEqual([]));
  });

  it("멈춘 지 10분이 넘은 진행 상태는 이어받는다 — 이미 지난 컬렉션은 다시 훑지 않는다", async () => {
    fakeFirebase.docs.set(OPERATION, {
      status: "running", operationId: "op-stale", ownerUid: "admin2", currentCollectionIndex: 2, deletedCounts: { schedules: 5 }, updatedAt: minutesAgo(11),
    });
    const response = await post();
    expect(await response.json()).toMatchObject({ success: true, resumed: true, operationId: "op-stale", deletedCounts: { schedules: 5, todos: 1 } });
    expect(fakeFirebase.log).not.toContain("list schedules");
    expect(remainingIn("schedules")).toHaveLength(2);
  });
});

describe("GET /api/admin/data-reset", () => {
  it("진행 상태를 그대로 돌려준다(없으면 null) — 화면이 이어서 지울지 판단한다", async () => {
    expect(await (await GET(new NextRequest("https://example.test/api/admin/data-reset", { headers: { Authorization: "Bearer admin" } }))).json()).toEqual({ state: null });
    fakeFirebase.docs.set(OPERATION, { status: "failed", currentCollection: "clients" });
    const response = await GET(new NextRequest("https://example.test/api/admin/data-reset", { headers: { Authorization: "Bearer admin" } }));
    expect(await response.json()).toEqual({ state: { status: "failed", currentCollection: "clients" } });
  });
});
