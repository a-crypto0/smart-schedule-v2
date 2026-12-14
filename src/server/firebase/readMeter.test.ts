// src/server/firebase/readMeter.test.ts
// 서버 읽기 계측(설계 D7-03 · E43) — 과금 단위로 세기, 부른 때의 라우트로 묶기, 세다 실패해도 결과 그대로, 5분마다 병합 쓰기 1건과 실패 때 되돌리기.
// Admin SDK 프로토타입 대신 같은 모양의 가짜 객체에 `meterReadMethod`를 건다 — 실제 다섯 메서드에 거는 것은 `installReadMeter`의 목록 그대로다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FieldValue, Firestore as AdminFirestore, Query, Transaction } from "firebase-admin/firestore";

const fake = vi.hoisted(() => ({
  sets: [] as Array<{ path: string; payload: Record<string, unknown>; options: unknown }>,
  failNextSet: false,
}));

const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({
      set: async (payload: Record<string, unknown>, options: unknown) => {
        if (fake.failNextSet) {
          fake.failNextSet = false;
          throw new Error("unavailable");
        }
        fake.sets.push({ path: `${name}/${id}`, payload, options });
      },
    }),
  }),
};

vi.mock("@/server/firebase/admin", () => ({ getAdminDb: () => db }));

import {
  UNROUTED_METER_KEY,
  addBrowserMeterReport,
  billedReads,
  flushReadMeter,
  meterReadMethod,
  meterRoute,
  readMeterEnabled,
  runInMeterRouteForTest,
  takePendingReadMeterForTest,
} from "./readMeter";
import type { Firestore } from "firebase-admin/firestore";

const querySnapshot = (size: number) => ({ size, docs: Array.from({ length: size }, (_, index) => ({ id: `d${index}` })) });

function fakeOwner(result: unknown) {
  const owner: Record<string, unknown> = { get: vi.fn(async () => result) };
  meterReadMethod(owner, "get");
  return owner as { get: () => Promise<unknown> };
}

