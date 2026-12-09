// src/features/settings/hooks/useMonthlyReport.test.tsx
// @vitest-environment jsdom
// 급여·자부담 명세서는 금액이 그대로 쓰이는 문서다. 달을 옮기는 사이나 불러오기가 실패한 뒤에
// 이전 달 요약이 새 달 이름으로 남으면 새 달 제목·파일명에 옛 달 시간이 든 CSV가 나간다(A6-002).
// 경합은 "응답이 언제 도착하느냐"가 전부라 응답 시점을 직접 잡아 고정한다.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("react-hot-toast", () => ({ default: { error: toastError, success: vi.fn() } }));

import { useMonthlyReport } from "@/features/settings/hooks/useMonthlyReport";
import { reportErrorMessage } from "@/utils/reportError";

interface FakeSummary { month: string }

interface PendingRequest {
  key: string;
  refresh: boolean;
  resolve: (summary: FakeSummary) => void;
  reject: (error: Error) => void;
}

/** 요청마다 응답 시점을 직접 잡는다. 같은 달 새로고침은 refresh 표시로 구분한다. */
function deferredFetches() {
  const pending: PendingRequest[] = [];
  const fetchSummary = vi.fn((year: number, month: number, opts?: { refresh?: boolean }) =>
    new Promise<FakeSummary>((resolve, reject) => {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      pending.push({ key, refresh: opts?.refresh ?? false, resolve, reject });
    }));

  function take(key: string, refresh: boolean): PendingRequest {
    const index = pending.findIndex((request) => request.key === key && request.refresh === refresh);
    if (index < 0) throw new Error(`${key}${refresh ? " 새로고침" : ""} 조회가 아직 나가지 않았습니다`);
    return pending.splice(index, 1)[0];
  }

  return {
    fetchSummary,
    async resolve(key: string, { refresh = false } = {}) {
      const request = take(key, refresh);
      await act(async () => { request.resolve({ month: key }); });
    },
    async reject(key: string, message: string, { refresh = false } = {}) {
      const request = take(key, refresh);
      await act(async () => { request.reject(new Error(message)); });
    },
  };
}

function renderReport(fetches: ReturnType<typeof deferredFetches>) {
  return renderHook(() => useMonthlyReport(fetches.fetchSummary, "급여"));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  // 첫 달은 "오늘"에서 정해진다 — 날짜만 고정하고 타이머는 실제로 둔다.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 15));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useMonthlyReport — 달 전환 중의 경합", () => {
  it("첫 응답이 오기 전에는 요약도 CSV 허용도 없다", () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);

    expect(result.current.year).toBe(2026);
    expect(result.current.month).toBe(10);
    expect(result.current.summary).toBeNull();
    expect(result.current.loading).toBe(true);
    expect(result.current.ready).toBe(false);
  });

  it("달을 옮기면 응답이 오기 전에도 이전 달 요약을 내놓지 않는다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);
    await fetches.resolve("2026-10");
    expect(result.current.summary).toEqual({ month: "2026-10" });
    expect(result.current.ready).toBe(true);

    act(() => result.current.moveMonth(1));

    expect(result.current.month).toBe(11);
    expect(result.current.summary).toBeNull();
    expect(result.current.loading).toBe(true);
    expect(result.current.ready).toBe(false);
  });

  it("늦게 도착한 이전 달 응답이 지금 달 요약을 덮지 않는다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);

    // 10월 조회가 나간 채 11월로 넘어간다 — 11월이 먼저, 10월이 뒤늦게 도착한다.
    act(() => result.current.moveMonth(1));
    await fetches.resolve("2026-11");
    await fetches.resolve("2026-10");

    expect(result.current.month).toBe(11);
    expect(result.current.summary).toEqual({ month: "2026-11" });
    expect(result.current.ready).toBe(true);
  });

  it("달을 옮기기 전에 누른 새로고침의 늦은 응답도 버린다", async () => {
    // 예전에는 새로고침이 취소 함수를 버려 달 이동 cleanup이 그 요청을 막지 못했다.
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);
    await fetches.resolve("2026-10");

    act(() => result.current.refresh());
    act(() => result.current.moveMonth(1));
    await fetches.resolve("2026-11");
    await fetches.resolve("2026-10", { refresh: true });

    expect(result.current.month).toBe(11);
    expect(result.current.summary).toEqual({ month: "2026-11" });
    expect(result.current.loading).toBe(false);
    expect(fetches.fetchSummary).toHaveBeenCalledWith(2026, 10, { refresh: true });
  });

  it("같은 달 새로고침 중에는 표는 남기되 CSV는 막는다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);
    await fetches.resolve("2026-10");

    act(() => result.current.refresh());

    expect(result.current.summary).toEqual({ month: "2026-10" });
    expect(result.current.loading).toBe(true);
    expect(result.current.ready).toBe(false);

    await fetches.resolve("2026-10", { refresh: true });
    expect(result.current.ready).toBe(true);
  });
});

