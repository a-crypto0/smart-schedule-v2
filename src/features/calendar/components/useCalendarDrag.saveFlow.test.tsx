// @vitest-environment jsdom
// src/features/calendar/components/useCalendarDrag.saveFlow.test.tsx
// 달력 끌기로 근무를 옮기거나 복사할 때의 저장 흐름 — 검증 조회 범위, 겹침·일일 한도 판정, 2인 표시, 보내는 값, 토스트.
// 판정을 근무 창과 같은 함수(validateScheduleSave)로 바꾸기 **전에** 써서 옛 코드에서 통과시킨 특성 테스트다(A5-052).
import { act, renderHook } from "@testing-library/react";
import type { DragEndEvent } from "@dnd-kit/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { AppUser, Client, Schedule } from "@/types";

const mocks = vi.hoisted(() => ({ notify: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("@/services/schedule.service", () => ({ createLiveScheduleEditorApi: () => ({}) }));
vi.mock("@/services/todo.service", () => ({ saveTodo: vi.fn() }));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachShift: vi.fn() }));

import { useCalendarDrag } from "./useCalendarDrag";

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"], isActive: true } as AppUser;
const clients: Client[] = [
  { id: "c1", name: "대상자 1", assignedStaffIds: ["w1", "w2"], isActive: true, createdAt: "" },
  { id: "c2", name: "대상자 2", assignedStaffIds: ["w1", "w2"], isActive: true, createdAt: "" },
];

function shift(id: string, date: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date, clientId: "c1", clientName: "대상자 1", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "메모", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    ...over,
  };
}

