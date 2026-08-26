// @vitest-environment jsdom
// src/services/schedule.service.test.ts
// 고른 대상자의 월 근무를 **캐시 + 신호**로 받는 경로를 고정한다.
//
// 여기가 무너지면 두 방향으로 아프다.
//  ① 폴백이 센터 전체로 넓어지면 — 장애와 읽기 폭증이 동시에 온다(폴백은 고른 대상자 그대로여야 한다).
//  ② 신호를 못 읽는 역할이 신호를 구독하면 — rules가 쿼리 전체를 거부해 화면이 빈다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }

const state = vi.hoisted(() => ({
  /** onSnapshot이 걸린 쿼리들 — 컬렉션 이름과 제약을 함께 남긴다. */
  listeners: [] as Array<{ name: string; constraints: Constraint[]; next: (snap: unknown) => void }>,
  fetches: [] as string[],
  fetchOk: true,
}));

vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  query: vi.fn((ref: { name: string }, ...constraints: Constraint[]) => ({ name: ref.name, constraints })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ kind: "where", field, op, value })),
  orderBy: vi.fn((field: string) => ({ kind: "orderBy", field })),
  getDocs: vi.fn(async () => ({ docs: [] })),
  onSnapshot: vi.fn((q: { name: string; constraints: Constraint[] }, next: (snap: unknown) => void) => {
    state.listeners.push({ name: q.name, constraints: q.constraints ?? [], next });
    return () => {};
  }),
}));

vi.mock("./api-client", () => ({ getRequiredIdToken: async () => "token" }));
vi.mock("@/utils/subscriptionError", () => ({ notifySubscriptionError: () => {} }));
vi.mock("@/utils/scheduleHistoryCache", () => ({ invalidateHistoricalScheduleCache: () => {} }));

import { subscribeClientMonthSchedules } from "./schedule.service";

const ADMIN = { uid: "a1", role: "admin", roles: ["admin"] } as AppUser;
const STAFF = { uid: "s1", role: "staff", roles: ["staff"] } as AppUser;
const COACH = { uid: "c1", role: "coach", roles: ["coach"] } as AppUser;

const versionListeners = () => state.listeners.filter((l) => l.name === "scheduleVersions");
const scheduleListeners = () => state.listeners.filter((l) => l.name === "schedules");

/** 대기 중인 마이크로태스크(fetch 체인)를 흘려보낸다. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("subscribeClientMonthSchedules", () => {
  beforeEach(() => {
    state.listeners = [];
    state.fetches = [];
    state.fetchOk = true;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      state.fetches.push(String(input));
      if (!state.fetchOk) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ schedules: [] }) };
    }));
  });

  it("대상자가 없으면 아무것도 구독하지 않는다", () => {
    const rows: unknown[] = [];
    subscribeClientMonthSchedules(2026, 8, [], ADMIN, (s) => rows.push(...s));
    expect(state.listeners).toHaveLength(0);
    expect(state.fetches).toHaveLength(0);
  });

  it("신호는 대상자 10명씩 나눠 구독한다 (rules의 get() 예산)", () => {
    const clientIds = Array.from({ length: 15 }, (_, i) => `c${i}`);
    subscribeClientMonthSchedules(2026, 8, clientIds, STAFF, () => {});
    const chunks = versionListeners().map((l) =>
      (l.constraints.find((c) => c.field === "clientId")?.value as string[]).length);
    expect(chunks).toEqual([10, 5]);
    // 신호만 구독하고 근무 원본은 건드리지 않는다.
    expect(scheduleListeners()).toHaveLength(0);
  });

  it("신호가 오면 캐시 API를 다시 부른다", async () => {
    subscribeClientMonthSchedules(2026, 8, ["c1"], ADMIN, () => {});
    versionListeners()[0].next({ docs: [] });
    await flush();
    expect(state.fetches.some((url) => url.includes("/api/schedules/by-clients"))).toBe(true);
    expect(state.fetches.some((url) => url.includes("clientIds=c1"))).toBe(true);
  });

  it("주거코치는 신호를 구독하지 않고 API만 쓴다 (rules가 신호를 막는다)", async () => {
    subscribeClientMonthSchedules(2026, 8, ["c1"], COACH, () => {});
    await flush();
    expect(versionListeners()).toHaveLength(0);
    expect(state.fetches.some((url) => url.includes("/api/schedules/by-clients"))).toBe(true);
  });

  it("API가 실패하면 **고른 대상자 범위 그대로** 폴백한다 (센터 전체 금지)", async () => {
    state.fetchOk = false;
    subscribeClientMonthSchedules(2026, 8, ["c1", "c2"], COACH, () => {});
    await flush();
    const fallback = scheduleListeners();
    expect(fallback).toHaveLength(1);
    const clientFilter = fallback[0].constraints.find((c) => c.field === "clientId");
    expect(clientFilter?.value).toEqual(["c1", "c2"]);
    // 대상자 축이 빠진 쿼리(=센터 전체)는 하나도 없어야 한다.
    expect(fallback.every((l) => l.constraints.some((c) => c.field === "clientId"))).toBe(true);
  });
});
