// src/server/security/rateLimit.test.ts
// 레이트리밋 버킷의 TTL 필드 — 모든 버킷이 `expireAt`(창 끝 + 하루, 가입 버킷은 쓴 때 + `expireAfterMs`)을 쓰고, 거부는 아무것도
// 쓰지 않는다(설계 D8-06 · 실행 목록 E59 ②). 창 계산(`consumeScheduleMutationRateLimit`)은 domain에서 옮겨 온 순수 함수다(B1-004).
import { describe, expect, it, vi } from "vitest";
import type { Firestore } from "@/server/firebase/firestore";
import { consumeMutationRateLimit, consumeScheduleMutationRateLimit, consumeScopedRateLimit } from "./rateLimit";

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
  it("expireAfterMs가 없으면 창 끝 + 하루를 expireAt으로 쓴다(기본 창 60초)", async () => {
    const { db, set } = fakeDb();
    await consumeScopedRateLimit(db, "password-change", "u1", NOW, { maxAttempts: 5 });

    expect(set).toHaveBeenCalledWith({ id: "password-change-u1" }, {
      windowStartAt: NOW, attempts: 1, updatedAt: NOW, updatedBy: "u1", expireAt: new Date("2026-11-04T12:01:00.000Z"),
    }, { merge: true });
  });

  it("창이 이어지면 만료는 지금이 아니라 창 시작에서 센다 — 창이 끝나기 전에는 지워지지 않는다", async () => {
    const started = "2026-11-03T11:30:00.000Z";
    const { db, set } = fakeDb({ windowStartAt: started, attempts: 2 });
    await consumeScopedRateLimit(db, "schedule-recalc", "u1", NOW, { maxAttempts: 20, windowMs: 60 * 60 * 1000 });

    expect(set.mock.calls[0][1]).toMatchObject({ windowStartAt: started, attempts: 3, expireAt: new Date("2026-11-04T12:30:00.000Z") });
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

describe("consumeMutationRateLimit — 근무 저장 버킷(사용자 uid 문서)", () => {
  it("창 끝 + 하루를 expireAt으로 쓴다", async () => {
    const { db, set } = fakeDb();
    await consumeMutationRateLimit(db, "u1", NOW);

    expect(set).toHaveBeenCalledWith({ id: "u1" }, {
      windowStartAt: NOW, attempts: 1, updatedAt: NOW, updatedBy: "u1", expireAt: new Date("2026-11-04T12:01:00.000Z"),
    }, { merge: true });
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
