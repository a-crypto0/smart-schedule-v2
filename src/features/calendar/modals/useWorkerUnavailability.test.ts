// src/features/calendar/modals/useWorkerUnavailability.test.ts
// @vitest-environment jsdom
// 근무 창의 근무 불가 알림 — 관리자·사회복지사만 부르고, 공백 근무·닫힌 창·덜 적힌 시각에서는 보이지 않고,
// 말일 밤 근무는 다음 달까지 읽고, 받기에 실패하면 아무것도 보이지 않는다.
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, MonthAvailability } from "@/types";
import { VACANT_WORKER_ID } from "@/domain/schedule/vacantWorker";

const mocks = vi.hoisted(() => ({ peek: vi.fn() }));
vi.mock("@/services/worker-availability.service", () => ({ peekWorkerAvailability: mocks.peek }));

import { useWorkerUnavailability } from "./useWorkerUnavailability";

const STAFF = { uid: "s1", role: "staff", roles: ["staff"] } as unknown as AppUser;
const WORKER = { uid: "w9", role: "worker", roles: ["worker"] } as unknown as AppUser;

function month(id: string, byWorker: MonthAvailability["byWorker"]) {
  return { weeklyByWorker: {}, month: { id, byWorker } as MonthAvailability };
}

const FORM = { date: "2026-12-10", workerId: "w1", startTime: "13:00", endTime: "15:00", isOvernightEnd: false };

beforeEach(() => {
  mocks.peek.mockReset();
  // 서버처럼 그 달의 블록만 돌려준다.
  mocks.peek.mockImplementation(async (_uid: string, monthKey: string) => month(monthKey, {
    w1: [{ date: "2026-12-10", startTime: "14:00", endTime: "18:00", reason: "병원" }, { date: "2027-01-01" }]
      .filter((block) => block.date.startsWith(monthKey)),
  }));
});

describe("useWorkerUnavailability", () => {
  it("고른 인력이 그때 근무 불가면 그 블록을 돌려준다(사회복지사)", async () => {
    const { result } = renderHook(() => useWorkerUnavailability(STAFF, FORM, true));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      blocks: [{ date: "2026-12-10", startTime: "14:00", endTime: "18:00", reason: "병원" }],
      outsideWeekly: false,
    });
    expect(mocks.peek).toHaveBeenCalledWith("s1", "2026-12");
  });

  it("겹치지 않으면 null", async () => {
    const { result } = renderHook(() => useWorkerUnavailability(STAFF, { ...FORM, startTime: "09:00", endTime: "14:00" }, true));
    await waitFor(() => expect(mocks.peek).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it("말일 밤 자정 넘김 근무는 다음 달까지 읽어 새벽 블록을 잡는다", async () => {
    const form = { ...FORM, date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true };
    const { result } = renderHook(() => useWorkerUnavailability(STAFF, form, true));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(mocks.peek.mock.calls.map((call) => call[1])).toEqual(["2026-12", "2027-01"]);
    expect(result.current?.blocks).toEqual([{ date: "2027-01-01" }]);
  });

  it("관리자·사회복지사가 아니거나, 창이 닫혔거나, 공백 근무·인력 미선택이면 부르지 않는다", () => {
    renderHook(() => useWorkerUnavailability(WORKER, FORM, true));
    renderHook(() => useWorkerUnavailability(null, FORM, true));
    renderHook(() => useWorkerUnavailability(STAFF, FORM, false));
    renderHook(() => useWorkerUnavailability(STAFF, { ...FORM, workerId: VACANT_WORKER_ID }, true));
    renderHook(() => useWorkerUnavailability(STAFF, { ...FORM, workerId: "" }, true));
    expect(mocks.peek).not.toHaveBeenCalled();
  });

  it("시각이 덜 적혔거나 거꾸로면 보이지 않는다", async () => {
    const { result, rerender } = renderHook(({ form }) => useWorkerUnavailability(STAFF, form, true), {
      initialProps: { form: FORM },
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ form: { ...FORM, endTime: "1" } });
    expect(result.current).toBeNull();
    rerender({ form: { ...FORM, startTime: "16:00", endTime: "15:00" } });
    expect(result.current).toBeNull();
  });

  it("인력을 바꾸면 옛 인력의 알림을 보이지 않는다", async () => {
    const { result, rerender } = renderHook(({ form }) => useWorkerUnavailability(STAFF, form, true), {
      initialProps: { form: FORM },
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ form: { ...FORM, workerId: "w2" } });
    expect(result.current).toBeNull();
    await waitFor(() => expect(mocks.peek).toHaveBeenCalledTimes(2));
    expect(result.current).toBeNull();
  });

  it("받기에 실패하면 아무것도 보이지 않는다", async () => {
    mocks.peek.mockRejectedValue(new Error("가용성을 불러오지 못했습니다."));
    const { result } = renderHook(() => useWorkerUnavailability(STAFF, FORM, true));
    await waitFor(() => expect(mocks.peek).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
