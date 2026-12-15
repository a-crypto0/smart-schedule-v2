// src/server/routes/admin/schedule-recalc.test.ts
// 관리 › 데이터의 '근무 다시 계산'(설계 E32 서버 몫 — D10-07). 미리 보기는 읽기만, 실행은 근무 갱신과 캐시 게이트·신호를 같은 배치로 쓰고
// 변경 이력 1건을 남긴다. 그 사이 바뀐 근무가 든 배치는 쓰지 않고 건너뛴 건수로 알리며, 다시 실행하면 바뀐 것이 없다(멱등).
// 역할·점검 중·토큰 폐기 확인은 `accountRoutes.access.test.ts`. 계획 자체(캡 그룹·범위)는 `src/domain/schedule/scheduleRecalcPlan.test.ts`.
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
import { MAX_RECALC_SCHEDULE_READS } from "@/domain/schedule/scheduleRecalcPlan";
import { POST } from "./schedule-recalc";

const DECEMBER = { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치", "일용근로"] };

function post(body: Record<string, unknown>): Promise<Response> {
  return POST(new NextRequest("https://example.test/api/admin/schedule-recalc", {
    method: "POST",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

/** 규칙 배포 전에 저장한 정확히 4시간 근무 — 옛 식으로 휴게 30분을 빼 3.5h가 저장돼 있다. */
function seedShift(id: string, over: Record<string, unknown> = {}): void {
  fakeFirebase.docs.set(`schedules/${id}`, {
    clientId: "c1", clientName: "김민수", workerId: "w1", workerName: "이영희", service: "돌봄코치",
    date: "2026-12-02", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, hours: 3.5, ...over,
  });
}

const scheduleWrites = () => fakeWritesTo("schedules/");
const auditLogs = () => fakeWritesTo("auditLogs/").map((write) => write.data);

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.spyOn(console, "error").mockImplementation(() => {});
  seedFakeUser("admin", ["admin"]);
  fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true });
  fakeFirebase.docs.set("holidayIndex/2026", { complete: true, dates: { "2026-12-25": "성탄절" } });
  fakeFirebase.docs.set("holidayIndex/2027", { complete: true, dates: {} });
  seedShift("s1");
  seedShift("s2", { service: "일용근로", date: "2026-12-03" });
  // 시행일(2026-12-01) 전 근무 — 읽는 범위(앞 3일)에 들지만 옛 식이 맞아 그대로다.
  seedShift("s0", { date: "2026-11-30" });
});

describe("POST /api/admin/schedule-recalc — 미리 보기", () => {
  it("바뀔 근무와 건수만 돌려주고 근무는 쓰지 않는다", async () => {
    const response = await post(DECEMBER);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      applied: false,
      readCount: 3,
      changeCount: 2,
      byService: { 돌봄코치: 1, 일용근로: 1 },
      months: ["2026-12"],
      warnings: { workerMonthly: [], clientAnnual: [], failed: false, workerMonthlyLimitHours: 60 },
    });
    expect(body.items).toEqual([
      expect.objectContaining({ id: "s1", date: "2026-12-02", clientName: "김민수", workerName: "이영희", hoursBefore: 3.5, hoursAfter: 4, splitOnly: false }),
      expect.objectContaining({ id: "s2", service: "일용근로", hoursBefore: 3.5, hoursAfter: 4 }),
    ]);
    expect(scheduleWrites()).toEqual([]);
    expect(auditLogs()).toEqual([]);
  });

  it("돌봄코치 실근무가 늘어 인력의 그 달 60시간·대상자 연간 한도를 넘으면 알린다(고치지 않는다)", async () => {
    fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true, careCoachAnnualLimit: 58 });
    for (let day = 4; day <= 18; day += 1) seedShift(`d${day}`, { date: `2026-12-${String(day).padStart(2, "0")}` });
    const body = await (await post(DECEMBER)).json();
    expect(body.warnings.workerMonthly).toEqual([{ workerId: "w1", workerName: "이영희", month: "2026-12", hours: 64, partial: false }]);
    // 연간은 그 해 전부 — 12월 16건(새 값 4h) + 시행일 전 11-30의 3.5h.
    expect(body.warnings.clientAnnual).toEqual([{ clientId: "c1", clientName: "김민수", year: "2026", usedHours: 67.5, limitHours: 58 }]);
    expect(scheduleWrites()).toEqual([]);
  });

  it("범위·서비스가 잘못되면 400 — 근무를 읽지 않는다", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...DECEMBER, from: "2026-12-31", to: "2026-12-01" }, "invalid-recalc-range"],
      [{ ...DECEMBER, from: "2026-02-30" }, "invalid-recalc-range"],
      [{ ...DECEMBER, to: undefined }, "invalid-recalc-range"],
      [{ ...DECEMBER, from: "2026-09-01" }, "invalid-recalc-range"],
      [{ ...DECEMBER, services: ["시니어"] }, "invalid-recalc-services"],
      [{ ...DECEMBER, services: ["활동지원", "돌봄코치"] }, "invalid-recalc-services"],
      [{ ...DECEMBER, services: "돌봄코치" }, "invalid-recalc-services"],
      [{ ...DECEMBER, services: [] }, "invalid-recalc-services"],
      [{ ...DECEMBER, apply: "yes" }, "invalid-recalc-apply"],
    ];
    for (const [body, code] of cases) {
      const response = await post(body);
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: code } });
    }
    expect(fakeFirebase.log.filter((entry) => entry.includes("schedules"))).toEqual([]);
  });

  it(`읽는 범위의 근무가 ${MAX_RECALC_SCHEDULE_READS}건을 넘으면 세기만 하고 400 — 날짜를 나눠 실행한다`, async () => {
    for (let index = 0; index < MAX_RECALC_SCHEDULE_READS; index += 1) seedShift(`many${index}`, { date: "2026-12-10" });
    const response = await post(DECEMBER);
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-recalc-too-many" } });
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("query schedules"))).toEqual([]);
  });
});

