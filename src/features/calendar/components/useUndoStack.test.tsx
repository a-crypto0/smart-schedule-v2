// src/features/calendar/components/useUndoStack.test.tsx
// @vitest-environment jsdom
// 실행취소 스택은 서버 쓰기 경로를 거치므로 실패할 수 있다. 실패했을 때 스택을 복구하지
// 않으면 사용자는 되돌리기를 영영 잃는다 — 그 복구 경로와 Ctrl+Z 억제 조건을 고정한다.
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Schedule, Todo } from "@/types";

const saveSchedule = vi.hoisted(() => vi.fn(async (_data: Record<string, unknown>, _id?: string) => {}));

const deleteSchedulesBatch = vi.hoisted(() => vi.fn(async (_ids: string[]) => {}));
vi.mock("@/services/schedule.service", () => ({ saveSchedule, deleteSchedulesBatch }));
const saveTodo = vi.hoisted(() => vi.fn(async (_data: Record<string, unknown>, _id?: string) => {}));
vi.mock("@/services/todo.service", () => ({ saveTodo }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toast }));

import { useUndoStack } from "@/features/calendar/components/useUndoStack";

const BEFORE = {
  id: "s1",
  date: "2026-08-03",
  clientId: "c1",
  clientName: "대상자",
  service: "활동지원",
  workerId: "w1",
  workerName: "인력",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
} as Schedule;

type Hook = ReturnType<typeof useUndoStack>;

function renderHook(isAnyModalOpen = false) {
  const captured = { current: null as Hook | null };
  function Probe() {
    captured.current = useUndoStack({ user: { uid: "u1" }, canWrite: true, isAnyModalOpen });
    return null;
  }
  render(<Probe />);
  return captured;
}

beforeEach(() => {
  saveSchedule.mockClear();
  saveSchedule.mockResolvedValue(undefined);
  deleteSchedulesBatch.mockReset();
  deleteSchedulesBatch.mockResolvedValue(undefined);
  toast.success.mockClear();
});

