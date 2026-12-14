// src/features/calendar/components/useMonthDelete.test.tsx
// @vitest-environment jsdom
// 이달 삭제는 근무·할 일을 따로 지운다(E68) — 한쪽이나 근무의 뒤 청크만 실패하면 지운 것만 알리고,
// 되돌리기는 지운 것만 다시 저장한다. 다 실패하면 되돌리기 단추가 없다.
import type { ReactElement } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Schedule, Todo } from "@/types";

type ToastRenderer = (t: { id: string }) => ReactElement;

const mocks = vi.hoisted(() => ({
  deleteSchedulesBatch: vi.fn(async (_ids: string[], _onProgress?: (done: number, total: number) => void) => {}),
  deleteTodosBatch: vi.fn(async (_ids: string[], _onProgress?: (done: number, total: number) => void) => {}),
  saveSchedulesBatch: vi.fn(async (_items: unknown[]) => {}),
  saveTodosBatch: vi.fn(async (_items: unknown[]) => {}),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastDismiss: vi.fn(),
}));

vi.mock("@/services/schedule.service", () => ({
  deleteSchedulesBatch: mocks.deleteSchedulesBatch,
  saveSchedulesBatch: mocks.saveSchedulesBatch,
}));
vi.mock("@/services/todo.service", () => ({
  deleteTodosBatch: mocks.deleteTodosBatch,
  saveTodosBatch: mocks.saveTodosBatch,
}));
vi.mock("react-hot-toast", () => ({
  default: Object.assign(vi.fn(), { success: mocks.toastSuccess, error: mocks.toastError, dismiss: mocks.toastDismiss }),
}));

import { describeMonthDeleteOutcome, useMonthDelete } from "@/features/calendar/components/useMonthDelete";

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"], isActive: true } as unknown as AppUser;

function schedule(id: string, date: string): Schedule {
  return {
    id, date, clientId: "c1", clientName: "대상자", service: "활동지원", workerId: "w1", workerName: "인력",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "",
    createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  };
}

function todo(id: string): Todo {
  return {
    id, date: "2026-08-04", clientId: "c1", clientName: "대상자", content: `할 일 ${id}`, isDone: false,
    createdBy: "admin-1", updatedBy: "admin-1", createdAt: "", updatedAt: "",
  };
}

const SCHEDULES = [schedule("s1", "2026-08-03"), schedule("s2", "2026-08-10"), schedule("s3", "2026-08-17")];
const TODOS = [todo("t1")];

let handleMonthDelete: () => Promise<void>;

function Harness() {
  ({ handleMonthDelete } = useMonthDelete({
    user: ADMIN, canWriteSelectedClient: true, year: 2026, month: 8,
    monthlySchedules: SCHEDULES, todos: TODOS, clients: [], allWorkers: [],
    selectedClientIds: ["c1"], filterClients: ["c1"], filterWorkers: [], filterServices: [],
  }));
  return null;
}

/** 마지막 결과 토스트를 그려 되돌리기 단추를 누른다. */
async function clickUndo(toastMock: typeof mocks.toastSuccess) {
  const renderer = toastMock.mock.calls.at(-1)?.[0] as ToastRenderer;
  render(renderer({ id: "toast-1" }));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Harness />);
});

describe("describeMonthDeleteOutcome", () => {
  it("다 지웠으면 '삭제 완료'", () => {
    expect(describeMonthDeleteOutcome({ target: 3, done: 3, failed: false }, { target: 0, done: 0, failed: false }))
      .toEqual({ kind: "done", message: "삭제 완료" });
  });

  it("한쪽만 지웠으면 지운 것과 못 지운 것을 건수로 나눠 말한다", () => {
    expect(describeMonthDeleteOutcome({ target: 3, done: 3, failed: false }, { target: 2, done: 0, failed: true }).message)
      .toBe("근무 3건은 지웠고 할 일 2건은 지우지 못했습니다. 근무표를 확인해 주세요.");
    expect(describeMonthDeleteOutcome({ target: 300, done: 150, failed: true }, { target: 2, done: 2, failed: false }).message)
      .toBe("근무 150건·할 일 2건은 지웠고 근무 150건은 지우지 못했습니다. 근무표를 확인해 주세요.");
  });

  it("하나도 못 지웠으면 실패", () => {
    expect(describeMonthDeleteOutcome({ target: 3, done: 0, failed: true }, { target: 2, done: 0, failed: true }))
      .toEqual({ kind: "failed", message: "삭제 중 오류가 발생했습니다." });
  });
});

