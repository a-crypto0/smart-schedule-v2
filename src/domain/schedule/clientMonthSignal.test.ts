// src/domain/schedule/clientMonthSignal.test.ts
import { describe, expect, it } from "vitest";
import { chunkClientRequest, signalMonthKeys, signalStamp, staleClientIds } from "./clientMonthSignal";

describe("signalMonthKeys — 서버 게이트와 같은 전월·당월·익월", () => {
  it("연도 경계를 넘는다", () => {
    expect(signalMonthKeys(2026, 10)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(signalMonthKeys(2026, 1)).toEqual(["2025-12", "2026-01", "2026-02"]);
    expect(signalMonthKeys(2026, 12)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});

describe("signalStamp", () => {
  it("보고 있는 달과 앞뒤 달이 같으면 다른 달 변경에는 도장이 그대로다", () => {
    const before = signalStamp({ version: 3, trackedVersion: 3, months: { "2026-10": 2, "2026-12": 1 } }, 2026, 10);
    const otherMonth = signalStamp({ version: 4, trackedVersion: 4, months: { "2026-10": 2, "2026-12": 2 } }, 2026, 10);
    expect(otherMonth).toBe(before);
  });

  it("앞뒤 달 변경은 이 달 결과(월 경계 근무)에 들어오므로 도장이 바뀐다", () => {
    const before = signalStamp({ version: 1, trackedVersion: 1, months: { "2026-09": 1 } }, 2026, 10);
    const after = signalStamp({ version: 2, trackedVersion: 2, months: { "2026-09": 2 } }, 2026, 10);
    expect(after).not.toBe(before);
  });

  it("월을 모르는 변경(옛 서버의 신호)이 오면 무조건 바뀐다", () => {
    const before = signalStamp({ version: 1, trackedVersion: 1, months: { "2026-10": 1 } }, 2026, 10);
    const untracked = signalStamp({ version: 2, trackedVersion: 1, months: { "2026-10": 1 } }, 2026, 10);
    expect(untracked).not.toBe(before);
  });

  it("신호 문서가 없으면 전부 0이다 — 첫 저장이 생기면 달라진다", () => {
    expect(signalStamp(undefined, 2026, 10)).toBe("u0|2026-09:0|2026-10:0|2026-11:0");
    // 월 필드 없이 version만 있는 옛 문서는 그 수만큼 '월 모름'으로 센다.
    expect(signalStamp({ version: 5 }, 2026, 10)).toBe("u5|2026-09:0|2026-10:0|2026-11:0");
  });
});

describe("staleClientIds · chunkClientRequest", () => {
  it("도장이 다르거나 아직 없는 대상자만 고른다", () => {
    const held = new Map([["a", "x"], ["b", "y"]]);
    const current = new Map([["a", "x"], ["b", "z"], ["c", "x"]]);
    expect(staleClientIds(["a", "b", "c"], (id) => current.get(id)!, (id) => held.get(id))).toEqual(["b", "c"]);
  });

  it("서버 상한(30) 단위로 나눈다", () => {
    const ids = Array.from({ length: 65 }, (_, index) => `c${index}`);
    expect(chunkClientRequest(ids).map((chunk) => chunk.length)).toEqual([30, 30, 5]);
  });
});
