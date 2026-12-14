// src/services/account-followups.service.test.ts
// 계정 확인 창의 건수와 남은 키(설계 D4-02) — 고른 것만 count()로 세고(색인이 있는 모양 그대로), 남은 키는 끄기 전에 읽고,
// 비우기는 키 삭제 경로(상시 미설정·연차 `days: null`)를 부른다.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Ref = { name: string; filters: string[] };

const state = vi.hoisted(() => ({
  counts: {} as Record<string, number>,
  calls: [] as string[],
  weekly: {} as Record<string, unknown>,
  entitlements: {} as Record<string, number>,
}));

vi.mock("@/lib/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name, filters: [] })),
  where: vi.fn((field: string, op: string, value: unknown) => `${field} ${op} ${String(value)}`),
  query: vi.fn((ref: Ref, ...filters: string[]) => ({ name: ref.name, filters })),
  getCountFromServer: vi.fn(async (ref: Ref) => {
    state.calls.push(`count ${ref.name} ${ref.filters.join(" & ")}`);
    return { data: () => ({ count: state.counts[ref.name] ?? 0 }) };
  }),
}));
vi.mock("./worker-availability.service", () => ({
  fetchWorkerAvailability: vi.fn(async () => { state.calls.push("get availability"); return { weeklyByWorker: state.weekly }; }),
  unsetWeeklyAvailability: vi.fn(async (uid: string) => { state.calls.push(`unset weekly ${uid}`); }),
}));
vi.mock("./staff-attendance.service", () => ({
  fetchStaffLeaveEntitlements: vi.fn(async () => { state.calls.push("get entitlements"); return state.entitlements; }),
  clearStaffLeaveEntitlement: vi.fn(async (uid: string) => { state.calls.push(`clear entitlement ${uid}`); }),
}));

import { clearAccountLeftovers, countAccountFollowUps, loadAccountLeftovers } from "./account-followups.service";

beforeEach(() => {
  state.counts = {};
  state.calls = [];
  state.weekly = {};
  state.entitlements = {};
});

describe("countAccountFollowUps", () => {
  it("고른 것만 count()로 센다 — 근무·주거코치 근무는 내일부터, 담당 대상자는 활성만", async () => {
    state.counts = { schedules: 4, houseCoachShifts: 2, clients: 3 };
    expect(await countAccountFollowUps("u1", "2026-12-10", { schedules: true, coachShifts: true, assignedClients: true }))
      .toEqual({ schedules: 4, coachShifts: 2, assignedClients: 3 });
    expect(state.calls).toEqual([
      "count schedules workerId == u1 & date >= 2026-12-10",
      "count houseCoachShifts coachId == u1 & date >= 2026-12-10",
      "count clients assignedStaffIds array-contains u1 & isActive == true",
    ]);
  });

  it("고르지 않은 것은 읽지도 싣지도 않는다", async () => {
    expect(await countAccountFollowUps("u1", "2026-12-10", { schedules: false, coachShifts: false, assignedClients: true }))
      .toEqual({ assignedClients: 0 });
    expect(state.calls).toEqual(["count clients assignedStaffIds array-contains u1 & isActive == true"]);
  });
});

describe("남은 키", () => {
  it("상시 근무 불가가 있는지와 연차 부여일수를 읽는다 — 고른 것만", async () => {
    state.weekly = { u1: { 1: [] } };
    state.entitlements = { u1: 15, u2: 3 };
    expect(await loadAccountLeftovers("u1", { availability: true, entitlement: true }))
      .toEqual({ weeklyAvailability: true, leaveEntitlementDays: 15 });
    state.calls = [];
    expect(await loadAccountLeftovers("u3", { availability: false, entitlement: true }))
      .toEqual({ weeklyAvailability: false, leaveEntitlementDays: null });
    expect(state.calls).toEqual(["get entitlements"]);
  });

  it("비우기는 고른 키만 지운다", async () => {
    await clearAccountLeftovers("u1", { availability: true, entitlement: false });
    await clearAccountLeftovers("u2", { availability: true, entitlement: true });
    expect(state.calls).toEqual(["unset weekly u1", "unset weekly u2", "clear entitlement u2"]);
  });
});