beforeEach(() => {
  fake.sets.length = 0;
  fake.failNextSet = false;
  takePendingReadMeterForTest();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("billedReads — 과금 단위", () => {
  it("쿼리는 max(1, 결과 수) — 빈 결과도 1", () => {
    expect(billedReads(querySnapshot(0))).toBe(1);
    expect(billedReads(querySnapshot(7))).toBe(7);
  });

  it("문서 목록(getAll)은 문서 수, 문서 하나는 1(없는 문서도)", () => {
    expect(billedReads([{ exists: true }, { exists: false }, { exists: true }])).toBe(3);
    expect(billedReads({ exists: false, data: () => undefined })).toBe(1);
  });

  it("집계(count)는 1,000건마다 1 — 최소 1", () => {
    expect(billedReads({ data: () => ({ count: 0 }) })).toBe(1);
    expect(billedReads({ data: () => ({ count: 2_500 }) })).toBe(3);
  });
});

describe("meterReadMethod — 부른 때의 라우트로 센다", () => {
  it("라우트 문맥이면 그 키, 밖이면 '(라우트 밖)'", async () => {
    const owner = fakeOwner(querySnapshot(4));
    await runInMeterRouteForTest("GET /api/schedules/by-clients", () => owner.get());
    await owner.get();
    expect(takePendingReadMeterForTest().server).toEqual({ "GET /api/schedules/by-clients": 4, [UNROUTED_METER_KEY]: 4 });
  });

  it("두 번 감싸도 한 번만 센다", async () => {
    const owner = fakeOwner(querySnapshot(2));
    meterReadMethod(owner as unknown as Record<string, unknown>, "get");
    await runInMeterRouteForTest("POST /api/todos", () => owner.get());
    expect(takePendingReadMeterForTest().server).toEqual({ "POST /api/todos": 2 });
  });

  it("세다 실패해도 읽기 결과를 그대로 돌려주고, 읽기 실패는 그대로 던진다", async () => {
    const odd = { data: () => { throw new Error("boom"); } };
    await expect(fakeOwner(odd).get()).resolves.toBe(odd);
    const failing: Record<string, unknown> = { get: async () => { throw new Error("permission-denied"); } };
    meterReadMethod(failing, "get");
    await expect((failing as { get: () => Promise<unknown> }).get()).rejects.toThrow("permission-denied");
    expect(takePendingReadMeterForTest().server).toEqual({});
  });
});

describe("켜짐", () => {
  it("단위 테스트·에뮬레이터에서는 기본으로 꺼지고 READ_METER가 우선한다", () => {
    expect(readMeterEnabled()).toBe(false);
    vi.stubEnv("READ_METER", "1");
    expect(readMeterEnabled()).toBe(true);
    vi.stubEnv("READ_METER", "0");
    vi.stubEnv("VITEST", "");
    expect(readMeterEnabled()).toBe(false);
  });

  it("꺼져 있으면 브라우저 보고를 모으지 않는다", () => {
    addBrowserMeterReport({ teamConfig: { first: 1, changes: 0 } });
    expect(takePendingReadMeterForTest().browser).toEqual({});
  });
});

describe("meterRoute — 핸들러 첫 줄", () => {
  it("이 요청의 읽기를 그 키로 센다", async () => {
    vi.stubEnv("READ_METER", "1");
    const owner = fakeOwner(querySnapshot(3));
    await runInMeterRouteForTest("outer", async () => {
      meterRoute("GET /api/admin/read-meter");
      await owner.get();
    });
    expect(takePendingReadMeterForTest().server).toEqual({ "GET /api/admin/read-meter": 3 });
  });

  it("5분이 지났고 모은 몫이 있으면 보낸다", async () => {
    vi.stubEnv("READ_METER", "1");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T20:00:00.000Z"));
    await flushReadMeter(db as unknown as Firestore, new Date());
    addBrowserMeterReport({ "users.all": { first: 130, changes: 0 } });
    meterRoute("GET /api/holidays");
    expect(fake.sets).toEqual([]);
    vi.setSystemTime(new Date("2026-12-14T20:05:00.000Z"));
    meterRoute("GET /api/holidays");
    await vi.waitFor(() => expect(fake.sets).toHaveLength(1));
    expect(fake.sets[0].path).toBe("readMeter/2026-12-14");
  });
});

describe("installReadMeter — 실제 Admin SDK 프로토타입", () => {
  const isMetered = (fn: unknown) => Boolean((fn as Record<symbol, unknown>)[Symbol.for("smart-schedule.readMeter")]);

  it("다섯 읽기 메서드에 건다 — 집계 쿼리는 만들어질 때(값으로 내보내지 않는 클래스)", () => {
    vi.stubEnv("READ_METER", "1");
    meterRoute("GET /api/admin/read-meter");
    expect(isMetered(AdminFirestore.prototype.getAll)).toBe(true);
    expect(isMetered(Query.prototype.get)).toBe(true);
    expect(isMetered(Transaction.prototype.get)).toBe(true);
    expect(isMetered(Transaction.prototype.getAll)).toBe(true);
    expect(isMetered(Query.prototype.count)).toBe(true);
    // 네트워크 없이 집계 쿼리 객체만 만든다 — 그 프로토타입의 get이 감싸진다.
    const aggregate = new AdminFirestore({ projectId: "read-meter-test" }).collection("probe").count();
    expect(isMetered(Object.getPrototypeOf(aggregate).get)).toBe(true);
  });
});

describe("flushReadMeter — 병합 쓰기 1건", () => {
  it("오늘(태평양) 문서에 라우트·라벨마다 increment로 더한다", async () => {
    vi.stubEnv("READ_METER", "1");
    await runInMeterRouteForTest("POST /api/schedules", () => fakeOwner(querySnapshot(5)).get());
    addBrowserMeterReport({ "scheduleVersions.byClients": { first: 15, changes: 4 } });
    await flushReadMeter(db as unknown as Firestore, new Date("2026-12-14T07:30:00.000Z"));

    expect(fake.sets).toHaveLength(1);
    const [{ path, payload, options }] = fake.sets;
    expect(path).toBe("readMeter/2026-12-13");
    expect(options).toEqual({ merge: true });
    const server = payload.server as Record<string, FieldValue>;
    const browser = payload.browser as Record<string, { first: FieldValue; changes: FieldValue }>;
    expect(Object.keys(server)).toEqual(["POST /api/schedules"]);
    expect(server["POST /api/schedules"].isEqual(FieldValue.increment(5))).toBe(true);
    expect(browser["scheduleVersions.byClients"].first.isEqual(FieldValue.increment(15))).toBe(true);
    expect(browser["scheduleVersions.byClients"].changes.isEqual(FieldValue.increment(4))).toBe(true);
    expect(takePendingReadMeterForTest()).toEqual({ server: {}, browser: {} });
  });

  it("모은 것이 없으면 쓰지 않는다", async () => {
    await flushReadMeter(db as unknown as Firestore);
    expect(fake.sets).toEqual([]);
  });

  it("쓰기가 실패하면 몫을 되돌려 다음에 싣는다", async () => {
    vi.stubEnv("READ_METER", "1");
    await runInMeterRouteForTest("GET /api/clients/search", () => fakeOwner(querySnapshot(2)).get());
    addBrowserMeterReport({ teamConfig: { first: 1, changes: 0 } });
    fake.failNextSet = true;
    await flushReadMeter(db as unknown as Firestore);
    expect(fake.sets).toEqual([]);
    expect(takePendingReadMeterForTest()).toEqual({
      server: { "GET /api/clients/search": 2 },
      browser: { teamConfig: { first: 1, changes: 0 } },
    });
  });
});
