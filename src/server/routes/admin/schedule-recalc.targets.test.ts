// src/server/routes/admin/schedule-recalc.targets.test.ts
// '근무 다시 계산'을 공휴일·자정 분할을 바꾼 화면에서 부를 때(설계 E32 — D6-03): 날짜 목록(가까운 날짜끼리 묶어 범위마다 읽는다)과
// 대상자 한 명(그 인력들의 다른 대상자 활동지원·자부담 근무도 읽어 일 4h 캡을 함께 맞춘다). 범위 하나로 부르는 경로는
// `schedule-recalc.test.ts`. 인증 경계·레이트리밋은 진짜이고 Admin SDK만 메모리 대역이다.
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
import { MAX_RECALC_DATES } from "@/domain/schedule/scheduleRecalcTargets";
import { POST } from "./schedule-recalc";

const COACH = ["돌봄코치", "일용근로"];
const TYPE_A = ["활동지원", "자부담"];

function post(body: Record<string, unknown>): Promise<Response> {
  return POST(new NextRequest("https://example.test/api/admin/schedule-recalc", {
    method: "POST",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

/** 정확히 4시간인 돌봄코치 근무에 옛 식(휴게 30분)으로 3.5h가 저장돼 있다 — 다시 계산하면 4h. */
function seedShift(id: string, over: Record<string, unknown> = {}): void {
  fakeFirebase.docs.set(`schedules/${id}`, {
    clientId: "c1", clientName: "김민수", workerId: "w1", workerName: "이영희", service: "돌봄코치",
    date: "2026-12-02", startTime: "09:00", endTime: "13:00", isOvernightEnd: false, hours: 3.5, ...over,
  });
}

const auditLogs = () => fakeWritesTo("auditLogs/").map((write) => write.data);
const scheduleQueries = () => fakeFirebase.log.filter((entry) => entry.startsWith("query schedules"));

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  vi.spyOn(console, "error").mockImplementation(() => {});
  seedFakeUser("admin", ["admin"]);
  fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true });
  fakeFirebase.docs.set("clients/c2", { name: "박서연", isActive: true });
  fakeFirebase.docs.set("holidayIndex/2026", { complete: true, dates: { "2026-12-25": "성탄절" } });
  fakeFirebase.docs.set("holidayIndex/2027", { complete: true, dates: {} });
});

describe("날짜 목록(공휴일 변경)", () => {
  beforeEach(() => {
    seedShift("early", { date: "2026-12-02" });
    seedShift("xmas", { date: "2026-12-25" });
    seedShift("eve", { date: "2026-12-24" });
    seedShift("mid", { date: "2026-12-14" });
  });

  it("바뀐 날짜에 걸친 근무만 고친다 — 떨어진 날짜는 따로 읽고 사이의 날짜는 읽지 않는다", async () => {
    const body = await (await post({ dates: ["2026-12-25", "2026-12-02"], services: COACH })).json();
    expect(body).toMatchObject({ applied: false, changeCount: 2, months: ["2026-12"] });
    expect(body.items.map((item: { id: string }) => item.id)).toEqual(["early", "xmas"]);
    // 돌봄코치 연간 한도 알림의 조회(그 해 전부)는 빼고 본다.
    expect(scheduleQueries().filter((entry) => entry.includes("service in"))).toEqual([
      `query schedules service in ${JSON.stringify(COACH)} date >= "2026-11-29" date <= "2026-12-04"`,
      `query schedules service in ${JSON.stringify(COACH)} date >= "2026-12-22" date <= "2026-12-27"`,
    ]);
  });

  it("실행하면 고친 날짜를 변경 이력에 남긴다", async () => {
    const response = await post({ dates: ["2026-12-25"], services: COACH, apply: true });
    expect(await response.json()).toEqual({ applied: true, changeCount: 1, updatedCount: 1, skippedCount: 0, months: ["2026-12"] });
    expect(fakeFirebase.docs.get("schedules/xmas")).toMatchObject({ hours: 4 });
    expect(fakeFirebase.docs.get("schedules/eve")).toMatchObject({ hours: 3.5 });
    expect(auditLogs()).toEqual([expect.objectContaining({
      action: "admin.schedule.recalc",
      summary: { from: "2026-12-25", to: "2026-12-25", dates: ["2026-12-25"], services: COACH, changedCount: 1, skippedCount: 0 },
    })]);
  });

  it("날짜 목록이 잘못되면 400 — 근무를 읽지 않는다", async () => {
    const many = Array.from({ length: MAX_RECALC_DATES + 1 }, (_, index) => `2026-${String(1 + Math.floor(index / 28)).padStart(2, "0")}-${String(1 + (index % 28)).padStart(2, "0")}`);
    const cases: Array<Record<string, unknown>> = [
      { dates: [], services: COACH },
      { dates: ["2026-02-30"], services: COACH },
      { dates: "2026-12-25", services: COACH },
      { dates: ["2026-12-25"], from: "2026-12-01", to: "2026-12-31", services: COACH },
      { dates: many, services: COACH },
    ];
    for (const body of cases) {
      const response = await post(body);
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-recalc-range" } });
    }
    expect(fakeFirebase.log.filter((entry) => entry.includes("schedules"))).toEqual([]);
  });
});

