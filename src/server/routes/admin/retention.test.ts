// src/server/routes/admin/retention.test.ts — 관리 › 데이터 '오래된 기록 정리'(POST /api/admin/retention — 설계 D8-06 · 실행 목록 E59)
// 미리 보기는 읽기만, 실행은 ① 보존 기간이 지난 근무 불가 월 문서 지우기·남는 달에 만료일 붙이기(상시 문서는 그대로) ② 창이 시작된 지
// 이틀 넘은 호출 제한 기록 지우기(실행 1회 1,000건까지 — 남으면 알린다) ③ 옛 연 단위 이월 캐시 지우기. 바꾼 것이 있을 때만 변경 이력 1건,
// 도중에 실패하면 그때까지의 건수로 '도중에 멈춤'. 인가 행렬은 `src/server/routes/accountRoutes.access.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { MAX_BUCKET_DELETES_PER_RUN } from "@/domain/admin/retentionCleanup";
import { POST } from "./retention";

function post(body: Record<string, unknown> = {}): Promise<Response> {
  return POST(new NextRequest("https://example.test/api/admin/retention", {
    method: "POST",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

const auditLogs = () => fakeWritesTo("auditLogs/").map((write) => write.data);
const paths = (prefix: string) => [...fakeFirebase.docs.keys()].filter((path) => path.startsWith(prefix)).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T00:00:00.000Z"));
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.spyOn(console, "error").mockImplementation(() => {});
  seedFakeUser("admin", ["admin"]);
  // 근무 불가 — 2025-10은 보존 기간이 지났고(만료 2026-10-31 15:00Z), 2025-12는 만료일이 없고, 2026-07은 새 서버가 쓴 문서다.
  fakeFirebase.docs.set("workerAvailability/2025-10", { byWorker: { w1: [{ date: "2025-10-02", reason: "병원" }] } });
  fakeFirebase.docs.set("workerAvailability/2025-12", { byWorker: { w1: [{ date: "2025-12-24" }] } });
  fakeFirebase.docs.set("workerAvailability/2026-07", { byWorker: {}, expireAt: new Date("2027-07-31T15:00:00.000Z") });
  fakeFirebase.docs.set("workerAvailability/weekly", { byWorker: { w1: { 1: [] } } });
  // 호출 제한 — 창이 시작된 지 이틀 넘은 것만 지운다.
  fakeFirebase.docs.set("scheduleMutationRateLimits/search-u1", { windowStartAt: "2026-11-30T09:00:00.000Z", count: 3 });
  fakeFirebase.docs.set("scheduleMutationRateLimits/u2", { windowStartAt: "2026-12-13T23:59:00.000Z", count: 1 });
  // 옛 연 단위 이월 캐시 하나와 지금 쓰는 달 캐시 하나.
  fakeFirebase.docs.set("reportCaches/monthlyUsage-2026", { usage: {} });
  fakeFirebase.docs.set("reportCaches/monthlyUsage-2026-03", { usage: {} });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/admin/retention — 미리 보기", () => {
  it("종류별 건수만 돌려주고 정리할 문서는 쓰지 않는다", async () => {
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      applied: false,
      counts: { availabilityMonthsTagged: 1, availabilityMonthsExpired: 1, staleRateLimitBuckets: 1, legacyMonthlyUsageCaches: 1 },
      bucketsRemaining: false,
    });
    expect(fakeFirebase.writes.map((write) => write.path)).toEqual(["scheduleMutationRateLimits/retention-cleanup-admin"]);
  });
});