function setup(options: { copy: boolean; validation?: Schedule[]; canWrite?: boolean }) {
  const api: ScheduleEditorApi = {
    saveSchedule: vi.fn().mockResolvedValue(undefined),
    saveSchedules: vi.fn().mockResolvedValue(undefined),
    deleteSchedule: vi.fn().mockResolvedValue(undefined),
    fetchSchedulesForMutationScope: vi.fn().mockResolvedValue(options.validation ?? []),
    fetchCareCoachAnnualSchedules: vi.fn().mockResolvedValue([]),
  };
  const { result } = renderHook(() => useCalendarDrag({
    user: ADMIN, canWriteSelectedClient: options.canWrite ?? true, canEditCoach: true, copyMode: options.copy,
    holidaySet: new Set(), clients, editorApi: api,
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
  mocks.notify.success.mockClear();
  mocks.notify.error.mockClear();
});

describe("끌기 저장 — 보내는 것", () => {
  it("이동: 도착 날짜의 대상자·근무자 축을 읽고 쓰기 계약 필드만 같은 id로 보낸다", async () => {
    const { api, drag } = setup({ copy: false });

    await act(() => drag(dragEvent(shift("s1", "2026-08-10"), "2026-08-12")));

    expect(api.fetchSchedulesForMutationScope).toHaveBeenCalledWith({ date: "2026-08-12", clientId: "c1", workerIds: ["w1"] });
    expect(vi.mocked(api.saveSchedule).mock.calls).toEqual([[
      {
        date: "2026-08-12", clientId: "c1", service: "활동지원", workerId: "w1",
        startTime: "09:00", endTime: "12:00", note: "메모",
      },
      "s1",
    ]]);
    expect(mocks.notify.success).toHaveBeenCalledWith("이동됐습니다.");
  });

  it("복사: 새 근무로 보낸다(id 없음)", async () => {
    const { api, drag } = setup({ copy: true });

    await act(() => drag(dragEvent(shift("s1", "2026-08-10", { isOvernightEnd: true, endTime: "02:00" }), "2026-08-12")));

    expect(vi.mocked(api.saveSchedule).mock.calls).toEqual([[
      expect.objectContaining({ date: "2026-08-12", isOvernightEnd: true }),
      undefined,
    ]]);
    expect(mocks.notify.success).toHaveBeenCalledWith("복사됐습니다.");
  });

  it("2인 동시 지원 표시는 이동에서만 따라가고, 둘 다 짝을 확인하라고 알린다", async () => {
    const paired = shift("s1", "2026-08-10", { pairSupport: true });

    const moved = setup({ copy: false });
    await act(() => moved.drag(dragEvent(paired, "2026-08-12")));
    expect(vi.mocked(moved.api.saveSchedule).mock.calls[0][0]).toMatchObject({ pairSupport: true });
    expect(mocks.notify).toHaveBeenCalledWith("2인 동시 지원 근무 1건만 옮겼습니다. 함께 지원하던 근무도 확인하세요.", { icon: "⚠️" });

    const copied = setup({ copy: true });
    await act(() => copied.drag(dragEvent(paired, "2026-08-12")));
    expect(vi.mocked(copied.api.saveSchedule).mock.calls[0][0]).not.toHaveProperty("pairSupport");
    expect(mocks.notify).toHaveBeenCalledWith("2인 동시 지원 표시는 복사하지 않았습니다. 필요하면 근무 창에서 다시 체크하세요.", { icon: "⚠️" });
  });

  it("같은 날짜에 놓거나 쓰기 권한이 없으면 아무것도 하지 않는다", async () => {
    const same = setup({ copy: false });
    await act(() => same.drag(dragEvent(shift("s1", "2026-08-10"), "2026-08-10")));
    expect(same.api.fetchSchedulesForMutationScope).not.toHaveBeenCalled();

    const readOnly = setup({ copy: false, canWrite: false });
    await act(() => readOnly.drag(dragEvent(shift("s1", "2026-08-10"), "2026-08-12")));
    expect(readOnly.api.fetchSchedulesForMutationScope).not.toHaveBeenCalled();
    expect(readOnly.api.saveSchedule).not.toHaveBeenCalled();
  });
});

describe("끌기 저장 — 막는 것과 경고", () => {
  it("도착 날짜에 같은 근무자의 겹치는 근무가 있으면 막는다", async () => {
    const busy = shift("x1", "2026-08-12", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
    const { api, drag } = setup({ copy: false, validation: [busy] });

    await act(() => drag(dragEvent(shift("s1", "2026-08-10"), "2026-08-12")));

    expect(mocks.notify.error).toHaveBeenCalledWith("지원인력이 10:00~13:00에 이미 배정되어 있습니다.");
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("도착 날짜에 같은 대상자의 겹치는 근무가 있으면 막는다", async () => {
    const other = shift("x1", "2026-08-12", { workerId: "w2", workerName: "인력 2" });
    const { api, drag } = setup({ copy: true, validation: [other] });

    await act(() => drag(dragEvent(shift("s1", "2026-08-10"), "2026-08-12")));

    expect(mocks.notify.error).toHaveBeenCalledWith(
      "대상자가 09:00~12:00에 이미 다른 근무가 있습니다. (활동지원) 두 명이 함께 지원해야 하는 경우에만 근무 창에서 '2인 동시 지원'을 체크하세요.",
    );
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("시니어 일일 3시간(하드)을 넘으면 막는다", async () => {
    const morning = shift("x1", "2026-08-12", { service: "시니어", clientId: "c2", startTime: "09:00", endTime: "11:00", hours: 2 });
    const { api, drag } = setup({ copy: true, validation: [morning] });

    await act(() => drag(dragEvent(shift("s1", "2026-08-10", { service: "시니어", startTime: "13:00", endTime: "15:00", hours: 2 }), "2026-08-12")));

    expect(mocks.notify.error).toHaveBeenCalledWith(expect.stringMatching(/^일일 3시간을 초과합니다\./));
    expect(api.saveSchedule).not.toHaveBeenCalled();
  });

  it("활동지원 일일 12시간(소프트)은 알리고 저장한다", async () => {
    const long = shift("x1", "2026-08-12", { clientId: "c2", startTime: "06:00", endTime: "16:00", hours: 10 });
    const { api, drag } = setup({ copy: true, validation: [long] });

    await act(() => drag(dragEvent(shift("s1", "2026-08-10", { startTime: "18:00", endTime: "21:00" }), "2026-08-12")));

    expect(mocks.notify).toHaveBeenCalledWith(expect.stringMatching(/^일일 12시간을 초과합니다\./), { icon: "⚠️" });
    expect(api.saveSchedule).toHaveBeenCalledTimes(1);
  });

  it("서버가 거부하면 그 이유를 보인다", async () => {
    const { api, drag } = setup({ copy: false });
    vi.mocked(api.saveSchedule).mockRejectedValueOnce(new Error("daily-limit-exceeded"));

    await act(() => drag(dragEvent(shift("s1", "2026-08-10"), "2026-08-12")));

    expect(mocks.notify.error).toHaveBeenCalledWith("해당 날짜의 서비스 일일 한도를 초과해 저장이 거부됐습니다.");
    expect(mocks.notify.success).not.toHaveBeenCalled();
  });
});
