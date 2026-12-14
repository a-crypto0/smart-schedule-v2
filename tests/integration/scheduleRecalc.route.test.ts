// tests/integration/scheduleRecalc.route.test.ts
// '근무 다시 계산'(설계 E32 서버 몫 — D10-07) 통합 테스트 — **실제 Firestore**에서 미리 보기·실행·멱등과, 읽은 뒤 바뀐 근무를 덮어쓰지 않는
// `lastUpdateTime` 조건(FAILED_PRECONDITION을 건너뜀으로 세는 판정)을 본다. 가짜 DB는 조건을 흉내 낼 뿐이라 SDK가 실제로 내는 오류 코드는
// 여기서만 확인된다. 계획·검증·변경 이력 모양은 핸들러 테스트(`src/server/routes/admin/schedule-recalc.test.ts`). 날짜 목록·대상자 한 명(설계 E32 —
// U37)은 실제 Firestore에서 조회(대상자 + 서비스 in + 날짜 범위, 인력 + 날짜 범위)가 도는지만 — 계획은 `schedule-recalc.targets.test.ts`.
// Auth는 메모리 대역(토큰 = uid)이고 Firestore는 에뮬레이터 그대로다.
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getApps, initializeApp } from "firebase-admin/app";

vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => ({ uid: token, auth_time: Math.floor(Date.now() / 1000) }),
    getUser: async (uid: string) => ({ uid, displayName: uid, disabled: false }),
  }),
}));