describe("POST /api/admin/retention — 실행", () => {
  it("지난 달·오래된 기록·옛 캐시를 지우고 남는 달에 만료일을 붙인다 — 상시 문서·새 문서·지금 캐시는 그대로", async () => {
    const response = await post({ apply: true });
    expect(await response.json()).toEqual({
      applied: true,
      counts: { availabilityMonthsTagged: 1, availabilityMonthsExpired: 1, staleRateLimitBuckets: 1, legacyMonthlyUsageCaches: 1 },
      bucketsRemaining: false,
    });
    expect(paths("workerAvailability/")).toEqual(["workerAvailability/2025-12", "workerAvailability/2026-07", "workerAvailability/weekly"]);
    expect(fakeWritesTo("workerAvailability/2025-12")).toEqual([
      { kind: "set", path: "workerAvailability/2025-12", data: { expireAt: new Date("2026-12-31T15:00:00.000Z") }, merge: true },
    ]);
    expect(fakeFirebase.docs.get("workerAvailability/2025-12")?.byWorker).toEqual({ w1: [{ date: "2025-12-24" }] });
    expect(paths("scheduleMutationRateLimits/")).toEqual([
      "scheduleMutationRateLimits/retention-cleanup-admin",
      "scheduleMutationRateLimits/u2",
    ]);
    expect(paths("reportCaches/")).toEqual(["reportCaches/monthlyUsage-2026-03"]);
    expect(auditLogs()).toEqual([expect.objectContaining({
      action: "admin.retention.cleanup",
      resource: "system",
      resourceId: "retention-cleanup",
      actorUid: "admin",
      summary: { availabilityMonthsTagged: 1, availabilityMonthsExpired: 1, staleRateLimitBuckets: 1, legacyMonthlyUsageCaches: 1 },
    })]);
  });

  it("두 번째 실행은 정리할 것이 없어 아무것도 쓰지 않고 변경 이력도 남기지 않는다", async () => {
    await post({ apply: true });
    fakeFirebase.writes.length = 0;
    const body = await (await post({ apply: true })).json();
    expect(body.counts).toEqual({ availabilityMonthsTagged: 0, availabilityMonthsExpired: 0, staleRateLimitBuckets: 0, legacyMonthlyUsageCaches: 0 });
    expect(fakeFirebase.writes.map((write) => write.path)).toEqual(["scheduleMutationRateLimits/retention-cleanup-admin"]);
  });

  it("오래된 호출 제한 기록이 1회 상한보다 많으면 상한만큼 지우고 남았다고 알린다", async () => {
    for (let index = 0; index < MAX_BUCKET_DELETES_PER_RUN; index += 1) {
      fakeFirebase.docs.set(`scheduleMutationRateLimits/old-${index}`, { windowStartAt: "2026-10-01T00:00:00.000Z", count: 1 });
    }
    const preview = await (await post()).json();
    expect(preview).toMatchObject({ counts: { staleRateLimitBuckets: MAX_BUCKET_DELETES_PER_RUN }, bucketsRemaining: true });
    const applied = await (await post({ apply: true })).json();
    expect(applied).toMatchObject({ counts: { staleRateLimitBuckets: MAX_BUCKET_DELETES_PER_RUN }, bucketsRemaining: true });
    const left = paths("scheduleMutationRateLimits/").filter((path) => !path.endsWith("/u2") && !path.endsWith("/retention-cleanup-admin"));
    expect(left).toHaveLength(1);
  });

  it("도중에 배치가 실패하면 500이고, 그때까지 커밋한 건수로 '도중에 멈춤'을 남긴다", async () => {
    for (let index = 0; index < 500; index += 1) {
      fakeFirebase.docs.set(`scheduleMutationRateLimits/old-${index}`, { windowStartAt: "2026-10-01T00:00:00.000Z", count: 1 });
    }
    let batches = 0;
    fakeFirebase.commitFailures.push({
      match: (writes) => writes.some((write) => write.kind === "delete") && (batches += 1) === 2,
      error: new Error("deadline exceeded"),
    });
    expect((await post({ apply: true })).status).toBe(500);
    expect(auditLogs()).toEqual([expect.objectContaining({
      action: "admin.retention.cleanup",
      summary: expect.objectContaining({ incomplete: true }),
    })]);
    const summary = auditLogs()[0]!.summary as Record<string, number>;
    expect(summary.availabilityMonthsExpired + summary.availabilityMonthsTagged + summary.staleRateLimitBuckets).toBe(450);
  });
});
