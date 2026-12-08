// tests/integration/scheduleCheck.route.test.ts
// 근무 저장 사전 판정(POST /api/schedules/check — 3-4 3-b · 계획 5.3) 통합 테스트.
// Firestore 에뮬레이터 + firebase-admin으로 실제 **읽기 전용 트랜잭션**을 돌린다. 인증(requireScheduleEditor)만 스텁하고, 레이트리밋은 실제다.
//  - 쓰지 않는다: 근무·감사 로그·락·캐시 게이트·달력 신호·캐시가 그대로이고, 레이트리밋은 사전 판정 버킷(`schedule-check-{uid}`)만 —
//    저장 버킷(`{uid}`)은 생기지 않는다.
//  - 사회복지사가 볼 수 없는 대상자의 근무와 겹치면 코드와 시각만 — 이어서 저장하면 같은 코드로 막힌다(최종 판정은 저장 트랜잭션).
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const shared = vi.hoisted(() => ({
  editor: { uid: "staff-1", name: "사회복지사", role: "staff" as "admin" | "staff" },
  db: undefined as unknown,
}));

vi.mock("@/server/firebase/admin", async () => {
  const { getApps, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  // 근무 라우트 통합 테스트와 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다.
  const app = getApps().find((candidate) => candidate.name === "schedule-check")
    ?? initializeApp({ projectId: "schedule-check-integration" }, "schedule-check");
  shared.db = getFirestore(app);
  return {
    getAdminDb: () => shared.db,
    requireScheduleEditor: async () => shared.editor,
  };
});

import { POST as CHECK } from "@/app/api/schedules/check/route";
import { POST as SAVE } from "@/app/api/schedules/route";
import type { Firestore } from "@/server/firebase/firestore";

function db(): Firestore {
  return shared.db as Firestore;
}

const NOW = "2026-06-01T00:00:00.000Z";

function req(body: unknown): NextRequest {
  return { headers: { get: () => "Bearer test" }, json: async () => body } as unknown as NextRequest;
}

async function call(handler: (request: NextRequest) => Promise<Response>, items: unknown[]) {
  const res = await handler(req({ items }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const COLLECTIONS = [
  "schedules", "clients", "users", "holidayIndex", "auditLogs", "scheduleMutationLocks", "scheduleMutationRateLimits",
  "reportSources", "houseCoachShifts", "scheduleVersions", "reportCaches",
];

async function ids(name: string): Promise<string[]> {
  return (await db().collection(name).get()).docs.map((doc) => doc.id).sort();
}

async function seed() {
  for (const name of COLLECTIONS) await db().recursiveDelete(db().collection(name));
  const client = (id: string, staff: string[]) => db().collection("clients").doc(id).set({
    name: `대상자-${id}`, assignedStaffIds: ["w1", ...staff], isActive: true, createdAt: NOW,
  });
  await client("c1", ["staff-1"]);
  // c-hidden: 사회복지사 담당이 아니다(팀도 없다) — 같은 인력 w1의 근무가 있다.
  await client("c-hidden", []);
  await db().collection("users").doc("w1").set({
    name: "인력-w1", loginId: "w1", email: "w1@center.local", role: "worker", roles: ["worker"], isActive: true, createdAt: NOW,
  });
  await db().collection("holidayIndex").doc("2026").set({ year: "2026", dates: {}, complete: true });
  await db().collection("schedules").doc("hidden-shift").set({
    date: "2026-06-03", clientId: "c-hidden", clientName: "대상자-c-hidden", service: "활동지원", workerId: "w1", workerName: "인력-w1",
    startTime: "10:00", endTime: "12:00", hours: 2, note: "비밀 메모",
    createdBy: "admin-1", updatedBy: "admin-1", createdAt: NOW, updatedAt: NOW,
  });
}

const shift = (startTime: string, endTime: string) => ({
  date: "2026-06-03", clientId: "c1", service: "활동지원", workerId: "w1", startTime, endTime, note: "",
});

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
});

beforeEach(async () => {
  shared.editor = { uid: "staff-1", name: "사회복지사", role: "staff" };
  await seed();
});

describe("POST /api/schedules/check — 읽기 전용 트랜잭션", () => {
  it("통과하면 판정만 돌려주고 아무것도 쓰지 않는다 — 레이트리밋은 사전 판정 버킷 하나", async () => {
    const result = await call(CHECK, [shift("13:00", "15:00")]);

    expect(result).toEqual({ status: 200, body: { ok: true, items: [{ hasWarning: false, dailyLimitExcess: null }] } });
    expect(await ids("schedules")).toEqual(["hidden-shift"]);
    for (const name of ["auditLogs", "scheduleMutationLocks", "reportSources", "scheduleVersions", "reportCaches"]) {
      expect(await ids(name), name).toEqual([]);
    }
    expect(await ids("scheduleMutationRateLimits")).toEqual(["schedule-check-staff-1"]);
    const bucket = (await db().collection("scheduleMutationRateLimits").doc("schedule-check-staff-1").get()).data();
    expect(bucket).toMatchObject({ attempts: 1, updatedBy: "staff-1" });
  });

  it("담당 밖 대상자의 근무와 겹치면 코드와 시각만 — 저장하면 같은 코드로 막힌다", async () => {
    const result = await call(CHECK, [shift("09:00", "11:00")]);

    expect(result).toEqual({
      status: 200,
      body: { ok: false, index: 0, failure: { code: "schedule-overlap", axis: "worker", message: "지원인력이 10:00~12:00에 이미 배정되어 있습니다." } },
    });
    expect(JSON.stringify(result.body)).not.toMatch(/c-hidden|비밀|hidden-shift/);

    const saved = await call(SAVE, [shift("09:00", "11:00")]);
    expect(saved).toEqual({ status: 409, body: { error: "schedule-overlap" } });
    expect(await ids("schedules")).toEqual(["hidden-shift"]);
  });

  it("판정을 통과한 근무를 저장하면 그대로 저장된다 — 사전 판정이 남긴 것이 저장을 막지 않는다", async () => {
    expect((await call(CHECK, [shift("13:00", "15:00")])).body).toMatchObject({ ok: true });
    expect(await call(SAVE, [shift("13:00", "15:00")])).toMatchObject({ status: 200, body: { success: true } });
    expect((await ids("schedules")).length).toBe(2);
    expect(await ids("scheduleMutationRateLimits")).toEqual(["schedule-check-staff-1", "staff-1"]);
  });

  it("사전 판정 버킷이 차면 429 — 저장 버킷과 따로 센다", async () => {
    await db().collection("scheduleMutationRateLimits").doc("schedule-check-staff-1").set({
      windowStartAt: new Date().toISOString(), attempts: 30,
    });

    expect(await call(CHECK, [shift("13:00", "15:00")])).toEqual({ status: 429, body: { error: "rate-limit-exceeded" } });
    expect(await call(SAVE, [shift("13:00", "15:00")])).toMatchObject({ status: 200 });
  });
});
