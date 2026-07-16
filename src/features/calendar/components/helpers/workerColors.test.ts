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
    // 배지(서비스 약어)는 인력색 모드에서도 서비스 색을 유지한다 (리뉴얼: 활동지원=브랜드 블루 bg-blue-700)
    expect(colors.badgeClassName).toContain("bg-blue-700");
    expect(colors.badgeStyle).toEqual({});
    expect(colors.cardStyle.backgroundColor).toBe(WORKER_COLOR_PALETTE[0].tint);
    expect(colors.accent).toBe(WORKER_COLOR_PALETTE[0].solid);
  });
});
