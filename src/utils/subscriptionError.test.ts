// src/utils/subscriptionError.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { notifySubscriptionError, onSubscriptionError } from "./subscriptionError";

describe("notifySubscriptionError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("콘솔에 원인을 남기고 등록된 안내로 넘긴다. 해지하면 콘솔만 남긴다", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const shown: Array<[string, unknown]> = [];
    const stop = onSubscriptionError((context, error) => shown.push([context, error]));
    const err = new Error("denied");

    notifySubscriptionError("subscribeX", err);
    expect(consoleError).toHaveBeenCalledWith("구독 오류(subscribeX):", err);
    expect(shown).toEqual([["subscribeX", err]]);

    stop();
    notifySubscriptionError("subscribeY", err);
    expect(shown).toHaveLength(1);
    expect(consoleError).toHaveBeenCalledTimes(2);
  });

  it("다시 등록하면 바꾸고, 옛 해지 함수는 새 등록을 지우지 않는다", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = onSubscriptionError(first);
    const stopSecond = onSubscriptionError(second);
    stopFirst();
    notifySubscriptionError("x", null);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    stopSecond();
  });
});