describe("대상자 한 명(자정 분할 변경)", () => {
  it("그 대상자의 근무만 고친다 — 다른 대상자의 낡은 근무는 그대로", async () => {
    seedShift("mine");
    seedShift("other", { clientId: "c2", clientName: "박서연" });
    const range = { from: "2026-12-01", to: "2026-12-31" };
    const body = await (await post({ ...range, services: COACH, clientId: "c1" })).json();
    expect(body.items.map((item: { id: string }) => item.id)).toEqual(["mine"]);
    await post({ ...range, services: COACH, clientId: "c1", apply: true });
    expect(fakeFirebase.docs.get("schedules/mine")).toMatchObject({ hours: 4 });
    expect(fakeFirebase.docs.get("schedules/other")).toMatchObject({ hours: 3.5 });
    expect(auditLogs()).toEqual([expect.objectContaining({
      summary: expect.objectContaining({ clientId: "c1", clientName: "김민수", changedCount: 1 }),
    })]);
  });

  it("활동지원·자부담은 그 인력의 다른 대상자 근무도 읽어, 캡을 함께 쓰는 근무까지 고친다", async () => {
    // c1이 자정 분할을 켰다 — 토요일 밤 근무(일요일로 넘어감)가 일요일 캡을 쓰므로, 같은 인력이 일요일 낮에 c2를 지원한 근무의 가산이 줄어든다.
    fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true, splitBonusAtMidnight: true });
    const typeA = { service: "활동지원", workerId: "w1", hours: 0, bonusHours: 0 };
    seedShift("night", { ...typeA, date: "2026-12-05", startTime: "20:00", endTime: "08:00", isOvernightEnd: true });
    seedShift("sunday", { ...typeA, clientId: "c2", date: "2026-12-06" });
    const range = { from: "2026-12-01", to: "2026-12-31" };
    // 분할 전(다른 대상자 기준)으로 맞게 저장된 상태를 만든다 — c1을 잠시 끄고 전체를 고친다.
    fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true });
    await post({ ...range, services: TYPE_A, apply: true });
    const sundayBefore = Number(fakeFirebase.docs.get("schedules/sunday")?.bonusHours ?? 0);
    fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true, splitBonusAtMidnight: true });
    fakeFirebase.log.length = 0;

    const body = await (await post({ ...range, services: TYPE_A, clientId: "c1" })).json();
    expect(body.items.map((item: { id: string }) => item.id).sort()).toEqual(["night", "sunday"]);
    expect(scheduleQueries()).toEqual(expect.arrayContaining([
      `query schedules clientId == "c1" service in ${JSON.stringify(TYPE_A)} date >= "2026-11-28" date <= "2027-01-02"`,
      'query schedules workerId == "w1" date >= "2026-11-28" date <= "2027-01-02"',
    ]));
    const sunday = body.items.find((item: { id: string }) => item.id === "sunday");
    expect(sunday.bonusBefore).toBe(sundayBefore);
    expect(sunday.bonusAfter).toBeLessThan(sundayBefore);
  });

  it("대상자 id가 잘못되거나 없는 대상자면 400", async () => {
    const range = { from: "2026-12-01", to: "2026-12-31", services: COACH };
    for (const clientId of ["a/b", 7, ""]) {
      const response = await post({ ...range, clientId });
      expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-recalc-client" } });
    }
    const missing = await post({ ...range, clientId: "nobody" });
    expect({ status: missing.status, body: await missing.json() }).toEqual({ status: 400, body: { error: "invalid-recalc-client" } });
  });
});
