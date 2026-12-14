// src/services/schedule.service.test.ts
// @vitest-environment jsdom
// 고른 대상자의 월 근무를 **캐시 + 신호**로 받는 경로를 고정한다.
//
// 여기가 무너지면 두 방향으로 아프다.
//  ① 폴백이 센터 전체로 넓어지면 — 장애와 읽기 폭증이 동시에 온다(폴백은 고른 대상자 그대로여야 한다).
//  ② 신호를 못 읽는 역할이 신호를 구독하면 — rules가 쿼리 전체를 거부해 화면이 빈다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }

const state = vi.hoisted(() => ({
  /** onSnapshot이 걸린 쿼리들 — 컬렉션 이름과 제약을 함께 남긴다. */
  listeners: [] as Array<{
    name: string;
    constraints: Constraint[];
    next: (snap: unknown) => void;
    error?: (err: unknown) => void;
  }>,
  fetches: [] as string[],
  fetchOk: true,
}));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: async () => "token" } } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  query: vi.fn((ref: { name: string }, ...constraints: Constraint[]) => ({ name: ref.name, constraints })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ kind: "where", field, op, value })),
  orderBy: vi.fn((field: string) => ({ kind: "orderBy", field })),
  getDocs: vi.fn(async () => ({ docs: [] })),
  onSnapshot: vi.fn((
    q: { name: string; constraints: Constraint[] },
    next: (snap: unknown) => void,
    error?: (err: unknown) => void,
  ) => {
    state.listeners.push({ name: q.name, constraints: q.constraints ?? [], next, error });
    return () => {};
  }),
}));

vi.mock("@/utils/subscriptionError", () => ({ notifySubscriptionError: () => {} }));
vi.mock("@/utils/scheduleHistoryCache", () => ({ invalidateHistoricalScheduleCache: () => {} }));

import {
  createLiveScheduleEditorApi,
  deleteSchedulesBatch,
  MY_MONTH_REFRESH_MS,
  resetMyMonthCacheForTest,
  saveSchedulesBatch,
  subscribeClientMonthSchedules,
  subscribeMyMonthSchedules,
  subscribeSchedulesByDateRangeForUser,
} from "./schedule.service";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import type { ScheduleWriteInput } from "@/types";

const ADMIN = { uid: "a1", role: "admin", roles: ["admin"] } as AppUser;
const STAFF = { uid: "s1", role: "staff", roles: ["staff"] } as AppUser;
const COACH = { uid: "c1", role: "coach", roles: ["coach"] } as AppUser;
const COACH_WORKER = { uid: "cw1", role: "coach", roles: ["coach", "worker"] } as AppUser;
const STAFF_WORKER = { uid: "sw1", role: "staff", roles: ["staff", "worker"] } as AppUser;
const WORKER = { uid: "w1", role: "worker", roles: ["worker"] } as AppUser;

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

  // 운영의 쿼리 접근 호출 상한은 10회다(사용자 1 + 대상자 9). 10명 청크는 11회라 에뮬레이터는 통과해도 운영에서 거부될 수 있다(B5-024).
  it("신호는 대상자 9명씩 나눠 구독한다 (rules의 get() 예산)", () => {
    const clientIds = Array.from({ length: 15 }, (_, i) => `c${i}`);
    subscribeClientMonthSchedules(2026, 8, clientIds, STAFF, () => {});
    const chunks = versionListeners().map((l) =>
      (l.constraints.find((c) => c.field === "clientId")?.value as string[]).length);
    expect(chunks).toEqual([9, 6]);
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

describe("subscribeMyMonthSchedules — 지원인력 본인 달력", () => {
  const mineFetches = () => state.fetches.filter((url) => url.includes("/api/schedules/mine"));
  const stops: Array<() => void> = [];

  beforeEach(() => {
    state.fetches = [];
    resetMyMonthCacheForTest();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      state.fetches.push(String(input));
      return { ok: true, status: 200, json: async () => ({ schedules: [] }) };
    }));
  });
  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    vi.restoreAllMocks();
  });

  it("창 포커스로는 다시 받지 않고, 화면 복귀도 10분 안이면 받지 않는다", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    stops.push(subscribeMyMonthSchedules("w1", 2026, 8, () => {}));
    await flush();
    expect(mineFetches()).toHaveLength(1);

    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(mineFetches()).toHaveLength(1);

    now.mockReturnValue(1_000_000 + MY_MONTH_REFRESH_MS);
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(mineFetches()).toHaveLength(2);
  });

  it("같은 달을 곧바로 다시 구독해도(달력 진입 때 스코프 키 변경) 다시 받지 않는다", async () => {
    vi.spyOn(Date, "now").mockReturnValue(5_000_000);
    const rows: unknown[] = [];
    stops.push(subscribeMyMonthSchedules("w1", 2026, 8, () => {}));
    await flush();
    stops.push(subscribeMyMonthSchedules("w1", 2026, 8, (s) => rows.push(s)));
    await flush();
    expect(mineFetches()).toHaveLength(1);
    expect(rows).toHaveLength(1);
    // 다른 사람(같은 기기의 다른 계정)은 따로 받는다.
    stops.push(subscribeMyMonthSchedules("w2", 2026, 8, () => {}));
    await flush();
    expect(mineFetches()).toHaveLength(2);
  });

  it("받기가 실패하면 `cb` 대신 `onError`를 부른다 — '불러오는 중'인 화면이 로딩을 풀 수 있다(A6-004)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      state.fetches.push(String(input));
      return { ok: false, status: 503, json: async () => ({}) };
    }));
    const rows: unknown[] = [];
    const errors: unknown[] = [];
    stops.push(subscribeMyMonthSchedules("w1", 2026, 8, (s) => rows.push(s), (e) => errors.push(e)));
    await flush();
    expect(rows).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(String(errors[0])).toContain("my-schedules-503");
  });

  it("구독을 끝낸 뒤 도착한 실패는 알리지 않는다", async () => {
    let fail: (() => void) | undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((_resolve, reject) => { fail = () => reject(new Error("offline")); })));
    const errors: unknown[] = [];
    const stop = subscribeMyMonthSchedules("w1", 2026, 8, () => {}, (e) => errors.push(e));
    await flush();
    stop();
    fail?.();
    await flush();
    expect(errors).toHaveLength(0);
  });
});

