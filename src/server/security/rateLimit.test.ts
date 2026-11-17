// src/server/security/rateLimit.test.ts
// 스코프 레이트리밋의 TTL 필드 — 요청한 호출만 `expireAt`을 쓰고, 거부는 아무것도 쓰지 않는다.
// 창 계산(`consumeScheduleMutationRateLimit`)은 domain에서 옮겨 온 순수 함수다(B1-004).
import { describe, expect, it, vi } from "vitest";
import type { Firestore } from "@/server/firebase/firestore";
import { consumeScheduleMutationRateLimit, consumeScopedRateLimit } from "./rateLimit";

function fakeDb(existing?: Record<string, unknown>) {
  const set = vi.fn();
  const db = {
    collection: () => ({ doc: (id: string) => ({ id }) }),
    runTransaction: async (fn: (transaction: unknown) => Promise<void>) => fn({
      get: async () => ({ data: () => existing }),
      set,
    }),
  } as unknown as Firestore;
  return { db, set };
}

const NOW = "2026-11-03T12:00:00.000Z";

describe("consumeScopedRateLimit", () => {
  it("expireAfterMs가 없으면 expireAt을 쓰지 않는다(기존 호출자 그대로)", async () => {
    const { db, set } = fakeDb();
    await consumeScopedRateLimit(db, "password-change", "u1", NOW, { maxAttempts: 5 });

    expect(set).toHaveBeenCalledWith({ id: "password-change-u1" }, {
      windowStartAt: NOW, attempts: 1, updatedAt: NOW, updatedBy: "u1",
    }, { merge: true });
  });

  it("expireAfterMs를 주면 now 기준 expireAt(Date — TTL 정책은 Timestamp만 본다)을 쓴다", async () => {
    const { db, set } = fakeDb();
    await consumeScopedRateLimit(db, "signup", "203.0.113.7", NOW, { maxAttempts: 5, expireAfterMs: 60_000 });

    expect(set.mock.calls[0][1].expireAt).toEqual(new Date("2026-11-03T12:01:00.000Z"));
  });

  it("한도를 넘으면 rate-limit-exceeded를 던지고 쓰지 않는다", async () => {
    const { db, set } = fakeDb({ windowStartAt: NOW, attempts: 5 });

    await expect(consumeScopedRateLimit(db, "signup", "203.0.113.7", NOW, { maxAttempts: 5, expireAfterMs: 60_000 }))
      .rejects.toThrow("rate-limit-exceeded");
    expect(set).not.toHaveBeenCalled();
  });
});

describe("consumeScheduleMutationRateLimit", () => {
  it("tracks schedule mutation rate limits in a rolling window", () => {
    const now = "2026-06-05T03:00:00.000Z";
    expect(consumeScheduleMutationRateLimit(undefined, now, { maxAttempts: 2 })).toEqual({
      windowStartAt: now,
      attempts: 1,
    });
    expect(consumeScheduleMutationRateLimit(
      { windowStartAt: now, attempts: 1 },
      "2026-06-05T03:00:30.000Z",
      { maxAttempts: 2 },
    )).toEqual({
      windowStartAt: now,
      attempts: 2,
    });
    expect(() => consumeScheduleMutationRateLimit(
      { windowStartAt: now, attempts: 2 },
      "2026-06-05T03:00:40.000Z",
      { maxAttempts: 2 },
    )).toThrow("schedule-rate-limit-exceeded");
    expect(consumeScheduleMutationRateLimit(
      { windowStartAt: now, attempts: 2 },
      "2026-06-05T03:01:01.000Z",
      { maxAttempts: 2 },
    )).toEqual({
      windowStartAt: "2026-06-05T03:01:01.000Z",
      attempts: 1,
    });
  });

  it("기본값은 60초 창에 30회다", () => {
    const now = "2026-06-05T03:00:00.000Z";
    expect(consumeScheduleMutationRateLimit({ windowStartAt: now, attempts: 29 }, "2026-06-05T03:00:59.000Z"))
      .toEqual({ windowStartAt: now, attempts: 30 });
    expect(() => consumeScheduleMutationRateLimit({ windowStartAt: now, attempts: 30 }, "2026-06-05T03:00:59.000Z"))
      .toThrow("schedule-rate-limit-exceeded");
    expect(consumeScheduleMutationRateLimit({ windowStartAt: now, attempts: 30 }, "2026-06-05T03:01:00.000Z"))
      .toEqual({ windowStartAt: "2026-06-05T03:01:00.000Z", attempts: 1 });
  });
});
