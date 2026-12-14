// src/features/dashboard/useDashboardOverview.test.tsx
// @vitest-environment jsdom
// 홈 역할 행렬 — 어떤 역할 조합도 로딩에서 멈추지 않고, 그리지 않는 데이터는 읽지 않는다.
//
// - 구독이 거부·실패해도 로딩을 푼다(A6-004: 주거코치+지원인력 겸직의 근무 구독이 rules에 거부되면
//   오류 토스트만 뜨고 홈이 스켈레톤에서 끝나지 않았다).
// - 주거코치 전용은 대상자·근무·할일을 읽을 수 없는 역할이라 오늘 내 주거코치 근무만 읽는다(A6-005).
// - 겸직은 역할마다 자기 카드 — 주거코치 역할이 있으면 코치 근무를 읽고, 지원인력이고 관리자·사회복지사가 아니면 '다음 근무'(설계 D9-03).
// - 근무의 인력 이름은 현재 이름 먼저(설계 D3-04) — 관리자·사회복지사는 인력 디렉터리(관리자 홈은 이것 때문에 +1읽기), 지원인력은 본인 이름.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client, HouseCoachShift, Schedule } from "@/types";

type Sub = (...args: unknown[]) => () => void;

const mocks = vi.hoisted(() => ({
  user: null as AppUser | null,
  clients: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  schedules: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  todos: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  workers: vi.fn() as unknown as Sub & ReturnType<typeof vi.fn>,
  coachShifts: vi.fn(),
  holidays: vi.fn(),
  monthlyUsage: vi.fn(),
  unitPrices: vi.fn(),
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

vi.mock("@/services/holiday.service", () => ({
  subscribeCalendarHolidays: (...args: unknown[]) => mocks.holidays(...args),
  buildHolidaySet: (list: { date: string }[]) => new Set(list.map((h) => h.date)),
}));
vi.mock("@/services/monthly-usage.service", () => ({
  fetchMonthlyUsage: (...args: unknown[]) => mocks.monthlyUsage(...args),
}));
vi.mock("@/services/unit-price.service", () => ({
  subscribeSharedUnitPricesByYear: (...args: unknown[]) => mocks.unitPrices(...args),
}));

import { historicalCacheKey } from "@/domain/access/permissions";
import { writeHistoricalScheduleCache } from "@/utils/scheduleHistoryCache";
import { pickTodayCoachShifts, useDashboardOverview } from "./useDashboardOverview";

/** 사회복지사 홈의 오늘 기준 잔액이 쓰는 구독(공휴일·지난 달 사용량·단가표)의 기본 — 빈 값을 바로 준다. */
function deliverBalanceDefaults() {
  mocks.holidays.mockImplementation((...args: unknown[]) => { (args[2] as (rows: unknown[]) => void)([]); return () => {}; });
  mocks.monthlyUsage.mockResolvedValue({ entries: [], pendingMonths: [] });
  mocks.unitPrices.mockImplementation(() => () => {});
}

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
    deliverBalanceDefaults();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it("근무 구독이 거부되면 로딩을 풀고 실패를 알린다 — 스켈레톤에서 멈추지 않는다(A6-004)", async () => {
    mocks.user = COACH_WORKER;
    // rules가 쿼리를 거부한 상황: 스냅샷 없이 오류 콜백만 온다.
    mocks.schedules.mockImplementation((...args: unknown[]) => {
      (args[5] as ((error: unknown) => void) | undefined)?.(new Error("permission-denied"));
      return () => {};
    });
    const { result } = renderHook(() => useDashboardOverview());
    await act(async () => {}); // 겸직이라 주거코치 근무도 받는다
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadFailed).toBe(true);
  });

  it("할일·대상자 구독이 거부돼도 같다", async () => {
    mocks.user = COACH_WORKER;
    const deny = (index: number) => (...args: unknown[]) => {
      (args[index] as ((error: unknown) => void) | undefined)?.(new Error("permission-denied"));
      return () => {};
    };
    mocks.todos.mockImplementation(deny(5));
    mocks.clients.mockImplementation(deny(2));
    const { result } = renderHook(() => useDashboardOverview());
    await act(async () => {});
    expect(result.current.isLoading).toBe(false);
    expect(result.current.loadFailed).toBe(true);
  });

  it("주거코치+지원인력 겸직은 근무를 본인 계정(user)으로 구독하고, 코치 근무도 읽고 '다음 근무'도 보인다(설계 D9-03)", async () => {
    mocks.user = COACH_WORKER;
    vi.useFakeTimers({ now: new Date("2026-11-09T07:00:00"), toFake: ["Date"] });
    mocks.coachShifts.mockResolvedValue([shift({ id: "mine", coachId: "cw-1" })]);
    const { result } = renderHook(() => useDashboardOverview());
    vi.useRealTimers();
    expect(result.current.isLoading).toBe(true);
    await act(async () => {});
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isCoachOnly).toBe(false);
    expect(result.current.showsCoachShifts).toBe(true);
    expect(result.current.showsNextShift).toBe(true);
    expect(mocks.schedules).toHaveBeenCalledWith(expect.any(String), expect.any(String), COACH_WORKER, expect.any(Array), expect.any(Function), expect.any(Function));
    expect(mocks.coachShifts).toHaveBeenCalledWith(["cw-1"], "2026-11-08", "2026-11-09");
    expect(result.current.todayCoachShifts.map((row) => row.id)).toEqual(["mine"]);
  });

  it.each<[string, string[], boolean, boolean]>([
    ["관리자+주거코치", ["admin", "coach"], true, false],
    ["사회복지사+주거코치", ["staff", "coach"], true, false],
    ["사회복지사+지원인력", ["staff", "worker"], false, false],
    ["지원인력 전용", ["worker"], false, true],
    ["사회복지사 전용", ["staff"], false, false],
  ])("%s — 코치 근무 읽기 %s · 다음 근무 %s (설계 D9-03)", async (_label, roles, readsCoach, nextShift) => {
    mocks.user = { uid: "u-1", name: "사용자", role: roles[0], roles, isActive: true } as AppUser;
    const { result } = renderHook(() => useDashboardOverview());
    await act(async () => {});
    expect(result.current.isLoading).toBe(false);
    expect(result.current.showsCoachShifts).toBe(readsCoach);
    expect(result.current.showsNextShift).toBe(nextShift);
    if (readsCoach) expect(mocks.coachShifts).toHaveBeenCalledTimes(1);
    else expect(mocks.coachShifts).not.toHaveBeenCalled();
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

describe("useDashboardOverview — 인력 이름은 현재 이름 먼저(설계 D3-04)", () => {
  const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as AppUser;
  const WORKER = { uid: "w1", name: "김새이름", role: "worker", roles: ["worker"], isActive: true } as AppUser;
  const CLIENT = { id: "c1", name: "대상자", isActive: true, assignedStaffIds: ["w1"] } as Client;
  const todayRow = (date: string) => ({
    id: "s1", clientId: "c1", clientName: "대상자", workerId: "w1", workerName: "김옛이름", service: "활동지원",
    date, startTime: "09:00", endTime: "12:00", hours: 3, bonusHours: 0,
  } as Schedule);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: new Date("2026-11-09T07:00:00"), toFake: ["Date"] });
    mocks.clients.mockImplementation((...args: unknown[]) => { (args[1] as (rows: Client[]) => void)([CLIENT]); return () => {}; });
    mocks.schedules.mockImplementation((...args: unknown[]) => {
      (args[4] as (rows: Schedule[]) => void)([todayRow("2026-11-09")]);
      return () => {};
    });
    mocks.todos.mockImplementation(deliverEmpty(4));
    mocks.workers.mockImplementation((...args: unknown[]) => {
      (args[0] as (rows: unknown[]) => void)([{ id: "w1", name: "김새이름", role: "worker", roles: ["worker"], isActive: true }]);
      return () => {};
    });
    deliverBalanceDefaults();
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("관리자 홈은 인력 디렉터리 1건을 구독하고(users 폴백 없음) 오늘 근무에 현재 이름을 보인다", () => {
    mocks.user = ADMIN;
    const { result } = renderHook(() => useDashboardOverview());
    expect(mocks.workers).toHaveBeenCalledTimes(1);
    expect(mocks.workers.mock.calls[0]).toHaveLength(1);
    expect(result.current.todaySchedules.map((row) => row.workerName)).toEqual(["김새이름"]);
  });

  it("지원인력은 디렉터리를 구독하지 않고 본인 근무를 본인 이름으로 보인다", () => {
    mocks.user = WORKER;
    const { result } = renderHook(() => useDashboardOverview());
    expect(mocks.workers).not.toHaveBeenCalled();
    expect(result.current.todaySchedules.map((row) => row.workerName)).toEqual(["김새이름"]);
  });
});

describe("useDashboardOverview — 사회복지사 홈 오늘 기준 잔액(설계 D6-11)", () => {
  const STAFF = { uid: "st-1", name: "사회복지사", role: "staff", roles: ["staff"], isActive: true } as AppUser;
  const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as AppUser;
  const CLIENT = {
    id: "c1", name: "대상자", isActive: true, assignedStaffIds: ["st-1"], serviceLimits: { 활동지원: 100 },
  } as unknown as Client;
  const row = (id: string, date: string, hours: number) => ({
    id, clientId: "c1", clientName: "대상자", workerId: "w1", workerName: "인력", service: "활동지원",
    date, startTime: "09:00", endTime: "18:00", hours, bonusHours: 0,
  } as Schedule);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: new Date("2026-12-14T07:00:00"), toFake: ["Date"] });
    mocks.clients.mockImplementation((...args: unknown[]) => { (args[1] as (rows: Client[]) => void)([CLIENT]); return () => {}; });
    mocks.schedules.mockImplementation((...args: unknown[]) => {
      (args[4] as (rows: Schedule[]) => void)([row("past", "2026-12-03", 3), row("today", "2026-12-14", 5)]);
      return () => {};
    });
    mocks.todos.mockImplementation(deliverEmpty(4));
    mocks.workers.mockImplementation(() => () => {});
    deliverBalanceDefaults();
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    sessionStorage.clear();
  });

  it("근무를 1일부터 받아(같은 대상자-월 캐시) 어제까지 쓴 것만 뺀 잔액을 카드 숫자에 싣는다", async () => {
    mocks.user = STAFF;
    const { result } = renderHook(() => useDashboardOverview());
    await act(async () => {});
    expect(mocks.schedules.mock.calls[0].slice(0, 2)).toEqual(["2026-12-01", "2026-12-21"]);
    expect(mocks.monthlyUsage).toHaveBeenCalledWith(2026, { throughMonth: 12 });
    expect(result.current.clientStats.c1.balances?.rows).toEqual([
      { key: "활동지원", label: "활동지원", unit: "h", assigned: 100, usedThroughYesterday: 3, remaining: 97 },
    ]);
    // 1일부터 받아도 오늘·이번 주 숫자는 그대로다.
    expect(result.current.clientStats.c1).toMatchObject({ todayHours: 5, upcomingCount: 1 });
    // 요양급여 한도가 있는 대상자가 없으면 단가표를 구독하지 않는다.
    expect(mocks.unitPrices).not.toHaveBeenCalled();
  });

  it("근무표가 이미 받아 둔 지난 달 사용량(같은 탭 저장 키)이면 다시 요청하지 않는다", async () => {
    mocks.user = STAFF;
    writeHistoricalScheduleCache(sessionStorage, historicalCacheKey(STAFF, 2026, 12), []);
    const { result } = renderHook(() => useDashboardOverview());
    await act(async () => {});
    expect(mocks.monthlyUsage).not.toHaveBeenCalled();
    expect(result.current.clientStats.c1.balances?.rows[0].remaining).toBe(97);
  });

  it("관리자 홈에는 두지 않는다 — 오늘부터만 받고 지난 달 사용량·공휴일을 읽지 않는다", async () => {
    mocks.user = ADMIN;
    const { result } = renderHook(() => useDashboardOverview());
    await act(async () => {});
    expect(mocks.schedules.mock.calls[0][0]).toBe("2026-12-14");
    expect(mocks.monthlyUsage).not.toHaveBeenCalled();
    expect(mocks.holidays).not.toHaveBeenCalled();
    expect(result.current.clientStats.c1?.balances).toBeUndefined();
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