describe("useUndoStack", () => {
  it("되돌리기에 성공하면 스택에서 빠진다", async () => {
    const hook = renderHook();
    await act(async () => { hook.current!.pushUndo({ kind: "schedule", before: BEFORE }); });
    expect(hook.current!.undoCount).toBe(1);

    await act(async () => { await hook.current!.handleUndo(); });

    expect(saveSchedule).toHaveBeenCalledTimes(1);
    // 편집 직전 문서 전체가 아니라 쓰기 계약 필드만 보낸다(서버가 시간·가산을 재산출).
    expect(saveSchedule.mock.calls[0][0]).toMatchObject({ date: "2026-08-03", startTime: "09:00", undo: true });
    expect(saveSchedule.mock.calls[0][1]).toBe("s1");
    expect(hook.current!.undoCount).toBe(0);
  });

  it("되돌리기가 서버에서 거부되면 스택을 복구해 다시 시도할 수 있게 한다", async () => {
    saveSchedule.mockRejectedValueOnce(new Error("schedule-overlap"));
    const hook = renderHook();
    await act(async () => { hook.current!.pushUndo({ kind: "schedule", before: BEFORE }); });

    await act(async () => { await hook.current!.handleUndo(); });

    // 낙관적 pop 뒤 실패했으므로 되돌아와 있어야 한다.
    expect(hook.current!.undoCount).toBe(1);
  });

  it("모달이 열려 있으면 Ctrl+Z를 무시한다 (텍스트 편집 취소와 충돌 방지)", async () => {
    const hook = renderHook(true);
    await act(async () => { hook.current!.pushUndo({ kind: "schedule", before: BEFORE }); });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    });

    expect(saveSchedule).not.toHaveBeenCalled();
    expect(hook.current!.undoCount).toBe(1);
  });

  it("입력란에 포커스가 있으면 Ctrl+Z를 무시한다", async () => {
    const hook = renderHook();
    await act(async () => { hook.current!.pushUndo({ kind: "schedule", before: BEFORE }); });

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    });

    expect(saveSchedule).not.toHaveBeenCalled();
    input.remove();
  });

  it("Ctrl+Z로 되돌리기가 실행된다", async () => {
    const hook = renderHook();
    await act(async () => { hook.current!.pushUndo({ kind: "schedule", before: BEFORE }); });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    });

    expect(saveSchedule).toHaveBeenCalledTimes(1);
  });

  // B5-013: 공개 범위를 바꾼 수정도 되돌아가야 한다. 값이 빠지면 서버가 지금 값을 지켜(끌어 옮기기 보호)
  // '지원인력에게도 보이기'를 켠 수정을 되돌려도 공개가 그대로 남았다.
  it.each([true, false])("할 일 되돌리기는 편집 전 공개 범위(%s)를 함께 보낸다", async (visible) => {
    saveTodo.mockClear();
    const before = {
      id: "t1", date: "2026-08-03", clientId: "c1", clientName: "대상자", content: "메모", isDone: false,
      createdBy: "s1", updatedBy: "s1", createdAt: "", updatedAt: "",
      ...(visible && { visibleToWorkers: true }),
    } as Todo;
    const hook = renderHook();
    await act(async () => { hook.current!.pushUndo({ kind: "todo", before }); });
    await act(async () => { await hook.current!.handleUndo(); });
    expect(saveTodo.mock.calls[0][0]).toMatchObject({ visibleToWorkers: visible });
    expect(saveTodo.mock.calls[0][1]).toBe("t1");
  });

  // 설계 D9-02 — 끌기 복사로 만든 근무는 서버가 준 id를 지워 되돌린다(다시 저장하지 않는다).
  it("복사로 만든 근무를 되돌리면 그 id만 지운다", async () => {
    const hook = renderHook();
    await act(async () => { hook.current!.pushUndo({ kind: "created", ids: ["new-1"], label: "대상자 · 2026-08-05" }); });
    await act(async () => { await hook.current!.handleUndo(); });

    expect(deleteSchedulesBatch).toHaveBeenCalledWith(["new-1"]);
    expect(saveSchedule).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("대상자 · 2026-08-05 복사한 근무를 지웠습니다.");
    expect(hook.current!.undoCount).toBe(0);
  });

  it("복사한 근무를 지우지 못하면 스택에 남아 다시 시도할 수 있다", async () => {
    deleteSchedulesBatch.mockRejectedValueOnce(new Error("schedule-busy"));
    const hook = renderHook();
    await act(async () => { hook.current!.pushUndo({ kind: "created", ids: ["new-1"], label: "대상자 · 2026-08-05" }); });
    await act(async () => { await hook.current!.handleUndo(); });

    expect(hook.current!.undoCount).toBe(1);
  });

  it("끌어 옮긴 근무와 복사를 차례로 되돌린다 — 나중 것부터", async () => {
    const hook = renderHook();
    await act(async () => {
      hook.current!.pushUndo({ kind: "schedule", before: { ...BEFORE, pairSupport: true } });
      hook.current!.pushUndo({ kind: "created", ids: ["new-1"], label: "대상자 · 2026-08-05" });
    });
    await act(async () => { await hook.current!.handleUndo(); });
    expect(deleteSchedulesBatch).toHaveBeenCalledTimes(1);
    expect(saveSchedule).not.toHaveBeenCalled();

    await act(async () => { await hook.current!.handleUndo(); });
    // 옮긴 근무는 직전 날짜·2인 표시를 실어 같은 id로 다시 저장한다.
    expect(saveSchedule.mock.calls[0][0]).toMatchObject({ date: "2026-08-03", pairSupport: true, undo: true });
    expect(saveSchedule.mock.calls[0][1]).toBe("s1");
    expect(hook.current!.undoCount).toBe(0);
  });
});
