// src/services/worker-availability.service.test.ts
// 근무 창 알림의 탭 메모리(`peekWorkerAvailability`) — 사람·달마다 10분 한 번만 부르고, 실패는 남기지 않고, 이 탭에서 저장하면 비운다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiJson: vi.fn(async (path: string) => ({ weekly: { byWorker: {} }, month: { id: path.slice(-7), byWorker: {} } })),
  apiSend: vi.fn(async () => undefined),
}));
vi.mock("./api-client", () => ({ apiJson: mocks.apiJson, apiSend: mocks.apiSend }));

beforeEach(() => {
  vi.resetModules();
  mocks.apiJson.mockClear();
  mocks.apiSend.mockClear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T09:00:00+09:00"));
});
afterEach(() => vi.useRealTimers());

async function load() {
  return import("./worker-availability.service");
}

describe("peekWorkerAvailability", () => {
  it("같은 사람·같은 달은 10분 동안 한 번만 부른다 — 달·사람이 다르면 따로", async () => {
    const { peekWorkerAvailability, AVAILABILITY_PEEK_LINGER_MS } = await load();
    await peekWorkerAvailability("u1", "2026-12");
    await peekWorkerAvailability("u1", "2026-12");
    expect(mocks.apiJson).toHaveBeenCalledTimes(1);
    expect(mocks.apiJson).toHaveBeenCalledWith("/api/worker-availability?month=2026-12", expect.anything());

    await peekWorkerAvailability("u1", "2027-01");
    await peekWorkerAvailability("u2", "2026-12");
    expect(mocks.apiJson).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(AVAILABILITY_PEEK_LINGER_MS);
    await peekWorkerAvailability("u1", "2026-12");
    expect(mocks.apiJson).toHaveBeenCalledTimes(4);
  });

  it("실패는 남기지 않는다 — 다음에 다시 부른다", async () => {
    const { peekWorkerAvailability } = await load();
    mocks.apiJson.mockRejectedValueOnce(new Error("가용성을 불러오지 못했습니다."));
    await expect(peekWorkerAvailability("u1", "2026-12")).rejects.toThrow();
    await peekWorkerAvailability("u1", "2026-12");
    expect(mocks.apiJson).toHaveBeenCalledTimes(2);
  });

  it("이 탭에서 근무 불가를 저장·비우면(실패해도) 다시 부른다", async () => {
    const service = await load();
    await service.peekWorkerAvailability("u1", "2026-12");
    await service.saveMonthUnavailability("w1", "2026-12", [{ date: "2026-12-20" }]);
    await service.peekWorkerAvailability("u1", "2026-12");
    expect(mocks.apiJson).toHaveBeenCalledTimes(2);

    mocks.apiSend.mockRejectedValueOnce(new Error("가용성을 저장하지 못했습니다."));
    await expect(service.clearMonthUnavailability("w1", "2026-12")).rejects.toThrow();
    await service.peekWorkerAvailability("u1", "2026-12");
    expect(mocks.apiJson).toHaveBeenCalledTimes(3);
  });
});
