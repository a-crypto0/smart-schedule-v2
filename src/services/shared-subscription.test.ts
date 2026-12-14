// src/services/shared-subscription.test.ts
// 나눠 쓰는 리스너 — 여러 화면이 리스너 하나를 쓰고, 떠난 뒤 잠시 남았다가 닫히고, 로그아웃이면 바로 닫힌다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeSharedSubscriptions, createSharedSubscription } from "@/services/shared-subscription";

describe("createSharedSubscription", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    closeSharedSubscriptions();
    vi.useRealTimers();
  });

  function setup() {
    const stops: string[] = [];
    const emits = new Map<number, (value: string) => void>();
    const fails = new Map<number, () => void>();
    const start = vi.fn((key: number, emit: (value: string) => void, fail: () => void) => {
      emits.set(key, emit);
      fails.set(key, fail);
      return () => { stops.push(`stop-${key}`); };
    });
    return { subscribe: createSharedSubscription(start, 1000), start, stops, emits, fails };
  }

  it("opens one listener per key and hands the last value to a later subscriber", () => {
    const { subscribe, start, emits } = setup();
    const first = vi.fn();
    const second = vi.fn();
    subscribe(2026, first);
    emits.get(2026)?.("v1");
    subscribe(2026, second);
    expect(start).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith("v1");
    expect(second).toHaveBeenCalledWith("v1");
    emits.get(2026)?.("v2");
    expect(second).toHaveBeenLastCalledWith("v2");
  });

  it("keeps the listener for the linger time after the last subscriber leaves, then closes it", () => {
    const { subscribe, start, stops, emits } = setup();
    const leave = subscribe(2026, vi.fn());
    emits.get(2026)?.("v1");
    leave();
    vi.advanceTimersByTime(999);
    const back = vi.fn();
    subscribe(2026, back);
    expect(start).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledWith("v1");
    expect(stops).toEqual([]);
  });

  it("closes after the linger time and opens a new listener on the next subscribe", () => {
    const { subscribe, start, stops } = setup();
    subscribe(2026, vi.fn())();
    vi.advanceTimersByTime(1000);
    expect(stops).toEqual(["stop-2026"]);
    subscribe(2026, vi.fn());
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("closes everything on logout and drops a failed listener", () => {
    const { subscribe, start, stops, fails } = setup();
    subscribe(2026, vi.fn());
    subscribe(2027, vi.fn());
    closeSharedSubscriptions();
    expect(stops.sort()).toEqual(["stop-2026", "stop-2027"]);
    subscribe(2026, vi.fn());
    fails.get(2026)?.();
    subscribe(2026, vi.fn());
    expect(start).toHaveBeenCalledTimes(4);
  });
});
