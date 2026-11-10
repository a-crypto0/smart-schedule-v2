// @vitest-environment jsdom
// src/services/client-month-schedules.service.test.ts
// 달력 "고른 대상자 월 근무"는 **바뀐 것만** 받는다 — 신호의 월별 카운터와 브라우저 캐시로.
// 예전에는 신호 1건·창 포커스 1번에도 고른 대상자 전원을 다시 받아 읽기 한도를 넘겼다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }
type SignalDoc = { clientId: string; version?: number; trackedVersion?: number; months?: Record<string, number> };

const state = vi.hoisted(() => ({
  listeners: [] as Array<{ name: string; constraints: Constraint[]; next: (snap: unknown) => void; error: (e: unknown) => void }>,
  requests: [] as string[][],
  fetchOk: true,
  denied: new Set<string>(),
}));

vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  query: vi.fn((ref: { name: string }, ...constraints: Constraint[]) => ({ name: ref.name, constraints })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ kind: "where", field, op, value })),
  orderBy: vi.fn((field: string) => ({ kind: "orderBy", field })),
  onSnapshot: vi.fn((q: { name: string; constraints: Constraint[] }, next: (snap: unknown) => void, error: (e: unknown) => void) => {
    state.listeners.push({ name: q.name, constraints: q.constraints ?? [], next, error });
    return () => {};
  }),
}));
vi.mock("./api-client", () => ({ getRequiredIdToken: async () => "token" }));
vi.mock("@/utils/subscriptionError", () => ({ notifySubscriptionError: () => {} }));

import { NO_SIGNAL_REFRESH_MS, subscribeClientMonthSchedules, subscribeClientRangeSchedules } from "./client-month-schedules.service";
import { clearClientMonthCache } from "./client-month-cache";

const ADMIN = { uid: "a1", role: "admin", roles: ["admin"] } as AppUser;
const COACH = { uid: "h1", role: "coach", roles: ["coach"] } as AppUser;

const signalListeners = () => state.listeners.filter((l) => l.name === "scheduleVersions");
const rawScheduleListeners = () => state.listeners.filter((l) => l.name === "schedules");
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const requestedIds = () => state.requests.flat();

/** 신호 청크 전부에 스냅샷을 보낸다(문서가 없는 대상자는 빠진다). */
function sendSignals(docs: SignalDoc[]) {
  for (const listener of signalListeners()) {
    const ids = listener.constraints.find((c) => c.field === "clientId")?.value as string[];
    listener.next({ docs: docs.filter((d) => ids.includes(d.clientId)).map((d) => ({ id: d.clientId, data: () => d })) });
  }
}

const tracked = (clientId: string, months: Record<string, number>): SignalDoc => {
  const version = Object.values(months).reduce((a, b) => a + b, 0);
  return { clientId, version, trackedVersion: version, months };
};

beforeEach(async () => {
  state.listeners = [];
  state.requests = [];
  state.fetchOk = true;
  state.denied = new Set();
  await clearClientMonthCache({ persistent: true });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const ids = (new URL(String(input), "http://x").searchParams.get("clientIds") ?? "").split(",");
    state.requests.push(ids);
    if (!state.fetchOk) return { ok: false, status: 500, json: async () => ({}) };
    const allowed = ids.filter((id) => !state.denied.has(id));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        clientIds: allowed,
        schedules: allowed.map((id) => ({ id: `s-${id}-${state.requests.length}`, clientId: id, date: "2026-08-10", startTime: "09:00" })),
      }),
    };
  }));
});
/** 테스트마다 연 구독을 닫는다 — 남은 구독이 다음 테스트의 화면 복귀 이벤트에 반응하지 않게. */
const stops: Array<() => void> = [];
function subscribe(...args: Parameters<typeof subscribeClientMonthSchedules>) {
  const stop = subscribeClientMonthSchedules(...args);
  stops.push(stop);
  return stop;
}
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.restoreAllMocks();
});

