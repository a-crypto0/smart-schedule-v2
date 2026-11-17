// @vitest-environment jsdom
// src/features/dashboard/useDashboardOverview.test.tsx
// 홈 역할 행렬 — 어떤 역할 조합도 로딩에서 멈추지 않고, 그리지 않는 데이터는 읽지 않는다.
//
// - 구독이 거부·실패해도 로딩을 푼다(A6-004: 주거코치+지원인력 겸직의 근무 구독이 rules에 거부되면
//   오류 토스트만 뜨고 홈이 스켈레톤에서 끝나지 않았다).
// - 주거코치 전용은 대상자·근무·할일을 읽을 수 없는 역할이라 오늘 내 주거코치 근무만 읽는다(A6-005).
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, HouseCoachShift } from "@/types";

type Sub = (...args: unknown[]) => () => void;

const mocks = vi.hoisted(() => ({
  user: null as AppUser | null,
  clients: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  schedules: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  todos: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  workers: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  coachShifts: vi.fn(),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: mocks.user, isAdmin: () => false }),
}));
vi.mock("@/services/client.service", () => ({
  subscribeDashboardClientsForUser: (...args: unknown[]) => mocks.clients(...args),
}));
vi.mock("@/services/worker-directory.service", () => ({
  subscribeWorkers: (...args: unknown[]) => mocks.workers(...args),
}));
vi.mock("@/services/schedule.service", () => ({
  subscribeSchedulesByDateRangeForUser: (...args: unknown[]) => mocks.schedules(...args),
}));
vi.mock("@/services/todo.service", () => ({
  subscribeTodosByDateRangeForUser: (...args: unknown[]) => mocks.todos(...args),
}));
vi.mock("@/services/house-coach.service", () => ({
  fetchHouseCoachShiftsForCoaches: (...args: unknown[]) => mocks.coachShifts(...args),
}));

import { pickTodayCoachShifts, useDashboardOverview } from "./useDashboardOverview";

const COACH = { uid: "coach-1", name: "코치", role: "coach", roles: ["coach"], isActive: true } as AppUser;
const COACH_WORKER = { uid: "cw-1", name: "겸직", role: "coach", roles: ["coach", "worker"], isActive: true } as AppUser;

function shift(over: Partial<HouseCoachShift>): HouseCoachShift {
  return {
    id: "h1", coachId: "coach-1", coachName: "코치", date: "2026-11-09", dayType: "work",
    startTime: "09:00", endTime: "18:00", isOvernightEnd: false, note: "",
    createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

/** 첫 스냅샷을 바로 주는 구독(정상). 콜백 위치: clients=1, schedules·todos=4. */
function deliverEmpty(index: number): Sub {
  return (...args: unknown[]) => {
    (args[index] as (rows: unknown[]) => void)([]);
    return () => {};
  };
}

describe("useDashboardOverview — 역할 행렬", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.clients.mockImplementation(deliverEmpty(1));
    mocks.schedules.mockImplementation(deliverEmpty(4));
    mocks.todos.mockImplementation(deliverEmpty(4));
    mocks.workers.mockImplementation(() => () => {});
    mocks.coachShifts.mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("근무 구독이 거부되면 로딩을 풀고 실패를 알린다 — 스켈레톤에서 멈추지 않는다(A6-004)", () => {
    mocks.user = COACH_WORKER;
    // rules가 쿼리를 거부한 상황: 스냅샷 없이 오류 콜백만 온다.
    mocks.schedules.mockImplementation((...args: unknown[]) => {
      (args[5] as ((error: unknown) => void) | undefined)?.(new Error("permission-denied"));
      return () => {};
    });
    const { result } = renderHook(() => useDashboardOverview());
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadFailed).toBe(true);
  });

  it("할일·대상자 구독이 거부돼도 같다", () => {
    mocks.user = COACH_WORKER;
    const deny = (index: number) => (...args: unknown[]) => {
      (args[index] as ((error: unknown) => void) | undefined)?.(new Error("permission-denied"));
      return () => {};
    };
    mocks.todos.mockImplementation(deny(5));
    mocks.clients.mockImplementation(deny(2));
    const { result } = renderHook(() => useDashboardOverview());
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadFailed).toBe(true);
  });

  it("주거코치+지원인력 겸직은 근무를 본인 계정(user)으로 구독하고 코치 근무는 읽지 않는다", () => {
    mocks.user = COACH_WORKER;
    const { result } = renderHook(() => useDashboardOverview());
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isCoachOnly).toBe(false);
    expect(mocks.schedules).toHaveBeenCalledWith(expect.any(String), expect.any(String), COACH_WORKER, expect.any(Array), expect.any(Function), expect.any(Function));
    expect(mocks.coachShifts).not.toHaveBeenCalled();
  });

  it("주거코치 전용은 오늘(+ 어제 시작한 밤 근무) 내 주거코치 근무를 한 번 읽어 보인다(A6-005)", async () => {
    mocks.user = COACH;
    vi.useFakeTimers({ now: new Date("2026-11-09T07:00:00"), toFake: ["Date"] });
    mocks.coachShifts.mockResolvedValue([
      shift({ id: "today", date: "2026-11-09", startTime: "20:00", endTime: "09:00", isOvernightEnd: true }),
      shift({ id: "last-night", date: "2026-11-08", startTime: "20:00", endTime: "09:00", isOvernightEnd: true }),
      shift({ id: "yesterday-day", date: "2026-11-08", startTime: "09:00", endTime: "18:00" }),
    ]);
    const { result } = renderHook(() => useDashboardOverview());
    vi.useRealTimers();
    expect(result.current.isLoading).toBe(true); // 코치 근무를 받기 전에는 빈 상태를 보이지 않는다
    await act(async () => {});

    expect(mocks.coachShifts).toHaveBeenCalledTimes(1);
    expect(mocks.coachShifts).toHaveBeenCalledWith(["coach-1"], "2026-11-08", "2026-11-09");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isCoachOnly).toBe(true);
    expect(result.current.todayCoachShifts.map((row) => row.id)).toEqual(["last-night", "today"]);
  });

  it("주거코치 근무를 못 읽어도 로딩을 풀고 실패를 알린다", async () => {
    mocks.user = COACH;
    mocks.coachShifts.mockRejectedValue(new Error("unavailable"));
    const { result } = renderHook(() => useDashboardOverview());
    await act(async () => {});
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadFailed).toBe(true);
  });
});

describe("pickTodayCoachShifts", () => {
  it("어제 시작한 근무는 익일 종료 근무만 남기고, 주휴·연차 같은 표시는 오늘 것만 남긴다", () => {
    const rows = pickTodayCoachShifts([
      shift({ id: "a", date: "2026-11-08", dayType: "weeklyRest", startTime: "00:00", endTime: "00:00", isOvernightEnd: true }),
      shift({ id: "b", date: "2026-11-09", dayType: "annualLeave", startTime: "00:00", endTime: "00:00" }),
      shift({ id: "c", date: "2026-11-09", startTime: "09:00", endTime: "18:00" }),
    ], "2026-11-09");
    expect(rows.map((row) => row.id)).toEqual(["b", "c"]);
  });
});
