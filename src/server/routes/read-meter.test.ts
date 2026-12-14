// src/server/routes/read-meter.test.ts
// 브라우저 리스너 읽기 보고(`POST /api/read-meter`, 설계 D7-03) — 토큰만 확인하고(Firestore 0) 인스턴스 메모리에 더한다.
//  - 토큰이 없거나 틀리면 401이고 더하지 않는다.
//  - 목록 밖 라벨은 버린다(본문 읽기 규칙은 `src/domain/admin/readMeter.test.ts`).
//  - 같은 사람이 20초 안에 거듭 보내면 204로 받되 더하지 않는다 — 다른 사람·20초 뒤는 더한다.
//  - 계측이 꺼져 있으면(에뮬레이터·`READ_METER=0`) 받기만 한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ verify: vi.fn(), writes: [] as string[] }));
// 보고 라우트는 읽지 않는다 — 가짜 DB에는 쓰기(5분마다 보내기)만 있다.
const fakeDb = vi.hoisted(() => ({
  collection: (name: string) => ({ doc: (id: string) => ({ set: async () => { mocks.writes.push(`${name}/${id}`); } }) }),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireIdToken: async (authorization: string | null) => {
    if (!authorization?.startsWith("Bearer ")) throw new Error("missing-token");
    return mocks.verify(authorization.slice("Bearer ".length));
  },
  getAdminDb: () => fakeDb,
}));

import { POST } from "./read-meter";
import { flushReadMeter, takePendingReadMeterForTest } from "@/server/firebase/readMeter";
import type { Firestore } from "@/server/firebase/firestore";

function report(uid: string | null, body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/read-meter", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(uid ? { Authorization: `Bearer ${uid}` } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/read-meter", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    mocks.writes.length = 0;
    vi.stubEnv("READ_METER", "1");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T20:00:00.000Z"));
    mocks.verify.mockImplementation(async (token: string) => {
      if (token === "forged") throw new Error("invalid-token");
      return { uid: token };
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    takePendingReadMeterForTest();
    // 마지막 보내기를 지금으로 — 이 테스트 안에서는 5분이 지나지 않아 모은 몫이 그대로 남는다.
    await flushReadMeter(fakeDb as unknown as Firestore, new Date());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("토큰이 없거나 틀리면 401이고 더하지 않는다", async () => {
    const missing = await POST(report(null, { listeners: { teamConfig: { first: 1, changes: 0 } } }));
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: "missing-token" });
    const forged = await POST(report("forged", { listeners: { teamConfig: { first: 1, changes: 0 } } }));
    expect(forged.status).toBe(401);
    expect(await forged.json()).toEqual({ error: "invalid-token" });
    expect(takePendingReadMeterForTest().browser).toEqual({});
  });

  it("목록 안 라벨만 더하고 204", async () => {
    const response = await POST(report("u1", {
      listeners: { "scheduleVersions.byClients": { first: 15, changes: 3 }, "남의.라벨": { first: 500, changes: 0 } },
    }));
    expect(response.status).toBe(204);
    expect(takePendingReadMeterForTest().browser).toEqual({ "scheduleVersions.byClients": { first: 15, changes: 3 } });
    expect(mocks.writes).toEqual([]);
  });

  it("5분이 지나면 다음 요청이 모은 몫을 하루 문서에 보낸다(쓰기 1, 읽기 0)", async () => {
    expect((await POST(report("u6", { listeners: { teamConfig: { first: 1, changes: 0 } } }))).status).toBe(204);
    vi.setSystemTime(new Date("2026-12-14T20:05:00.000Z"));
    expect((await POST(report("u7", { listeners: { teamConfig: { first: 1, changes: 0 } } }))).status).toBe(204);
    await vi.waitFor(() => expect(mocks.writes).toEqual(["readMeter/2026-12-14"]));
    expect(takePendingReadMeterForTest().browser).toEqual({ teamConfig: { first: 1, changes: 0 } });
  });

  it("같은 사람이 20초 안에 거듭 보내면 받기만 한다 — 다른 사람·20초 뒤는 더한다", async () => {
    const body = { listeners: { "users.all": { first: 10, changes: 0 } } };
    expect((await POST(report("u2", body))).status).toBe(204);
    expect((await POST(report("u2", body))).status).toBe(204);
    expect((await POST(report("u3", body))).status).toBe(204);
    expect(takePendingReadMeterForTest().browser).toEqual({ "users.all": { first: 20, changes: 0 } });
    vi.setSystemTime(new Date("2026-12-14T20:00:20.000Z"));
    expect((await POST(report("u2", body))).status).toBe(204);
    expect(takePendingReadMeterForTest().browser).toEqual({ "users.all": { first: 10, changes: 0 } });
  });

  it("JSON 객체가 아니면 400", async () => {
    const response = await POST(report("u4", "not json"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-json" });
  });

  it("계측이 꺼져 있으면 받기만 한다", async () => {
    vi.stubEnv("READ_METER", "0");
    expect((await POST(report("u5", { listeners: { teamConfig: { first: 1, changes: 0 } } }))).status).toBe(204);
    expect(takePendingReadMeterForTest().browser).toEqual({});
  });
});