describe("subscribeClientMonthSchedules — 바뀐 것만 받는다", () => {
  it("처음엔 전원을 받고, 신호에서 이 달이 바뀐 대상자만 다시 받는다", async () => {
    const seen: unknown[][] = [];
    subscribe(2026, 8, ["c1", "c2"], ADMIN, (rows) => seen.push(rows));
    sendSignals([tracked("c1", { "2026-08": 1 }), tracked("c2", { "2026-08": 1 })]);
    await flush();
    expect(state.requests).toEqual([["c1", "c2"]]);
    expect(seen.at(-1)).toHaveLength(2);

    sendSignals([tracked("c1", { "2026-08": 2 }), tracked("c2", { "2026-08": 1 })]);
    await flush();
    expect(state.requests.at(-1)).toEqual(["c1"]);
    // 다시 그릴 때도 받지 않은 대상자(c2)의 근무는 그대로 들고 있다.
    expect(seen.at(-1)).toHaveLength(2);
  });

  it("다른 달만 바뀌면(앞뒤 달 제외) 요청하지 않는다", async () => {
    subscribe(2026, 8, ["c1"], ADMIN, () => {});
    sendSignals([tracked("c1", { "2026-08": 1 })]);
    await flush();
    sendSignals([tracked("c1", { "2026-08": 1, "2026-11": 4 })]);
    await flush();
    expect(state.requests).toHaveLength(1);

    // 앞뒤 달은 월 경계 근무가 이 달 결과에 들어오므로 다시 받는다.
    sendSignals([tracked("c1", { "2026-08": 1, "2026-09": 1, "2026-11": 4 })]);
    await flush();
    expect(state.requests).toHaveLength(2);
  });

  it("월을 모르는 신호(배포 전환 중 옛 서버)가 오면 다시 받는다", async () => {
    subscribe(2026, 8, ["c1"], ADMIN, () => {});
    sendSignals([tracked("c1", { "2026-08": 1 })]);
    await flush();
    sendSignals([{ clientId: "c1", version: 2, trackedVersion: 1, months: { "2026-08": 1 } }]);
    await flush();
    expect(state.requests).toHaveLength(2);
  });

  it("창 포커스·탭 복귀로는 다시 받지 않는다", async () => {
    subscribe(2026, 8, ["c1"], ADMIN, () => {});
    sendSignals([]);
    await flush();
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(state.requests).toHaveLength(1);
  });

  it("같은 달을 다시 열면 신호가 같을 때 서버에 묻지 않고 브라우저 캐시로 그린다", async () => {
    const stop = subscribe(2026, 8, ["c1", "c2"], ADMIN, () => {});
    sendSignals([tracked("c1", { "2026-08": 3 })]);
    await flush();
    stop();
    state.listeners = [];

    const seen: unknown[][] = [];
    subscribe(2026, 8, ["c1", "c2"], ADMIN, (rows) => seen.push(rows));
    sendSignals([tracked("c1", { "2026-08": 3 })]);
    await flush();
    expect(state.requests).toHaveLength(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toHaveLength(2);

    // 대상자를 하나 더하면 그 대상자만 받는다.
    state.listeners = [];
    subscribe(2026, 8, ["c1", "c2", "c3"], ADMIN, () => {});
    sendSignals([tracked("c1", { "2026-08": 3 })]);
    await flush();
    expect(state.requests.at(-1)).toEqual(["c3"]);
  });

  it("모든 대상자가 모이기 전에는 그리지 않는다 — 일부만 보이면 근무가 없는 것처럼 보인다", async () => {
    const seen: unknown[][] = [];
    subscribe(2026, 8, Array.from({ length: 12 }, (_, i) => `c${i}`), ADMIN, (rows) => seen.push(rows));
    // 신호 청크가 둘인데 하나만 도착했다 — 아직 아무것도 받지도 그리지도 않는다.
    signalListeners()[0].next({ docs: [] });
    await flush();
    expect(state.requests).toHaveLength(0);
    expect(seen).toHaveLength(0);
    signalListeners()[1].next({ docs: [] });
    await flush();
    expect(state.requests).toHaveLength(1);
    expect(seen).toHaveLength(1);
  });

  it("30명이 넘으면 30명씩 나눠 받고, 실패해도 원본 구독으로 폴백하지 않는다", async () => {
    const clientIds = Array.from({ length: 65 }, (_, i) => `c${i}`);
    subscribe(2026, 8, clientIds, ADMIN, () => {});
    sendSignals([]);
    await flush();
    expect(state.requests.map((ids) => ids.length)).toEqual([30, 30, 5]);

    state.listeners = [];
    state.requests = [];
    state.fetchOk = false;
    await clearClientMonthCache({ persistent: true });
    subscribe(2026, 8, clientIds, ADMIN, () => {});
    sendSignals([]);
    await flush();
    expect(rawScheduleListeners()).toHaveLength(0);
  });

  it("30명 이하에서 실패하면 고른 대상자 범위 그대로 폴백하고, 화면 복귀 때 한 번 다시 시도한다", async () => {
    state.fetchOk = false;
    subscribe(2026, 8, ["c1", "c2"], ADMIN, () => {});
    sendSignals([]);
    await flush();
    expect(rawScheduleListeners()).toHaveLength(1);
    expect(rawScheduleListeners()[0].constraints.find((c) => c.field === "clientId")?.value).toEqual(["c1", "c2"]);

    state.fetchOk = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(state.requests).toHaveLength(2);
    expect(requestedIds()).toEqual(["c1", "c2", "c1", "c2"]);
  });

  it("권한 밖 대상자는 빈 결과로 두고 같은 도장에서는 다시 요청하지 않는다", async () => {
    state.denied.add("c2");
    const seen: Array<Array<{ clientId: string }>> = [];
    subscribe(2026, 8, ["c1", "c2"], ADMIN, (rows) => seen.push(rows as Array<{ clientId: string }>));
    sendSignals([]);
    await flush();
    expect(seen.at(-1)?.map((row) => row.clientId)).toEqual(["c1"]);
    sendSignals([]);
    await flush();
    expect(state.requests).toHaveLength(1);
  });

  it("주거코치는 신호 없이 받고, 화면에 돌아왔을 때 5분이 지났을 때만 다시 받는다", async () => {
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000_000);
    subscribe(2026, 8, ["c1"], COACH, () => {});
    await flush();
    expect(signalListeners()).toHaveLength(0);
    expect(state.requests).toHaveLength(1);

    now.mockReturnValue(1_000_000 + NO_SIGNAL_REFRESH_MS - 1);
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(state.requests).toHaveLength(1);

    now.mockReturnValue(1_000_000 + NO_SIGNAL_REFRESH_MS);
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(state.requests).toHaveLength(2);
  });

  it("주거코치 응답에 없는 메모·대상자 이름은 빈 문자열로 채운다 — 화면이 undefined를 그리지 않게(B5-004)", async () => {
    const seen: Array<Array<{ clientName?: unknown; note?: unknown }>> = [];
    subscribe(2026, 8, ["c1"], COACH, (rows) => seen.push(rows));
    await flush();
    expect(seen.at(-1)).toEqual([expect.objectContaining({ clientId: "c1", clientName: "", note: "" })]);
  });
});

