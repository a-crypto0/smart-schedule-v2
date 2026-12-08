// tests/integration/houseCoachShifts.route.test.ts
// 주거코치 근무 라우트(POST/DELETE /api/house-coach-shifts) 통합 테스트 — 락 경합 안내(사용자 결정 2026-11-18).
// Firestore 에뮬레이터 + firebase-admin으로 실제 트랜잭션을 돌린다. 인증(requireAdmin)만 스텁한다.
//
// 주거코치 근무는 근무 저장(/api/schedules)과 같은 date-* 락을 잡는다. 같은 날짜를 여럿이 동시에 저장해 SDK가 재시도를
// 다 쓰면 `10 ABORTED`가 던져지는데, 예전에는 이 원문이 500 `Internal server error`로 나갔다 — 근무 저장처럼
// 409 `schedule-busy`로 돌려주고 아무것도 쓰지 않는다. 화면은 자동으로 다시 보내지 않는다(사용자가 직접 다시 시도).
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const shared = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/server/firebase/admin", async () => {
  const { getApps, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  // 근무 라우트 통합 테스트와 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다.
  const app = getApps().find((candidate) => candidate.name === "house-coach")
    ?? initializeApp({ projectId: "house-coach-integration" }, "house-coach");
  shared.db = getFirestore(app);
  return {
    getAdminDb: () => shared.db,
    requireAdmin: async () => ({ uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"] }),
  };
});

import { DELETE, POST } from "@/app/api/house-coach-shifts/route";
import type { Firestore } from "@/server/firebase/firestore";

function db(): Firestore {
  return shared.db as Firestore;
}

const NOW = "2026-07-01T00:00:00.000Z";

function req(body: unknown): NextRequest {
  return {
    headers: { get: () => "Bearer test" },
    json: async () => body,
  } as unknown as NextRequest;
}

async function call(handler: typeof POST, body: unknown) {
  const res = await handler(req(body));
  return { status: res.status, body: (await res.json()) as { success?: boolean; error?: string } };
}

const workItem = {
  coachId: "coach-1", date: "2026-07-02", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, note: "",
};

async function shiftIds(): Promise<string[]> {
  return (await db().collection("houseCoachShifts").get()).docs.map((doc) => doc.id).sort();
}

async function auditCount(): Promise<number> {
  return (await db().collection("auditLogs").get()).size;
}

/** 첫 트랜잭션(레이트리밋 버킷)은 그대로, 두 번째(근무 저장·삭제)는 SDK가 재시도를 다 쓴 것처럼 던진다. */
async function withAbortedMutation<T>(run: () => Promise<T>): Promise<T> {
  const database = db();
  const original = database.runTransaction.bind(database);
  const aborted = Object.assign(new Error("10 ABORTED: Too much contention on these documents. Please try again."), { code: 10 });
  const spy = vi.spyOn(database, "runTransaction")
    .mockImplementationOnce(original as never)
    .mockImplementationOnce(async () => { throw aborted; });
  try {
    return await run();
  } finally {
    spy.mockRestore();
  }
}

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
});

beforeEach(async () => {
  for (const name of ["houseCoachShifts", "users", "auditLogs", "scheduleMutationLocks", "scheduleMutationRateLimits", "reportSources", "schedules"]) {
    await db().recursiveDelete(db().collection(name));
  }
  await db().collection("users").doc("coach-1").set({
    name: "김코치", role: "coach", roles: ["coach"], isActive: true, createdAt: NOW,
  });
});

describe("주거코치 근무 — 락 경합(SDK 재시도를 넘긴 ABORTED)은 409 schedule-busy", () => {
  it("저장 — 아무것도 쓰지 않고 다시 시도하라는 코드를 준다. 다시 보내면 저장된다", async () => {
    const busy = await withAbortedMutation(() => call(POST, { items: [workItem] }));

    expect(busy).toEqual({ status: 409, body: { error: "schedule-busy" } });
    expect(await shiftIds()).toEqual([]);
    expect(await auditCount()).toBe(0);

    // 사용자가 다시 누르면(같은 요청) 정상 저장 — 락 문서는 남지 않는다.
    expect(await call(POST, { items: [workItem] })).toEqual({ status: 200, body: { success: true } });
    expect(await shiftIds()).toHaveLength(1);
    expect((await db().collection("scheduleMutationLocks").get()).size).toBe(0);
  });

  it("삭제 — 근무가 그대로 남고 다시 시도하라는 코드를 준다", async () => {
    await db().collection("houseCoachShifts").doc("shift-1").set({
      ...workItem, coachName: "김코치", createdBy: "admin-1", updatedBy: "admin-1", createdAt: NOW, updatedAt: NOW,
    });

    const busy = await withAbortedMutation(() => call(DELETE, { ids: ["shift-1"] }));

    expect(busy).toEqual({ status: 409, body: { error: "schedule-busy" } });
    expect(await shiftIds()).toEqual(["shift-1"]);
    expect(await call(DELETE, { ids: ["shift-1"] })).toEqual({ status: 200, body: { success: true } });
    expect(await shiftIds()).toEqual([]);
  });
});
