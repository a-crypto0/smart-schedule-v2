// @vitest-environment jsdom
// src/features/calendar/components/useCalendarData.test.tsx
// 달력 데이터 구독의 **읽기 예산** 회귀 방지.
//
// 이 훅이 무엇을 구독하느냐가 Firestore 무료 한도를 태우는 지점이다. 예전에는
// 대상자를 고르기 전에도 월 전체를 구독했는데 달력은 그 상태에서 근무를 한 건도
// 그리지 않는다(`useCalendarViewModel`의 `filteredSchedules`) — 관리자 기준 한 번에
// ≈6,000건을 읽고 통째로 버렸다. 주거코치 근무도 레이어가 꺼져 있는데 항상 읽었다.
// 화면에 안 그리는 것을 다시 읽기 시작하면 여기서 실패한다.
import { act, render, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client } from "@/types";

const calls = vi.hoisted(() => ({
  schedules: [] as Array<string[] | null>,
  todos: [] as Array<string[] | null>,
  coachShifts: 0,
  workers: 0,
  monthlyUsage: 0,
  /** 이월 요약 응답 차례 — 비면 완결된 빈 응답. */
  monthlyUsageResponses: [] as Array<{ entries: unknown[]; pendingMonths: string[] }>,
}));

vi.mock("@/services/schedule.service", () => ({
  subscribeSchedulesByMonthForUser: (
    _y: number, _m: number, _u: unknown, scope: string[], cb: (rows: unknown[]) => void,
  ) => { calls.schedules.push(scope); cb([]); return () => {}; },
}));
vi.mock("@/services/todo.service", () => ({
  subscribeTodosByMonthForUser: (
    _y: number, _m: number, _u: unknown, scope: string[], cb: (rows: unknown[]) => void,
  ) => { calls.todos.push(scope); cb([]); return () => {}; },
}));
vi.mock("@/services/house-coach.service", () => ({
  subscribeHouseCoachShiftsByMonth: () => { calls.coachShifts += 1; return () => {}; },
  subscribeHouseCoachConfig: () => () => {},
}));
vi.mock("@/services/client.service", () => ({
  subscribeClientsForUser: (_u: unknown, cb: (rows: Client[]) => void) => { cb(CLIENTS); return () => {}; },
}));
vi.mock("@/services/worker-directory.service", () => ({
  subscribeWorkers: () => { calls.workers += 1; return () => {}; },
}));
vi.mock("@/services/holiday.service", () => ({
  subscribeCalendarHolidays: () => () => {},
  buildHolidaySet: () => new Set<string>(),
}));
vi.mock("@/services/pattern.service", () => ({ subscribeActivePatterns: () => () => {} }));
// 주거코치 대상자 검색은 서버 경계를 타므로 여기서는 호출 여부만 막아 둔다.
vi.mock("@/services/client-search.service", () => ({ searchClients: async () => [] }));
vi.mock("@/services/monthly-usage.service", () => ({
  fetchMonthlyUsage: async () => {
    calls.monthlyUsage += 1;
    return calls.monthlyUsageResponses.shift() ?? { entries: [], pendingMonths: [] };
  },
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("react-hot-toast", () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: toastError }),
}));

import { MONTHLY_USAGE_RETRY_MS, useCalendarData } from "@/features/calendar/components/useCalendarData";

const CLIENTS = [
  { id: "c1", name: "가", isActive: true, assignedStaffIds: ["staff-1", "worker-1"] },
  { id: "c2", name: "나", isActive: true, assignedStaffIds: [] },
] as Client[];

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"], isActive: true } as AppUser;
const STAFF = { uid: "staff-1", role: "staff", roles: ["staff"], isActive: true } as AppUser;
const WORKER = { uid: "worker-1", role: "worker", roles: ["worker"], isActive: true } as AppUser;
const COACH = { uid: "coach-1", role: "coach", roles: ["coach"], isActive: true } as AppUser;
const COACH_WORKER = { uid: "cw-1", role: "coach", roles: ["coach", "worker"], isActive: true } as AppUser;

function Harness({ user, selected, coachLayerOn }: {
  user: AppUser; selected: string[]; coachLayerOn: boolean;
}) {
  useCalendarData(user, 2026, 8, selected, false, coachLayerOn);
  return null;
}

function mount(user: AppUser, selected: string[], coachLayerOn = false) {
  render(<Harness user={user} selected={selected} coachLayerOn={coachLayerOn} />);
}

describe("useCalendarData 읽기 예산", () => {
  beforeEach(() => {
    calls.schedules = [];
    calls.todos = [];
    calls.coachShifts = 0;
    calls.workers = 0;
    calls.monthlyUsage = 0;
  });

  it("대상자를 고르기 전에는 근무·할일을 무스코프로 읽지 않는다", () => {
    mount(ADMIN, []);
    // null은 "센터 전체 조회"다 — 절대 나오면 안 된다.
    expect(calls.schedules).not.toContain(null);
    expect(calls.todos).not.toContain(null);
    // 빈 스코프는 구독 헬퍼가 쿼리 없이 []를 콜백한다(읽기 0).
    expect(calls.schedules.every((scope) => scope?.length === 0)).toBe(true);
  });

  it("사회복지사도 같다 — 담당 전체를 미리 당겨오지 않는다", () => {
    mount(STAFF, []);
    expect(calls.schedules.every((scope) => scope?.length === 0)).toBe(true);
  });

  it("고른 대상자만 구독한다", () => {
    mount(ADMIN, ["c2"]);
    expect(calls.schedules.at(-1)).toEqual(["c2"]);
    expect(calls.todos.at(-1)).toEqual(["c2"]);
  });

  it("지원인력은 선택 UI가 없으므로 담당 대상자 스코프를 그대로 넘긴다", () => {
    // 근무 자체는 서버 집계 캐시(/api/schedules/mine)로 받지만, 할일은 이 스코프로 조회하고
    // rules 통과 범위도 이 값이다 — 비어 있으면 지원인력 화면이 통째로 빈다.
    mount(WORKER, []);
    expect(calls.schedules.at(-1)).toEqual(["c1"]);
    expect(calls.todos.at(-1)).toEqual(["c1"]);
  });

  it("주거코치 근무는 레이어를 켰을 때만 읽는다", () => {
    mount(ADMIN, ["c1"], false);
    expect(calls.coachShifts).toBe(0);
  });

  it("레이어를 켜면 주거코치 근무를 읽는다", () => {
    mount(ADMIN, ["c1"], true);
    expect(calls.coachShifts).toBe(1);
  });
});