import { POST } from "@/app/api/admin/schedule-recalc/route";
import { getAdminDb, invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import type { Firestore } from "@/server/firebase/firestore";
import { commitScheduleUpdateBatches } from "@/server/schedules/scheduleUpdateBatches";

// 다른 통합 테스트 파일과 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다(`adminAccounts.route.test.ts`와 같은 방식).
const APP_NAME = "schedule-recalc";
const app = getApps().find((candidate) => candidate.name === APP_NAME)
  ?? initializeApp({ projectId: "schedule-recalc-integration" }, APP_NAME);

function db(): Firestore {
  return getAdminDb();
}

const DECEMBER = { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치", "일용근로"] };

async function post(body: Record<string, unknown>) {
  const response = await POST(new NextRequest("https://example.test/api/admin/schedule-recalc", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer admin" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

const shift = (over: Record<string, unknown>) => ({
  clientId: "c1", clientName: "김민수", workerId: "w1", workerName: "이영희", service: "돌봄코치",
  date: "2026-12-02", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, hours: 3.5, ...over,
});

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
  batch.set(db().collection("users").doc("admin"), { name: "관리자", role: "admin", roles: ["admin"], isActive: true });
  batch.set(db().collection("clients").doc("c1"), { name: "김민수", isActive: true });
  batch.set(db().collection("holidayIndex").doc("2026"), { complete: true, dates: { "2026-12-25": "성탄절" } });
  batch.set(db().collection("holidayIndex").doc("2027"), { complete: true, dates: {} });
  batch.set(db().collection("schedules").doc("s1"), shift({}));
  batch.set(db().collection("schedules").doc("s2"), shift({ service: "일용근로", date: "2026-12-03" }));
  batch.set(db().collection("schedules").doc("s0"), shift({ date: "2026-11-30" }));
  await batch.commit();
});

describe("POST /api/admin/schedule-recalc — 실제 Firestore", () => {
  it("날짜 목록과 대상자 한 명으로 고르면 그 날짜·그 대상자의 근무만 고친다(설계 E32)", async () => {
    const batch = db().batch();
    batch.set(db().collection("clients").doc("c2"), { name: "박서연", isActive: true });
    batch.set(db().collection("schedules").doc("x1"), shift({ date: "2026-12-25" }));
    batch.set(db().collection("schedules").doc("x2"), shift({ date: "2026-12-25", clientId: "c2", clientName: "박서연" }));
    batch.set(db().collection("schedules").doc("t1"), shift({ service: "활동지원", date: "2026-12-25", hours: 4, bonusHours: 0 }));
    await batch.commit();

    const preview = await post({ dates: ["2026-12-25"], services: ["활동지원", "자부담", "돌봄코치"], clientId: "c1" });
    expect(preview.status).toBe(200);
    expect((preview.body.items as Array<{ id: string }>).map((item) => item.id).sort()).toEqual(["t1", "x1"]);
    const applied = await post({ dates: ["2026-12-25"], services: ["돌봄코치"], clientId: "c1", apply: true });
    expect(applied.body).toMatchObject({ applied: true, updatedCount: 1 });
    expect((await db().collection("schedules").doc("x1").get()).data()).toMatchObject({ hours: 4 });
    expect((await db().collection("schedules").doc("x2").get()).data()).toMatchObject({ hours: 3.5 });
    expect((await db().collection("schedules").doc("s1").get()).data()).toMatchObject({ hours: 3.5 });
  });

  it("미리 보기는 쓰지 않고, 실행은 근무와 캐시 게이트·신호·변경 이력을 쓰며, 다시 실행하면 바뀐 것이 없다", async () => {
    const preview = await post(DECEMBER);
    expect(preview).toMatchObject({ status: 200, body: { applied: false, readCount: 3, changeCount: 2 } });
    expect((await db().collection("schedules").doc("s1").get()).data()?.hours).toBe(3.5);

    const applied = await post({ ...DECEMBER, apply: true });
    expect(applied).toEqual({ status: 200, body: { applied: true, changeCount: 2, updatedCount: 2, skippedCount: 0, months: ["2026-12"] } });
    expect((await db().collection("schedules").doc("s1").get()).data()).toMatchObject({ hours: 4, updatedBy: "admin" });
    expect((await db().collection("schedules").doc("s0").get()).data()?.hours).toBe(3.5);
    const gates = await db().getAll(
      db().collection("reportSources").doc("schedules-2026-12"),
      db().collection("reportSources").doc("schedulesClient-c1-2026-12"),
      db().collection("reportSources").doc("schedulesWorker-w1-2026-12"),
      db().collection("scheduleVersions").doc("c1"),
    );
    expect(gates.map((snap) => snap.exists)).toEqual([true, true, true, true]);
    const audits = await db().collection("auditLogs").where("action", "==", "admin.schedule.recalc").get();
    expect(audits.docs.map((doc) => doc.data().summary)).toEqual([
      { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치", "일용근로"], changedCount: 2, skippedCount: 0 },
    ]);

    expect(await post({ ...DECEMBER, apply: true })).toEqual({
      status: 200, body: { applied: true, changeCount: 0, updatedCount: 0, skippedCount: 0, months: [] },
    });
    expect((await db().collection("auditLogs").where("action", "==", "admin.schedule.recalc").get()).size).toBe(1);
  });

  it("읽은 뒤 누가 근무를 고쳤으면 그 배치는 FAILED_PRECONDITION으로 거부돼 건너뛰고, 새 값을 덮어쓰지 않는다", async () => {
    const ref = db().collection("schedules").doc("s1");
    const stale = await ref.get();
    await ref.update({ endTime: "15:00", hours: 5.5 });

    const skipped = await commitScheduleUpdateBatches(db(), [
      { ref, source: shift({}), data: { hours: 4 }, lastUpdateTime: stale.updateTime },
    ], new Date().toISOString());
    expect(skipped).toEqual({ batches: 0, committed: 0, skipped: 1, cacheWrites: 0 });
    expect((await ref.get()).data()).toMatchObject({ endTime: "15:00", hours: 5.5 });
    expect((await db().collection("reportSources").doc("schedules-2026-12").get()).exists).toBe(false);

    const fresh = await ref.get();
    const committed = await commitScheduleUpdateBatches(db(), [
      { ref, source: shift({}), data: { note: "다시 읽은 값으로" }, lastUpdateTime: fresh.updateTime },
    ], new Date().toISOString());
    expect(committed).toMatchObject({ batches: 1, committed: 1, skipped: 0 });
  });
});
