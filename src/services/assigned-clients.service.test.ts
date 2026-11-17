// src/services/assigned-clients.service.test.ts
// 지원인력 담당 대상자 요약(B5-011)의 브라우저 쪽 — 화면을 열 때 한 번, 홈 ↔ 근무표를 오갈 때는 다시 읽지 않는다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ notify: vi.fn() }));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: async () => "token" } }, db: {} }));
vi.mock("@/utils/subscriptionError", () => ({ notifySubscriptionError: mocks.notify }));

import {
  ASSIGNED_CLIENTS_REFRESH_MS,
  resetAssignedClientsCacheForTest,
  subscribeAssignedClients,
} from "./assigned-clients.service";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function respondWith(clients: unknown[]) {
  return { ok: true, status: 200, json: async () => ({ clients }) };
}

describe("subscribeAssignedClients", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetAssignedClientsCacheForTest();
    mocks.notify.mockReset();
    fetchMock = vi.fn().mockResolvedValue(respondWith([
      { id: "c2", name: "하대상", services: [] },
      { id: "c1", name: "가대상", services: ["활동지원"] },
    ]));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("요약을 받아 본인 담당 대상자 모양(이름순)으로 넘긴다", async () => {
    const received: unknown[] = [];
    subscribeAssignedClients("w1", (clients) => received.push(clients));
    await flush();
    expect(fetchMock).toHaveBeenCalledWith("/api/clients/mine", { headers: { Authorization: "Bearer token" } });
    expect(received).toEqual([[
      { id: "c1", name: "가대상", isActive: true, assignedStaffIds: ["w1"], createdAt: "", serviceNames: ["활동지원"] },
      { id: "c2", name: "하대상", isActive: true, assignedStaffIds: ["w1"], createdAt: "", serviceNames: [] },
    ]]);
  });

  it("홈과 근무표가 함께·연달아 열려도 한 번만 부른다(10분 안)", async () => {
    subscribeAssignedClients("w1", () => {});
    subscribeAssignedClients("w1", () => {});
    await flush();
    subscribeAssignedClients("w1", () => {});
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("10분이 지나면 다시 받고, 다른 사람은 따로 받는다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    subscribeAssignedClients("w1", () => {});
    await flush();
    vi.setSystemTime(Date.now() + ASSIGNED_CLIENTS_REFRESH_MS + 1);
    subscribeAssignedClients("w1", () => {});
    subscribeAssignedClients("w2", () => {});
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("실패하면 알리고 onError를 부르며, 실패는 남기지 않아 다음 화면에서 다시 받는다", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({}) });
    const onError = vi.fn();
    const cb = vi.fn();
    subscribeAssignedClients("w1", cb, onError);
    await flush();
    expect(cb).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(new Error("assigned-clients-403"));
    expect(mocks.notify).toHaveBeenCalledTimes(1);

    subscribeAssignedClients("w1", cb);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("해제한 뒤 도착한 응답은 넘기지 않는다", async () => {
    const cb = vi.fn();
    const stop = subscribeAssignedClients("w1", cb);
    stop();
    await flush();
    expect(cb).not.toHaveBeenCalled();
  });
});