describe("subscribeSchedulesByDateRangeForUser — 홈(오늘~7일) 근무 구독의 축", () => {
  const workerFilter = (l: { constraints: Constraint[] }) => l.constraints.find((c) => c.field === "workerId");

  beforeEach(() => {
    state.listeners = [];
    state.fetches = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      state.fetches.push(String(input));
      return { ok: true, status: 200, json: async () => ({ schedules: [] }) };
    }));
  });

  it("주거코치+지원인력 겸직은 본인 workerId 축으로 구독한다 — clientId만 걸면 rules가 쿼리 전체를 거부한다(A6-004)", () => {
    subscribeSchedulesByDateRangeForUser("2026-11-09", "2026-11-16", COACH_WORKER, ["c1", "c2"], () => {});
    const listeners = scheduleListeners();
    expect(listeners).toHaveLength(1);
    expect(workerFilter(listeners[0])).toEqual({ kind: "where", field: "workerId", op: "==", value: "cw1" });
    expect(listeners[0].constraints.find((c) => c.field === "clientId")?.value).toEqual(["c1", "c2"]);
    // 주거코치에게 막힌 신호(scheduleVersions)도 걸지 않는다.
    expect(versionListeners()).toHaveLength(0);
  });

  it("순수 지원인력도 같은 축이다", () => {
    subscribeSchedulesByDateRangeForUser("2026-11-09", "2026-11-16", WORKER, ["c1"], () => {});
    expect(scheduleListeners().map((l) => workerFilter(l)?.value)).toEqual(["w1"]);
  });

  it("사회복지사를 겸하면 담당 대상자 전체를 신호 + 캐시로 받는다(본인 근무로 좁히지 않는다)", () => {
    subscribeSchedulesByDateRangeForUser("2026-11-09", "2026-11-16", STAFF_WORKER, ["c1"], () => {});
    expect(versionListeners()).toHaveLength(1);
    expect(scheduleListeners()).toHaveLength(0);
  });

  it("구독이 거부되면 onError로 알린다 — 화면이 로딩을 풀 수 있게", () => {
    const onError = vi.fn();
    subscribeSchedulesByDateRangeForUser("2026-11-09", "2026-11-16", WORKER, ["c1"], () => {}, onError);
    const denied = new Error("permission-denied");
    scheduleListeners()[0].error?.(denied);
    expect(onError).toHaveBeenCalledWith(denied);
  });
});

// 같은 날짜를 여럿이 동시에 저장해 서버가 순서를 정하지 못하면(락 경합 — 409 `schedule-busy`, A3-024) 화면은 다시 시도하라고
// 알리고 **자동으로 다시 보내지 않는다** — 사용자가 직접 다시 누른다(사용자 결정 2026-11-18). 자동 재시도는 몰린 저장을 더 몰리게 한다.
describe("저장이 몰렸을 때(schedule-busy) — 수동 재시도", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("저장·삭제는 그 요청 한 번으로 멈추고 코드로 실패하며, 안내는 다시 시도하라고 한다", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "schedule-busy" }), { status: 409 }));
    vi.stubGlobal("fetch", fetchMock);

    const failure = await saveSchedulesBatch([{ clientId: "c1" } as ScheduleWriteInput]).catch((error: unknown) => error);
    expect(failure).toEqual(new Error("schedule-busy"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(deleteSchedulesBatch(["s1"])).rejects.toThrow(/^schedule-busy$/);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(scheduleErrorMessage(failure, "저장하지 못했습니다.")).toBe(
      "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.",
    );
  });
});