describe("useCalendarData 이월 이력 — 서버와 같은 술어로만 요청한다(A3-003)", () => {
  beforeEach(() => {
    calls.monthlyUsage = 0;
    toastError.mockReset();
    sessionStorage.clear();
  });

  // 현황 패널을 연 상태(loadHistorical = true).
  const open = (user: AppUser) => renderHook(() => useCalendarData(user, 2026, 11, [], true, false));

  it.each<[string, AppUser]>([
    ["지원인력", WORKER],
    ["주거코치", COACH],
    ["주거코치+지원인력", COACH_WORKER],
  ])("%s는 현황을 열어도 요청하지 않는다 — 403 토스트 없이, 이력 없음으로 표시", async (_label, user) => {
    const { result } = open(user);
    await act(async () => {});
    expect(calls.monthlyUsage).toBe(0);
    expect(toastError).not.toHaveBeenCalled();
    expect(result.current.historicalUnavailable).toBe(true);
    expect(result.current.historicalLoading).toBe(false);
    expect(result.current.historicalLoadFailed).toBe(false);
  });

  it("사회복지사는 현황을 열면 요청한다", async () => {
    const { result } = open(STAFF);
    await act(async () => {});
    expect(calls.monthlyUsage).toBe(1);
    expect(result.current.historicalUnavailable).toBe(false);
    expect(result.current.historicalLoading).toBe(false);
  });
});

describe("useCalendarData 이월 이력 — 서버가 아직 계산 중이면(A3-004) 부분 결과를 쓰지 않는다", () => {
  const MARCH_USAGE = { month: "2026-03", clientId: "c1", service: "활동지원", hours: 10, bonusHours: 0, count: 2 };

  beforeEach(() => {
    calls.monthlyUsage = 0;
    calls.monthlyUsageResponses = [];
    toastError.mockReset();
    sessionStorage.clear();
    vi.useFakeTimers();
    return () => vi.useRealTimers();
  });

  const open = () => renderHook(() => useCalendarData(STAFF, 2026, 11, [], true, false));

  it("pendingMonths가 있으면 이력을 비운 채 '계산 중'으로 두고, 잠시 뒤 다시 물어 다 받으면 그때 쓴다", async () => {
    calls.monthlyUsageResponses = [
      { entries: [MARCH_USAGE], pendingMonths: ["2026-05", "2026-06", "2026-07"] },
      { entries: [MARCH_USAGE], pendingMonths: ["2026-07"] },
      { entries: [MARCH_USAGE], pendingMonths: [] },
    ];
    const { result } = open();
    await act(async () => {});

    // 부분 결과(3월만)를 이력으로 쓰면 5~7월 사용이 0으로 잡혀 이월이 부푼다 — 쓰지 않는다.
    expect(result.current.historicalSchedules).toEqual([]);
    expect(result.current.historicalLoading).toBe(true);
    expect(result.current.historicalPending).toBe(true);
    expect(result.current.historicalLoadFailed).toBe(false);
    expect(Object.keys(sessionStorage)).toEqual([]);

    await act(async () => { await vi.advanceTimersByTimeAsync(MONTHLY_USAGE_RETRY_MS); });
    expect(calls.monthlyUsage).toBe(2);
    expect(result.current.historicalSchedules).toEqual([]);

    await act(async () => { await vi.advanceTimersByTimeAsync(MONTHLY_USAGE_RETRY_MS); });
    expect(calls.monthlyUsage).toBe(3);
    expect(result.current.historicalLoading).toBe(false);
    expect(result.current.historicalPending).toBe(false);
    expect(result.current.historicalSchedules.length).toBeGreaterThan(0);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("남은 달이 줄지 않으면(캐시 쓰기 실패 등) 같은 달을 되풀이해 읽지 않고 실패로 끝낸다", async () => {
    calls.monthlyUsageResponses = [
      { entries: [], pendingMonths: ["2026-05", "2026-06"] },
      { entries: [], pendingMonths: ["2026-05", "2026-06"] },
      { entries: [], pendingMonths: ["2026-05", "2026-06"] },
    ];
    const { result } = open();
    await act(async () => {});
    await act(async () => { await vi.advanceTimersByTimeAsync(MONTHLY_USAGE_RETRY_MS * 5); });

    expect(calls.monthlyUsage).toBe(2);
    expect(result.current.historicalLoadFailed).toBe(true);
    expect(result.current.historicalLoading).toBe(false);
    expect(toastError).toHaveBeenCalledTimes(1);
  });
});
