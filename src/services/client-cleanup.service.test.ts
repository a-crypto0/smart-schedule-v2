// src/services/client-cleanup.service.test.ts
// 대상자 지움의 함께 정리(설계 D4-01) — 건수는 count()만, 정리는 패턴 → 근무 → 할 일 순서로 일반 경로를 부르고, 도중에 멈추면 한 것까지 알린다.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Ref = { name: string; filters: string[] };

const state = vi.hoisted(() => ({
  docs: {} as Record<string, string[]>,
  counts: {} as Record<string, number>,
  calls: [] as string[],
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
  getDocs: vi.fn(async (ref: Ref) => {
    state.calls.push(`get ${ref.name}`);
    return { docs: (state.docs[ref.name] ?? []).map((id) => ({ id })) };
  }),
}));
vi.mock("./schedule.service", () => ({
  deleteSchedulesBatch: vi.fn(async (ids: string[], onProgress?: (done: number, total: number) => void) => {
    state.calls.push(`delete schedules ${ids.join(",")}`);
    if (ids.includes("boom")) {
      onProgress?.(1, ids.length);
      throw new Error("schedule-busy");
    }
    onProgress?.(ids.length, ids.length);
  }),
}));
vi.mock("./todo.service", () => ({
  deleteTodosBatch: vi.fn(async (ids: string[]) => { state.calls.push(`delete todos ${ids.join(",")}`); }),
}));
vi.mock("./pattern.service", () => ({
  togglePatternActive: vi.fn(async (id: string, active: boolean) => { state.calls.push(`pattern ${id} ${active}`); }),
}));

import { ClientCleanupError, cleanUpClientFollowUps, countClientFollowUps } from "./client-cleanup.service";

beforeEach(() => {
  state.docs = {};
  state.counts = {};
  state.calls = [];
});

describe("countClientFollowUps", () => {
  it("그 날짜부터의 근무·할 일과 켜진 패턴을 count()로만 센다", async () => {
    state.counts = { schedules: 4, todos: 2, patterns: 1 };
    expect(await countClientFollowUps("c1", "2026-12-10")).toEqual({ schedules: 4, todos: 2, activePatterns: 1 });
    expect(state.calls).toEqual([
      "count schedules clientId == c1 & date >= 2026-12-10",
      "count todos clientId == c1 & date >= 2026-12-10",
      "count patterns clientId == c1 & isActive == true",
    ]);
  });
});

describe("cleanUpClientFollowUps", () => {
  it("패턴을 먼저 끄고 근무·할 일을 지운다", async () => {
    state.docs = { patterns: ["p1", "p2"], schedules: ["s1", "s2"], todos: ["t1"] };
    expect(await cleanUpClientFollowUps("c1", "2026-12-10", { removeRecords: true }))
      .toEqual({ patternsOff: 2, schedulesDeleted: 2, todosDeleted: 1 });
    expect(state.calls).toEqual([
      "get patterns", "pattern p1 false", "pattern p2 false",
      "get schedules", "delete schedules s1,s2",
      "get todos", "delete todos t1",
    ]);
  });

  it("함께 지우지 않으면 패턴만 끈다", async () => {
    state.docs = { patterns: ["p1"], schedules: ["s1"], todos: ["t1"] };
    expect(await cleanUpClientFollowUps("c1", "2026-12-10", { removeRecords: false }))
      .toEqual({ patternsOff: 1, schedulesDeleted: 0, todosDeleted: 0 });
    expect(state.calls).toEqual(["get patterns", "pattern p1 false"]);
  });

  it("확인 창이 0건으로 센 것은 문서를 받지 않는다", async () => {
    state.docs = { todos: ["t1"] };
    await cleanUpClientFollowUps("c1", "2026-12-10", { removeRecords: true, known: { schedules: 0, todos: 1, activePatterns: 0 } });
    expect(state.calls).toEqual(["get todos", "delete todos t1"]);
  });

  it("도중에 멈추면 그때까지 한 것을 실어 던진다", async () => {
    state.docs = { patterns: ["p1"], schedules: ["s1", "boom"], todos: ["t1"] };
    const error = await cleanUpClientFollowUps("c1", "2026-12-10", { removeRecords: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ClientCleanupError);
    expect((error as ClientCleanupError).done).toEqual({ patternsOff: 1, schedulesDeleted: 1, todosDeleted: 0 });
    expect(((error as ClientCleanupError).reason as Error).message).toBe("schedule-busy");
    expect(state.calls).not.toContain("get todos");
  });
});