describe("subscribeClientRangeSchedules — 사회복지사 홈(오늘~7일)", () => {
  it("월을 걸치면 두 달 캐시를 쓰고 범위로 잘라 id로 합친다", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const params = new URL(String(input), "http://x").searchParams;
      state.requests.push((params.get("clientIds") ?? "").split(","));
      const month = params.get("month");
      // 8월 결과에도 9/1(자정 넘김 문맥)이 들어 있다 — 9월 결과와 겹친다.
      const schedules = month === "8"
        ? [{ id: "a", clientId: "c1", date: "2026-08-25", startTime: "09:00" }, { id: "b", clientId: "c1", date: "2026-08-31", startTime: "09:00" }, { id: "c", clientId: "c1", date: "2026-09-01", startTime: "09:00" }]
        : [{ id: "c", clientId: "c1", date: "2026-09-01", startTime: "09:00" }, { id: "d", clientId: "c1", date: "2026-09-07", startTime: "09:00" }];
      return { ok: true, status: 200, json: async () => ({ clientIds: ["c1"], schedules }) };
    }));
    const seen: Array<Array<{ id: string }>> = [];
    const stop = subscribeClientRangeSchedules("2026-08-29", "2026-09-05", ["c1"], ADMIN, (rows) => seen.push(rows as Array<{ id: string }>));
    stops.push(stop);
    sendSignals([]);
    await flush();
    expect(state.requests).toHaveLength(2);
    expect(seen.at(-1)?.map((row) => row.id)).toEqual(["b", "c"]);
  });
});
