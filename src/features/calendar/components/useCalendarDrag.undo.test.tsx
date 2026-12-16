// src/features/calendar/components/useCalendarDrag.undo.test.tsx
// @vitest-environment jsdom
// 끌기를 실행 취소 스택에 넣는 조건(설계 D9-02) — 실제 근무를 옮기면 직전 문서, 복사하면 서버가 준 새 id. 시나리오·막힌 끌기·저장 실패·
// id를 모르는 복사·할 일 복사는 넣지 않는다(되돌릴 것이 없거나 되돌릴 경로가 없다).
import { act, renderHook } from "@testing-library/react";
import type { DragEndEvent } from "@dnd-kit/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { AppUser, Client, Schedule, Todo, Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  notify: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  saveTodo: vi.fn(),
}));

vi.mock("react-hot-toast", () => ({ default: mocks.notify }));
vi.mock("@/services/schedule.service", () => ({ createLiveScheduleEditorApi: () => ({}) }));
vi.mock("@/services/todo.service", () => ({ saveTodo: mocks.saveTodo }));
vi.mock("@/services/house-coach.service", () => ({ saveHouseCoachShift: vi.fn() }));

import { useCalendarDrag } from "./useCalendarDrag";

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"], isActive: true } as AppUser;
const clients: Client[] = [{ id: "c1", name: "대상자 1", assigneeIds: ["w1"], isActive: true, createdAt: "" }];
const workers: Worker[] = [{ id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" }];

function shift(id: string, date: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date, clientId: "c1", clientName: "대상자 1", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    ...over,
  };
}

const todo: Todo = {
  id: "t1", date: "2026-08-10", clientId: "c1", clientName: "대상자 1", content: "전화", isDone: false,
  createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
};

function setup(options: { copy: boolean; savedId?: string; validation?: Schedule[]; scenario?: boolean; saveFails?: boolean }) {
  const onUndoable = vi.fn();
  const api: ScheduleEditorApi = {
    ...(options.scenario && { target: "scenario" as const }),
    saveSchedule: options.saveFails
      ? vi.fn().mockRejectedValue(new Error("schedule-busy"))
      : vi.fn().mockResolvedValue(options.savedId),
    saveSchedules: vi.fn().mockResolvedValue(undefined),
    deleteSchedule: vi.fn().mockResolvedValue(undefined),
    fetchSchedulesForMutationScope: vi.fn().mockResolvedValue(options.validation ?? []),
    fetchCareCoachAnnualSchedules: vi.fn().mockResolvedValue([]),
  };
  const { result } = renderHook(() => useCalendarDrag({
    user: ADMIN, canWriteSelectedClient: true, canEditCoach: true, copyMode: options.copy,
    holidaySet: new Set(), clients, workers, editorApi: api, onUndoable,
  }));
  return { api, onUndoable, drag: result.current.handleDragEnd };
}

function dragEvent(type: "schedule" | "todo", item: Schedule | Todo, targetDate: string): DragEndEvent {
  return {
    active: { data: { current: { type, item, sourceDate: item.date } } },
    over: { data: { current: { date: targetDate } } },
  } as unknown as DragEndEvent;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.saveTodo.mockResolvedValue(undefined);
});

describe("끌기 → 실행 취소 스택 (설계 D9-02)", () => {
  it("옮긴 근무는 직전 문서(2인 표시 포함)를 넣는다", async () => {
    const before = shift("s1", "2026-08-10", { pairSupport: true });
    const { api, onUndoable, drag } = setup({ copy: false });
    await act(() => drag(dragEvent("schedule", before, "2026-08-12")));
    // 보낸 것(옮긴 날짜·2인 표시)도 넣는다 — 되돌리기 전에 지금도 그대로인지 서버가 견준다.
    const written = vi.mocked(api.saveSchedule).mock.calls[0][0];
    expect(written).toMatchObject({ date: "2026-08-12", pairSupport: true });
    expect(onUndoable.mock.calls).toEqual([[{ kind: "schedule", before, written }]]);
  });

  it("복사한 근무는 서버가 준 새 id를 넣는다 — 되돌리면 그것을 지운다", async () => {
    const { api, onUndoable, drag } = setup({ copy: true, savedId: "new-1" });
    await act(() => drag(dragEvent("schedule", shift("s1", "2026-08-10"), "2026-08-12")));
    const written = vi.mocked(api.saveSchedule).mock.calls[0][0];
    expect(onUndoable.mock.calls).toEqual([[{ kind: "created", id: "new-1", written, label: "대상자 1 · 2026-08-12" }]]);
  });

  it("복사했는데 id를 모르면(예전 서버) 넣지 않는다 — 모르는 것을 지우지 않는다", async () => {
    const { api, onUndoable, drag } = setup({ copy: true });
    await act(() => drag(dragEvent("schedule", shift("s1", "2026-08-10"), "2026-08-12")));
    expect(api.saveSchedule).toHaveBeenCalledTimes(1);
    expect(onUndoable).not.toHaveBeenCalled();
  });

  it("시나리오에 쓴 끌기는 넣지 않는다", async () => {
    const { api, onUndoable, drag } = setup({ copy: false, scenario: true });
    await act(() => drag(dragEvent("schedule", shift("s1", "2026-08-10"), "2026-08-12")));
    expect(api.saveSchedule).toHaveBeenCalledTimes(1);
    expect(onUndoable).not.toHaveBeenCalled();
  });

  it("막힌 끌기·저장 실패는 넣지 않는다", async () => {
    const blocked = setup({ copy: false, validation: [shift("other", "2026-08-12")] });
    await act(() => blocked.drag(dragEvent("schedule", shift("s1", "2026-08-10"), "2026-08-12")));
    expect(blocked.api.saveSchedule).not.toHaveBeenCalled();
    expect(blocked.onUndoable).not.toHaveBeenCalled();

    const failed = setup({ copy: false, saveFails: true });
    await act(() => failed.drag(dragEvent("schedule", shift("s1", "2026-08-10"), "2026-08-12")));
    expect(failed.onUndoable).not.toHaveBeenCalled();
  });

  it("옮긴 할 일은 직전 문서를 넣고, 복사한 할 일은 넣지 않는다(id를 돌려받지 않는다)", async () => {
    const moved = setup({ copy: false });
    await act(() => moved.drag(dragEvent("todo", todo, "2026-08-12")));
    expect(moved.onUndoable.mock.calls).toEqual([[{ kind: "todo", before: todo, written: mocks.saveTodo.mock.calls[0][0] }]]);
    expect(mocks.saveTodo.mock.calls[0][0]).toMatchObject({ date: "2026-08-12" });

    const copied = setup({ copy: true });
    await act(() => copied.drag(dragEvent("todo", todo, "2026-08-12")));
    expect(mocks.saveTodo).toHaveBeenCalledTimes(2);
    expect(copied.onUndoable).not.toHaveBeenCalled();
  });
});
