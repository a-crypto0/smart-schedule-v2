// src/features/calendar/components/scenarioPromotionRecovery.test.ts
import { describe, expect, it, vi } from "vitest";
import { restoreMissingOriginals } from "@/features/calendar/components/scenarioPromotionRecovery";
import type { Schedule, ScheduleWriteInput } from "@/types";

function live(id: string): Schedule {
  return {
    id, date: "2026-09-07", clientId: "c1", clientName: "대상자", service: "활동지원",
    workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00",
    hours: 3, note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  };
}

describe("시나리오 부분 실패 복구", () => {
  const original = Array.from({ length: 151 }, (_, index) => live(`s${index}`));

  it("첫 150건 삭제 후 다음 청크가 실패하면 조회 시점 누락된 150건의 복구를 시도한다", async () => {
    const restore = vi.fn(async (_items: ScheduleWriteInput[]) => {});
    const count = await restoreMissingOriginals(original, async () => [original[150]], restore);
    expect(count).toBe(150);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(restore.mock.calls[0][0]).toHaveLength(150);
  });

  it("삭제 응답을 잃었어도 조회 시점에 원본이 남아 있으면 복구 쓰기를 하지 않는다", async () => {
    const restore = vi.fn(async (_items: ScheduleWriteInput[]) => {});
    expect(await restoreMissingOriginals(original, async () => original, restore)).toBe(0);
    expect(restore).not.toHaveBeenCalled();
  });

  it("서버 확인이 실패하면 복구 시도를 성공으로 보고하지 않는다", async () => {
    const restore = vi.fn(async (_items: ScheduleWriteInput[]) => {});
    await expect(restoreMissingOriginals(original, async () => { throw new Error("offline"); }, restore)).rejects.toThrow("offline");
    expect(restore).not.toHaveBeenCalled();
  });
});