describe("useMonthDelete — 결과와 되돌리기(E68)", () => {
  it("둘 다 지우면 '삭제 완료'와 되돌리기 — 되돌리기는 지운 근무·할 일을 모두 다시 저장한다", async () => {
    await act(() => handleMonthDelete());

    expect(mocks.toastError).not.toHaveBeenCalled();
    await clickUndo(mocks.toastSuccess);
    expect(mocks.toastDismiss).toHaveBeenCalledWith("toast-1");
    // 되돌림 표시를 싣는다 — 변경 이력에 새 근무가 아니라 되돌림으로 남는다(설계 D4-04)
    expect(mocks.saveSchedulesBatch).toHaveBeenCalledWith([
      expect.objectContaining({ date: "2026-08-03", undo: true }),
      expect.objectContaining({ date: "2026-08-10", undo: true }),
      expect.objectContaining({ date: "2026-08-17", undo: true }),
    ]);
    expect(mocks.saveTodosBatch).toHaveBeenCalledWith([expect.objectContaining({ content: "할 일 t1", updatedBy: "admin-1" })]);
    expect(mocks.toastSuccess).toHaveBeenLastCalledWith("삭제한 데이터를 복구했습니다.");
  });

  it("할 일만 실패하면 지운 근무만 알리고 되돌리기는 근무만 다시 저장한다", async () => {
    mocks.deleteTodosBatch.mockRejectedValueOnce(new Error("server-error"));
    await act(() => handleMonthDelete());

    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    const renderer = mocks.toastError.mock.calls.at(-1)?.[0] as ToastRenderer;
    render(renderer({ id: "toast-1" }));
    expect(screen.getByText(/근무 3건은 지웠고 할 일 1건은 지우지 못했습니다/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    });
    expect(mocks.saveSchedulesBatch).toHaveBeenCalledTimes(1);
    expect(mocks.saveTodosBatch).not.toHaveBeenCalled();
  });

  it("근무 삭제가 뒤 청크에서 실패하면 앞에서 지운 근무만 되돌린다", async () => {
    mocks.deleteSchedulesBatch.mockImplementationOnce(async (_ids, onProgress) => {
      onProgress?.(1, 3);
      throw new Error("schedule-busy");
    });
    await act(() => handleMonthDelete());

    const renderer = mocks.toastError.mock.calls.at(-1)?.[0] as ToastRenderer;
    render(renderer({ id: "toast-1" }));
    expect(screen.getByText(/근무 1건·할 일 1건은 지웠고 근무 2건은 지우지 못했습니다/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    });
    expect(mocks.saveSchedulesBatch).toHaveBeenCalledWith([expect.objectContaining({ date: "2026-08-03" })]);
    expect(mocks.saveTodosBatch).toHaveBeenCalledTimes(1);
  });

  it("둘 다 실패하면 오류 문구만 — 되돌릴 것이 없다", async () => {
    mocks.deleteSchedulesBatch.mockRejectedValueOnce(new Error("schedule-busy"));
    mocks.deleteTodosBatch.mockRejectedValueOnce(new Error("server-error"));
    await act(() => handleMonthDelete());

    expect(mocks.toastError).toHaveBeenCalledWith("삭제 중 오류가 발생했습니다.");
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("되돌리기가 실패하면 근무표를 확인하라고 알린다", async () => {
    mocks.saveSchedulesBatch.mockRejectedValueOnce(new Error("schedule-conflict"));
    await act(() => handleMonthDelete());
    await clickUndo(mocks.toastSuccess);

    expect(mocks.toastError).toHaveBeenLastCalledWith(
      "복구 중 오류가 발생했습니다. 일부만 복구되었을 수 있으니 근무표를 확인해주세요.",
    );
  });
});