// 150건 넘는 새 근무는 대상자 묶음별로 모아 보낼 수 있다(B4-001) — 청크마다 대상자가 몇 명뿐이라 대상자 축·게이트·신호가 대상자마다 한 번이다.
// 두 순서의 서버 읽기를 셈해(넘긴 기존 근무 포함) 늘지 않을 때만 묶음순이다(리뷰 반영 — 고르는 식은 `domain/schedule/bulkSaveOrder.test.ts`).
// 판정이 같다는 증명은 `domain/schedule/bulkSaveOrder.test.ts`(무작위)·`server/schedules/bulkSaveOrder.route.test.ts`(실제 라우트).
describe("saveSchedulesBatch — 150건 넘는 새 근무는 읽기가 늘지 않으면 대상자 묶음별로 보낸다", () => {
  afterEach(() => vi.unstubAllGlobals());

  const days = Array.from({ length: 31 }, (_, index) => `2027-03-${String(index + 1).padStart(2, "0")}`);
  /** 날짜순 계획 — 대상자 5명(각자 다른 인력)이 날마다 번갈아 나온다. */
  const dateOrdered = (): ScheduleWriteInput[] => days.flatMap((date) => ["a", "b", "c", "d", "e"].map((clientId) => ({
    clientId, workerId: `w-${clientId}`, date, startTime: "09:00", endTime: "11:00", service: "활동지원", note: "",
  })));

  function stubSaves(failOnRequest?: number) {
    const bodies: ScheduleWriteInput[][] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push((JSON.parse(String(init.body)) as { items: ScheduleWriteInput[] }).items);
      return bodies.length === failOnRequest
        ? new Response(JSON.stringify({ error: "schedule-overlap" }), { status: 409 })
        : new Response(JSON.stringify({ success: true, affectedMonths: ["2027-03"] }), { status: 200 });
    }));
    return bodies;
  }

  it("청크가 대상자 한두 명의 한 달이 되고, 저장된 근무를 보낸 순서대로 알린다", async () => {
    const bodies = stubSaves();
    const items = dateOrdered();
    const progress: Array<{ done: number; saved: string }> = [];

    await saveSchedulesBatch(items, (done, total, saved) => {
      expect(total).toBe(155);
      progress.push({ done, saved: saved.map((item) => item.clientId).join("") });
    });

    expect(bodies.map((body) => body.map((item) => item.clientId).join(""))).toEqual([
      "a".repeat(31) + "b".repeat(31) + "c".repeat(31) + "d".repeat(31) + "e".repeat(26),
      "e".repeat(5),
    ]);
    expect(bodies[0].filter((item) => item.clientId === "b").map((item) => item.date)).toEqual(days);
    expect(progress).toEqual([
      { done: 150, saved: bodies[0].map((item) => item.clientId).join("") },
      { done: 155, saved: [...bodies[0], ...bodies[1]].map((item) => item.clientId).join("") },
    ]);
    expect(new Set(bodies.flat())).toEqual(new Set(items));
  });

  it("중간 청크가 실패하면 그 앞 청크의 근무만 저장됐다고 알린 채 멈춘다", async () => {
    const bodies = stubSaves(2);
    const saved: ScheduleWriteInput[][] = [];

    await expect(saveSchedulesBatch(dateOrdered(), (_done, _total, items) => saved.push([...items]))).rejects.toThrow("schedule-overlap");

    expect(bodies).toHaveLength(2);
    expect(saved).toEqual([bodies[0]]);
  });

  it("넘긴 기존 근무로 셈해 묶음순이 서버 읽기를 늘리면 넘긴 순서(날짜순) 그대로 보낸다", async () => {
    // e의 인력이 25~28일에 일괄 밖 대상자 근무 32건 — 묶음순은 e가 두 청크에 걸쳐 두 번 읽고 날짜순은 한 번 읽는다.
    const existing = days.slice(24, 28).flatMap((date, day) => Array.from({ length: 8 }, (_, n) => ({
      id: `s-${day}-${n}`, clientId: "other", workerId: "w-e", date, service: "활동지원",
    })));
    const bodies = stubSaves();
    const items = dateOrdered();
    await saveSchedulesBatch(items, undefined, existing);
    expect(bodies).toEqual([items.slice(0, 150), items.slice(150)]);
  });

  it("150건 이하이거나 수정이 섞이면 넘긴 순서 그대로 보낸다", async () => {
    const small = stubSaves();
    const items = dateOrdered().slice(0, 150);
    await saveSchedulesBatch(items);
    expect(small).toEqual([items]);
    vi.unstubAllGlobals();

    const withUpdate = stubSaves();
    const mixed = dateOrdered().map((item, index) => (index === 7 ? { ...item, id: "s7" } : item));
    await saveSchedulesBatch(mixed);
    expect(withUpdate).toEqual([mixed.slice(0, 150), mixed.slice(150)]);
  });
});

