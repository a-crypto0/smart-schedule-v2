// src/services/firestore-usage.service.test.ts
// 일괄 패널의 하루 총량(설계 D7-05) — 패널을 닫았다 다시 열어도 1분 안에는 다시 묻지 않고, 실패는 기억하지 않는다(다음 패널이 다시 묻는다).
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ apiJson: vi.fn() }));
vi.mock("./api-client", () => ({ apiJson: mocks.apiJson }));

import { fetchTodayReads, resetTodayReadsForTest } from "./firestore-usage.service";

const OK = { status: "ok", reads: 12_000, fetchedAt: "2026-12-14T01:00:00.000Z", nextReset: "2026-12-14T08:00:00.000Z" };

describe("fetchTodayReads", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetTodayReadsForTest();
  });

  it("1분 안에는 같은 답을 쓰고, 지나면 다시 묻는다", async () => {
    mocks.apiJson.mockResolvedValue(OK);
    await expect(fetchTodayReads(0)).resolves.toEqual(OK);
    await fetchTodayReads(59_999);
    expect(mocks.apiJson).toHaveBeenCalledTimes(1);
    expect(mocks.apiJson).toHaveBeenCalledWith("/api/read-usage", expect.objectContaining({ cache: "no-store" }));
    await fetchTodayReads(60_000);
    expect(mocks.apiJson).toHaveBeenCalledTimes(2);
  });

  it("실패는 기억하지 않는다", async () => {
    mocks.apiJson.mockRejectedValueOnce(new Error("read-usage-503")).mockResolvedValue(OK);
    await expect(fetchTodayReads(0)).rejects.toThrow("read-usage-503");
    await expect(fetchTodayReads(1_000)).resolves.toEqual(OK);
    expect(mocks.apiJson).toHaveBeenCalledTimes(2);
  });
});
