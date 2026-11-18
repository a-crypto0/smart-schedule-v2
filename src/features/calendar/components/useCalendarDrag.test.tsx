// @vitest-environment jsdom
// src/features/calendar/components/useCalendarDrag.test.tsx
// 달력 끌기의 돌봄코치 연간 한도 — 복사는 새 근무라 연간 누계를 늘리므로 검사하고, 이동은 같은 근무를
// 옮길 뿐이라 검사하지 않는다(B1-006). 판정은 근무 창·지난달 복사·서버와 같은 정본(`findCareCoachAnnualOverflow`)이다.
import { act, renderHook } from "@testing-library/react";
import type { DragEndEvent } from "@dnd-kit/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { AppUser, Client, Schedule, Worker } from "@/types";

const mocks = vi.hoisted(() => ({ notify: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("@/services/schedule.service", () => ({ createLiveScheduleEditorApi: () => ({}) }));
vi.mock("@/services/todo.service", () => ({ saveTodo: vi.fn() }));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachShift: vi.fn() }));

import { useCalendarDrag } from "./useCalendarDrag";

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"], isActive: true } as AppUser;
const client: Client = { id: "c1", name: "대상자", assignedStaffIds: ["w1"], isActive: true, createdAt: "" };
const workers: Worker[] = [{ id: "w1", name: "인력", role: "worker", isActive: true, createdAt: "" }];

/** 돌봄코치 09:00~13:00(raw 4h → 휴게 30분 → 3.5h). */
function careCoach(id: string, date: string, extra: Partial<Schedule> = {}): Schedule {
  return {
    id, date, clientId: "c1", clientName: "대상자", service: "돌봄코치", workerId: "w1", workerName: "인력",
    startTime: "09:00", endTime: "13:00", hours: 3.5, note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    ...extra,
  };
}

function setup(options: { copy: boolean; limit?: number; annual: Schedule[] }) {
  const api: ScheduleEditorApi = {
    saveSchedule: vi.fn().mockResolvedValue(undefined),
    saveSchedules: vi.fn().mockResolvedValue(undefined),
    deleteSchedule: vi.fn().mockResolvedValue(undefined),
    fetchSchedulesForMutationScope: vi.fn().mockResolvedValue([]),
    fetchCareCoachAnnualSchedules: vi.fn().mockResolvedValue(options.annual),
  };
  const { result } = renderHook(() => useCalendarDrag({
    user: ADMIN, canWriteSelectedClient: true, canEditCoach: true, copyMode: options.copy,
    holidaySet: new Set(), clients: [{ ...client, 돌봄코치AnnualLimit: options.limit }], workers, editorApi: api,
  }));
  return { api, drag: result.current.handleDragEnd };
}

function dragEvent(item: Schedule, targetDate: string): DragEndEvent {
  return {
    active: { data: { current: { type: "schedule", item, sourceDate: item.date } } },
    over: { data: { current: { date: targetDate } } },
  } as unknown as DragEndEvent;
}

beforeEach(() => {
  mocks.notify.mockClear();
  mocks.notify.error.mockClear();
});

describe("useCalendarDrag — 돌봄코치 연간 한도 (B1-006)", () => {
  it("복사가 한도를 넘으면 막는다 — 미설정 대상자는 240시간", async () => {
    const { api, drag } = setup({ copy: true, annual: [careCoach("used", "2026-02-02", { hours: 238 })] });

    await act(() => drag(dragEvent(careCoach("s1", "2026-03-02"), "2026-03-03")));

    // 근무 창과 같은 문구다 — 예전 끌기는 "연간 한도 240h를 초과합니다."로 단위·남은 시간이 달랐다(A5-052).
    expect(mocks.notify.error).toHaveBeenCalledWith("연간 한도 240시간을 초과합니다. (남은 시간 2.0시간)");
    expect(api.fetchCareCoachAnnualSchedules).toHaveBeenCalledWith(2026, "c1");
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("복사가 한도 안이면 새 근무로 저장한다", async () => {
    const { api, drag } = setup({ copy: true, limit: 10, annual: [careCoach("used", "2026-02-02", { hours: 6.5 })] });

    await act(() => drag(dragEvent(careCoach("s1", "2026-03-02"), "2026-03-03")));

    expect(api.saveSchedule).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.saveSchedule).mock.calls[0][1]).toBeUndefined();
  });

  it("이동은 같은 근무라 연간 누계가 늘지 않는다 — 조회도 검사도 하지 않는다", async () => {
    const { api, drag } = setup({ copy: false, limit: 1, annual: [careCoach("used", "2026-02-02", { hours: 238 })] });

    await act(() => drag(dragEvent(careCoach("s1", "2026-03-02"), "2026-03-03")));

    expect(api.fetchCareCoachAnnualSchedules).not.toHaveBeenCalled();
    expect(api.saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-03-03" }), "s1");
  });

  it("연말 야간 근무 복사는 그 해 귀속분만 그 해 한도에 더한다(서버 판정과 같다)", async () => {
    // 12/31 22:00~06:00(7.5h)로 복사 — 그 해 귀속 1.88h ≤ 잔여 3h라 서버는 받는다. 예전에는 7.5h 전체로 막았다.
    const night = careCoach("s1", "2026-12-30", { startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 7.5 });
    const { api, drag } = setup({ copy: true, annual: [careCoach("used", "2026-02-02", { hours: 237 })] });

    await act(() => drag(dragEvent(night, "2026-12-31")));

    expect(mocks.notify.error).not.toHaveBeenCalled();
    expect(api.saveSchedule).toHaveBeenCalledTimes(1);
  });
});