describe("useMonthlyReport — 불러오기 실패", () => {
  it("실패한 달에는 이전 달 요약을 남기지 않고 오류를 내놓는다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);
    await fetches.resolve("2026-10");

    act(() => result.current.moveMonth(1));
    await fetches.reject("2026-11", "admin-required");

    expect(result.current.month).toBe(11);
    expect(result.current.summary).toBeNull();
    expect(result.current.ready).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe(reportErrorMessage("admin-required"));
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(
      `급여 데이터를 불러오지 못했습니다: ${reportErrorMessage("admin-required")}`,
    );
  });

  it("다른 달로 옮기면 이전 달의 오류는 보이지 않는다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);
    await fetches.reject("2026-10", "boom");
    expect(result.current.error).toBe(reportErrorMessage("boom"));

    act(() => result.current.moveMonth(1));

    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it("같은 달 새로고침이 실패하면 남아 있던 표도 거둔다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);
    await fetches.resolve("2026-10");

    act(() => result.current.refresh());
    await fetches.reject("2026-10", "boom", { refresh: true });

    expect(result.current.summary).toBeNull();
    expect(result.current.error).toBe(reportErrorMessage("boom"));
    expect(result.current.ready).toBe(false);
  });

  it("다시 시도하는 동안 오류 안내는 남고, 성공하면 걷힌다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);
    await fetches.reject("2026-10", "boom");

    act(() => result.current.refresh());
    expect(result.current.error).toBe(reportErrorMessage("boom"));
    expect(result.current.loading).toBe(true);

    await fetches.resolve("2026-10", { refresh: true });
    expect(result.current.error).toBeNull();
    expect(result.current.summary).toEqual({ month: "2026-10" });
  });

  it("늦게 실패한 이전 달 요청은 오류도 안내도 남기지 않는다", async () => {
    const fetches = deferredFetches();
    const { result } = renderReport(fetches);

    act(() => result.current.moveMonth(1));
    await fetches.resolve("2026-11");
    await fetches.reject("2026-10", "boom");

    expect(result.current.error).toBeNull();
    expect(result.current.summary).toEqual({ month: "2026-11" });
    expect(toastError).not.toHaveBeenCalled();
  });

  it("화면을 떠난 뒤 도착한 실패는 안내하지 않는다", async () => {
    const fetches = deferredFetches();
    const { unmount } = renderReport(fetches);

    unmount();
    await fetches.reject("2026-10", "boom");

    expect(toastError).not.toHaveBeenCalled();
  });

  it("새로고침한 채 화면을 떠나면 늦게 실패한 새로고침도 안내하지 않는다", async () => {
    // 예전에는 이탈 cleanup이 첫 요청 번호만 지웠다 — 마지막 요청이 새로고침이면 그대로 살아남아
    // 자부담 화면으로 옮긴 뒤에 "급여 데이터를 불러오지 못했습니다"가 떴다.
    const fetches = deferredFetches();
    const { result, unmount } = renderReport(fetches);
    await fetches.resolve("2026-10");

    act(() => result.current.refresh());
    unmount();
    await fetches.reject("2026-10", "boom", { refresh: true });

    expect(toastError).not.toHaveBeenCalled();
  });
});
