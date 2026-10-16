// src/server/cache/scheduleMonthGate.test.ts
import { describe, expect, it } from "vitest";
import {
  changedClientsSince,
  queueScheduleMonthGateBumps,
  scheduleMonthGateOf,
} from "@/server/cache/scheduleMonthGate";
import type { Firestore, WriteBatch } from "@/server/firebase/firestore";

function capture() {
  const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
  const db = { collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) }) };
  const batch = { set: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ path: ref.path, data }) };
  return { db: db as unknown as Firestore, batch: batch as unknown as WriteBatch, writes };
}

describe("queueScheduleMonthGateBumps", () => {
  it("달마다 1건 — 그 달에 걸린 대상자를 맵으로 함께 올린다", () => {
    const { db, batch, writes } = capture();
    queueScheduleMonthGateBumps(batch, db, [
      { clientId: "c1", date: "2026-09-30" },
      { clientId: "c1", date: "2026-10-01" },
      { clientId: "c2", date: "2026-10-05" },
    ], "now");

    expect(writes.map((write) => write.path)).toEqual([
      "reportSources/schedules-2026-09",
      "reportSources/schedules-2026-10",
    ]);
    expect(Object.keys(writes[1].data.clients as object).sort()).toEqual(["c1", "c2"]);
    expect(writes[1].data.trackedVersion).toBeDefined();
  });

  it("대상자 없는 항목이 섞인 달은 맵을 올리지 않는다 — 읽는 쪽이 전체를 다시 계산하게", () => {
    const { db, batch, writes } = capture();
    queueScheduleMonthGateBumps(batch, db, [
      { clientId: "c1", date: "2026-10-01" },
      { clientId: "", date: "2026-10-02" },
    ], "now");

    expect(writes).toHaveLength(1);
    expect(writes[0].data.version).toBeDefined();
    expect(writes[0].data.trackedVersion).toBeUndefined();
    expect(writes[0].data.clients).toBeUndefined();
  });
});

describe("changedClientsSince", () => {
  const gate = (untracked: number, clients: Record<string, number>) => ({ untracked, clients });

  it("값이 달라진 대상자만 — 새로 생긴 대상자와 사라진 대상자도 포함한다", () => {
    const changed = changedClientsSince(
      { "schedules-2026-09": gate(0, { c1: 1 }), "schedules-2026-10": gate(2, { c1: 3, c2: 1, gone: 1 }) },
      { "schedules-2026-09": gate(0, { c1: 1, c9: 1 }), "schedules-2026-10": gate(2, { c1: 4, c2: 1 }) },
    );
    expect([...changed!].sort()).toEqual(["c1", "c9", "gone"]);
  });

  it("대상자를 모르는 변경이 있었으면 null(전체 재계산)", () => {
    expect(changedClientsSince({ "schedules-2026-10": gate(0, {}) }, { "schedules-2026-10": gate(1, {}) })).toBeNull();
  });

  it("게이트 상태가 없는 옛 캐시, 다른 소스 집합으로 만든 캐시는 null", () => {
    const current = { "schedules-2026-10": gate(0, { c1: 1 }) };
    expect(changedClientsSince(undefined, current)).toBeNull();
    expect(changedClientsSince({ "schedules-2026-09": gate(0, {}) }, current)).toBeNull();
    expect(changedClientsSince({ "schedules-2026-10": gate(0, {}), "schedules-2026-09": gate(0, {}) }, current)).toBeNull();
  });
});

describe("scheduleMonthGateOf", () => {
  it("맵이 없는 옛 문서는 version 전체가 대상자를 모르는 변경이다", () => {
    expect(scheduleMonthGateOf({ version: 7 })).toEqual({ untracked: 7, clients: {} });
    expect(scheduleMonthGateOf({ version: 9, trackedVersion: 2, clients: { c1: 2, bad: "x" } }))
      .toEqual({ untracked: 7, clients: { c1: 2 } });
    expect(scheduleMonthGateOf(undefined)).toEqual({ untracked: 0, clients: {} });
  });
});
