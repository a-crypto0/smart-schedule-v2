// src/services/read-meter.test.ts
// @vitest-environment jsdom
// 브라우저 읽기 계측(설계 D7-03) — `listenMetered`가 서버에서 받은 몫만 세는지, 보내는 쪽이 5분마다·화면을 떠날 때 보내고 실패하면 다시 싣는지.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
  authedFetch: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({ onSnapshot: mocks.onSnapshot }));
vi.mock("./api-client", () => ({ authedFetch: mocks.authedFetch }));

import type { DocumentReference, Query } from "firebase/firestore";
import { listenMetered } from "./read-meter";
import {
  flushReadMeter,
  recordListenerReads,
  startReadMeterReporting,
  takePendingBrowserMeterForTest,
} from "./read-meter-report";

type Listener = (snapshot: unknown) => void;

const query = { type: "query" } as unknown as Query;
const docRef = { type: "document" } as unknown as DocumentReference;
const fromServer = (size: number, changes = size) => ({ metadata: { fromCache: false }, size, docChanges: () => new Array(changes) });
const fromCache = (size: number) => ({ metadata: { fromCache: true }, size, docChanges: () => new Array(size) });

function listen(target: Query | DocumentReference = query) {
  const onNext = vi.fn();
  const onError = vi.fn();
  listenMetered("schedules.byClients", target as Query, onNext, onError);
  const [, next, error] = mocks.onSnapshot.mock.calls.at(-1) as [unknown, Listener, unknown];
  return { next, onNext, onError, error };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.onSnapshot.mockReturnValue(() => {});
  mocks.authedFetch.mockResolvedValue(new Response(null, { status: 204 }));
  takePendingBrowserMeterForTest();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("listenMetered — 서버에서 받은 몫만 센다", () => {
  it("첫 서버 스냅샷은 결과 수(빈 결과도 1), 그 뒤는 바뀐 문서 수 — 스냅샷과 오류는 그대로 넘긴다", () => {
    const { next, onNext, onError, error } = listen();
    const first = fromServer(0);
    next(first);
    next(fromServer(12, 2));
    expect(onNext.mock.calls.map(([snapshot]) => snapshot)[0]).toBe(first);
    expect(onNext).toHaveBeenCalledTimes(2);
    expect(error).toBe(onError);
    expect(takePendingBrowserMeterForTest()).toEqual({ "schedules.byClients": { first: 1, changes: 2 } });
  });

  it("캐시에서 온 스냅샷은 세지 않고, 캐시가 먼저 왔으면 뒤의 서버 스냅샷도 바뀐 문서만", () => {
    const { next, onNext } = listen();
    next(fromCache(40));
    next(fromServer(41, 1));
    expect(onNext).toHaveBeenCalledTimes(2);
    expect(takePendingBrowserMeterForTest()).toEqual({ "schedules.byClients": { first: 0, changes: 1 } });
  });

  it("문서 리스너는 처음 1, 바뀔 때마다 1", () => {
    const { next } = listen(docRef);
    next({ metadata: { fromCache: false }, exists: () => true });
    next({ metadata: { fromCache: false }, exists: () => true });
    expect(takePendingBrowserMeterForTest()).toEqual({ "schedules.byClients": { first: 1, changes: 1 } });
  });

  it("오류 콜백이 없으면 넘기지 않는다(onSnapshot 인자 수 그대로)", () => {
    listenMetered("teamConfig", docRef, vi.fn());
    expect(mocks.onSnapshot.mock.calls.at(-1)).toHaveLength(2);
  });

  it("세다 실패해도 화면에는 스냅샷이 간다", () => {
    const { next, onNext } = listen();
    const odd = { metadata: { fromCache: false }, size: 3, docChanges: () => { throw new Error("boom"); } };
    next(fromServer(1));
    next(odd);
    expect(onNext).toHaveBeenLastCalledWith(odd);
  });
});

describe("보내기", () => {
  it("모은 몫을 keepalive POST 한 번으로 보내고 비운다", async () => {
    recordListenerReads("users.all", "first", 130);
    recordListenerReads("users.all", "changes", 2);
    await flushReadMeter();
    expect(mocks.authedFetch).toHaveBeenCalledWith("/api/read-meter", {
      method: "POST", json: { listeners: { "users.all": { first: 130, changes: 2 } } }, keepalive: true,
    });
    await flushReadMeter({ force: true });
    expect(mocks.authedFetch).toHaveBeenCalledTimes(1);
  });

  it("실패하면 다음 보고에 다시 싣는다", async () => {
    mocks.authedFetch.mockRejectedValueOnce(new Error("User not authenticated"));
    recordListenerReads("teamConfig", "first", 1);
    await flushReadMeter();
    expect(takePendingBrowserMeterForTest()).toEqual({ teamConfig: { first: 1, changes: 0 } });
  });

  it("마지막 보고 뒤 20초 안에는 미루고, 떠날 때(force)는 바로 보낸다", async () => {
    vi.useFakeTimers();
    recordListenerReads("teamConfig", "first", 1);
    await flushReadMeter();
    recordListenerReads("teamConfig", "changes", 1);
    await flushReadMeter();
    expect(mocks.authedFetch).toHaveBeenCalledTimes(1);
    await flushReadMeter({ force: true });
    expect(mocks.authedFetch).toHaveBeenCalledTimes(2);
  });

  it("보내기를 켜면 5분 뒤·화면이 가려질 때·떠날 때 보낸다", async () => {
    vi.useFakeTimers();
    const stop = startReadMeterReporting(true);
    try {
      recordListenerReads("directories.workers", "first", 1);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(mocks.authedFetch).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(30_000);
      recordListenerReads("directories.workers", "changes", 1);
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => expect(mocks.authedFetch).toHaveBeenCalledTimes(2));

      recordListenerReads("directories.workers", "changes", 1);
      window.dispatchEvent(new Event("pagehide"));
      await vi.waitFor(() => expect(mocks.authedFetch).toHaveBeenCalledTimes(3));
    } finally {
      stop();
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
  });

  it("끈 배포(에뮬레이터·NEXT_PUBLIC_READ_METER=0)는 세기만 하고 보내지 않는다", async () => {
    vi.useFakeTimers();
    const stop = startReadMeterReporting(false);
    recordListenerReads("teamConfig", "first", 1);
    window.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(mocks.authedFetch).not.toHaveBeenCalled();
    stop();
  });
});
