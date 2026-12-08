// src/features/calendar/components/helpers/workerColors.test.ts
import { describe, expect, it } from "vitest";
import {
  buildWorkerColorMap,
  getWorkerColor,
  resolveScheduleCardColors,
  WORKER_COLOR_PALETTE,
} from "@/features/calendar/components/helpers/workerColors";

describe("buildWorkerColorMap", () => {
  it("assigns palette colors by sorted id order (stable for the same roster)", () => {
    const a = buildWorkerColorMap(["w3", "w1", "w2"]);
    const b = buildWorkerColorMap(["w1", "w2", "w3"]);
    expect(a.get("w1")).toEqual(WORKER_COLOR_PALETTE[0]);
    expect(a.get("w2")).toEqual(WORKER_COLOR_PALETTE[1]);
    expect(a.get("w3")).toEqual(WORKER_COLOR_PALETTE[2]);
    // 입력 순서가 달라도 같은 명단이면 같은 배정
    expect(a).toEqual(b);
  });

  it("wraps around when there are more workers than palette colors", () => {
    const ids = Array.from({ length: WORKER_COLOR_PALETTE.length + 2 }, (_, i) => `w${String(i).padStart(3, "0")}`);
    const map = buildWorkerColorMap(ids);
    expect(map.get(ids[WORKER_COLOR_PALETTE.length])).toEqual(WORKER_COLOR_PALETTE[0]);
  });

  it("gives each client's own workers distinct colors while allowing cross-client overlap", () => {
    const groups = [
      ["c1-w1", "c1-w2", "c1-w3"],
      ["c2-w1", "c2-w2", "c2-w3"],
    ];
    const map = buildWorkerColorMap(groups.flat(), groups);

    // 같은 대상자 안의 인력끼리는 색이 모두 다르다
    for (const group of groups) {
      const solids = group.map((id) => map.get(id)!.solid);
      expect(new Set(solids).size).toBe(group.length);
    }
    // 대상자마다 팔레트 앞쪽부터 배정 → 서로 다른 대상자끼리는 색이 겹칠 수 있다(허용)
    expect(map.get("c1-w1")).toEqual(map.get("c2-w1"));
  });

  it("keeps a shared worker's single color and avoids collisions within each client", () => {
    const groups = [
      ["shared", "a2"],
      ["shared", "b2"],
    ];
    const map = buildWorkerColorMap(["shared", "a2", "b2"], groups);
    // 겸임 인력은 한 색만 갖고, 각 대상자의 다른 인력은 그 색을 피한다
    expect(map.get("shared")).not.toEqual(map.get("a2"));
    expect(map.get("shared")).not.toEqual(map.get("b2"));
  });

  it("falls back to sorted sequential assignment for ungrouped workers", () => {
    const map = buildWorkerColorMap(["g1", "u2", "u1"], [["g1"]]);
    expect(map.get("g1")).toEqual(WORKER_COLOR_PALETTE[0]);
    expect(map.get("u1")).not.toEqual(map.get("u2"));
  });
});

describe("getWorkerColor", () => {
  it("falls back to a stable hash color for ids missing from the map", () => {
    const map = buildWorkerColorMap(["w1"]);
    const first = getWorkerColor("unknown-worker", map);
    const second = getWorkerColor("unknown-worker", map);
    expect(first).toEqual(second); // 같은 id는 항상 같은 색
    expect(WORKER_COLOR_PALETTE).toContainEqual(first);
  });
});

describe("resolveScheduleCardColors", () => {
  it("uses service Tailwind classes when no worker color map is given", () => {
    const colors = resolveScheduleCardColors("활동지원", "w1");
    expect(colors.cardClassName).toContain("bg-blue-50");
    expect(colors.badgeStyle).toEqual({});
  });

  it("uses inline worker colors for the card but keeps the service badge", () => {
    const map = buildWorkerColorMap(["w1"]);
    const colors = resolveScheduleCardColors("활동지원", "w1", map);
    expect(colors.cardClassName).toBe("");
    // 배지(서비스 약어)는 인력색 모드에서도 서비스 색을 유지한다 (활동지원=연한 파랑 bg-blue-400)
    expect(colors.badgeClassName).toContain("bg-blue-400");
    expect(colors.badgeStyle).toEqual({});
    expect(colors.cardStyle.backgroundColor).toBe(WORKER_COLOR_PALETTE[0].tint);
    expect(colors.accent).toBe(WORKER_COLOR_PALETTE[0].solid);
  });
});
