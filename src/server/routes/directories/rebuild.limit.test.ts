// src/server/routes/directories/rebuild.limit.test.ts
// 파생 요약 자가 치유의 사용자별 한도를 **실제 레이트리밋**으로(A3-008 · B5-016) — 한 사람이 한 시간에 5번까지, 넘으면 429이고
// 원본(users·clients·holidays)을 다시 읽지 않는다. 한도는 사람마다 따로다. 판정 흐름(force 등)은 `rebuild.test.ts`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { POST, REBUILD_RATE_LIMIT } from "./rebuild";

const rebuild = (authorization: string) => POST(new NextRequest("https://example.test/api/directories/rebuild", {
  method: "POST",
  headers: { Authorization: authorization },
}));

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
});

describe("POST /api/directories/rebuild — 사용자별 한도", () => {
  it("한 시간에 5번까지 — 여섯 번째는 429 rate-limit-exceeded이고 원본을 읽지 않는다. 다른 사람은 따로 센다", async () => {
    expect(REBUILD_RATE_LIMIT).toEqual({ maxAttempts: 5, windowMs: 60 * 60 * 1000 });
    const worker = seedFakeUser("w1", ["worker"]);
    // 요약이 조각(완전 표시 없음)이라 허용된 요청은 원본 전체를 다시 읽는 비싼 경로다.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      fakeFirebase.docs.delete("directories/workers");
      expect((await rebuild(worker)).status).toBe(200);
    }
    fakeFirebase.docs.delete("directories/workers");
    fakeFirebase.log.length = 0;
    const blocked = await rebuild(worker);
    expect({ status: blocked.status, body: await blocked.json() }).toEqual({ status: 429, body: { error: "rate-limit-exceeded" } });
    expect(fakeFirebase.log.filter((entry) => /^(query|get) (users|clients|holidays|directories)/.test(entry) && entry !== "get users/w1")).toEqual([]);

    expect((await rebuild(seedFakeUser("w2", ["worker"]))).status).toBe(200);
  });
});