// 설계 D9-02 — 서버 응답의 `ids`(보낸 항목 순서)에서 **새로 만든** 근무의 id만 모은다. '방금 만든 N건 지우기'·끌기 복사 되돌리기가 이것만 지운다.
describe("saveSchedulesBatch·saveSchedule — 새로 만든 근무의 id", () => {
  afterEach(() => vi.unstubAllGlobals());

  const item = (date: string, over: Partial<ScheduleWriteInput> = {}): ScheduleWriteInput => ({
    clientId: "c1", workerId: "w1", date, startTime: "09:00", endTime: "11:00", service: "활동지원", note: "", ...over,
  });

  /** 요청마다 보낸 항목 수만큼 id를 돌려준다 — 고친 근무는 받은 id, 새 근무는 `new-요청-순번`. */
  function stubIds(reply: (items: ScheduleWriteInput[], request: number) => unknown = (items, request) => ({
    success: true, affectedMonths: ["2027-03"], ids: items.map((entry, index) => entry.id ?? `new-${request}-${index}`),
  }), failOnRequest?: number) {
    let request = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      request += 1;
      const items = (JSON.parse(String(init.body)) as { items: ScheduleWriteInput[] }).items;
      return request === failOnRequest
        ? new Response(JSON.stringify({ error: "schedule-overlap" }), { status: 409 })
        : new Response(JSON.stringify(reply(items, request)), { status: 200 });
    }));
  }

  it("고친 근무는 빼고 새 근무의 id만 돌려준다", async () => {
    stubIds();
    const ids = await saveSchedulesBatch([item("2027-03-01"), item("2027-03-02", { id: "s2" }), item("2027-03-03")]);
    expect(ids).toEqual(["new-1-0", "new-1-2"]);
  });

  it("나눠 보내다 멈추면 진행 알림이 저장된 청크의 새 id만 알린다", async () => {
    stubIds(undefined, 2);
    const items = Array.from({ length: 151 }, (_, index) => item(`2027-03-${String((index % 28) + 1).padStart(2, "0")}`, { clientId: `c${index}` }));
    const created: string[][] = [];
    await expect(saveSchedulesBatch(items, (_done, _total, _saved, ids) => created.push([...ids]))).rejects.toThrow("schedule-overlap");
    expect(created).toHaveLength(1);
    expect(created[0]).toHaveLength(150);
    expect(created[0][0]).toBe("new-1-0");
  });

  it("응답에 id가 없거나 수가 다르면(예전 서버) 아무 id도 돌려주지 않는다 — 모르는 것을 지우지 않는다", async () => {
    stubIds(() => ({ success: true, affectedMonths: ["2027-03"] }));
    expect(await saveSchedulesBatch([item("2027-03-01")])).toEqual([]);
    vi.unstubAllGlobals();
    stubIds(() => ({ success: true, affectedMonths: ["2027-03"], ids: ["only-one"] }));
    expect(await saveSchedulesBatch([item("2027-03-01"), item("2027-03-02")])).toEqual([]);
  });

  it("끌기의 한 건 저장은 새 근무면 만든 id, 고치면 받은 id를 돌려준다", async () => {
    stubIds();
    const api = createLiveScheduleEditorApi(ADMIN, null);
    expect(await api.saveSchedule(item("2027-03-01"))).toBe("new-1-0");
    expect(await api.saveSchedule(item("2027-03-02"), "s9")).toBe("s9");
  });
});

// 근무 창·끌기는 쓰기 대상이 시나리오일 때만 배정할 수 없는 인력을 경고로 바꾼다(사용자 결정 2026-11-18).
// 실제 근무표의 api가 그 표시를 달면 실제 저장 전에 막던 판정이 풀린다(서버가 다시 막지만 화면 안내가 사라진다).
describe("createLiveScheduleEditorApi — 실제 근무표", () => {
  it("시나리오 표시(target)가 없다", () => {
    expect(createLiveScheduleEditorApi(ADMIN, [])).not.toHaveProperty("target");
    expect(createLiveScheduleEditorApi(STAFF, ["c1"]).target).toBeUndefined();
  });
});