describe("POST /api/admin/schedule-recalc — 실행", () => {
  it("근무 갱신과 그 근무의 조직·대상자·근무자 월 게이트와 달력 신호를 같은 배치로 쓰고 변경 이력 1건을 남긴다", async () => {
    const response = await post({ ...DECEMBER, apply: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ applied: true, changeCount: 2, updatedCount: 2, skippedCount: 0, months: ["2026-12"] });
    expect(fakeFirebase.docs.get("schedules/s1")).toMatchObject({ hours: 4, updatedBy: "admin" });
    expect(fakeFirebase.docs.get("schedules/s2")).toMatchObject({ hours: 4 });
    expect(fakeFirebase.docs.get("schedules/s0")).toMatchObject({ hours: 3.5 });
    const commit = fakeFirebase.log.find((entry) => entry.startsWith("commit update:schedules/"));
    expect(commit?.split(",").sort()).toEqual([
      "commit update:schedules/s1",
      "set:reportSources/schedules-2026-12",
      "set:reportSources/schedulesClient-c1-2026-12",
      "set:reportSources/schedulesWorker-w1-2026-12",
      "set:scheduleVersions/c1",
      "update:schedules/s2",
    ].sort());
    expect(auditLogs()).toEqual([expect.objectContaining({
      action: "admin.schedule.recalc",
      actorUid: "admin",
      resource: "system",
      resourceId: "schedule-recalc",
      summary: { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치", "일용근로"], changedCount: 2, skippedCount: 0 },
    })]);
  });

  it("다시 실행하면 바뀐 근무가 없어 아무것도 쓰지 않는다(멱등)", async () => {
    await post({ ...DECEMBER, apply: true });
    const writesBefore = fakeFirebase.writes.length;
    expect(await (await post({ ...DECEMBER, apply: true })).json()).toEqual({
      applied: true, changeCount: 0, updatedCount: 0, skippedCount: 0, months: [],
    });
    expect(fakeFirebase.writes.slice(writesBefore).map((write) => write.path)).toEqual(["scheduleMutationRateLimits/schedule-recalc-admin"]);
  });

  it("읽은 뒤 누가 근무를 고쳤으면 그 배치는 쓰지 않고 건너뛴 건수로 알린다 — 그 근무의 새 값을 덮어쓰지 않는다", async () => {
    fakeFirebase.commitFailures.push({
      match: (writes) => {
        if (!writes.some((write) => write.path === "schedules/s1")) return false;
        // 커밋 직전에 다른 사람이 s1의 시각을 고쳤다.
        fakeFirebase.docs.set("schedules/s1", { ...fakeFirebase.docs.get("schedules/s1"), endTime: "15:00", hours: 5.5 });
        fakeFirebase.versions.set("schedules/s1", 7);
        return false;
      },
      error: new Error("never"),
    });
    const response = await post({ ...DECEMBER, apply: true });
    expect(await response.json()).toEqual({ applied: true, changeCount: 2, updatedCount: 0, skippedCount: 2, months: ["2026-12"] });
    expect(fakeFirebase.docs.get("schedules/s1")).toMatchObject({ endTime: "15:00", hours: 5.5 });
    expect(fakeFirebase.docs.get("schedules/s2")).toMatchObject({ hours: 3.5 });
    expect(fakeWritesTo("reportSources/")).toEqual([]);
    expect(auditLogs()).toEqual([]);
  });

  it("도중에 실패하면 500이고, 그때까지 고친 건수를 '도중에 멈춤'으로 변경 이력에 남긴다", async () => {
    for (let index = 0; index < 100; index += 1) seedShift(`b${index}`, { clientId: `c${index}`, date: "2026-12-10" });
    let batches = 0;
    fakeFirebase.commitFailures.push({
      match: (writes) => writes.some((write) => write.kind === "update" && write.path.startsWith("schedules/")) && (batches += 1) === 2,
      error: new Error("deadline-exceeded"),
    });
    const response = await post({ ...DECEMBER, apply: true });
    expect(response.status).toBe(500);
    expect(scheduleWrites()).toHaveLength(90);
    expect(auditLogs()).toEqual([expect.objectContaining({
      action: "admin.schedule.recalc",
      summary: expect.objectContaining({ changedCount: 90, skippedCount: 0, incomplete: true }),
    })]);
  });
});
