// src/features/calendar/components/useUndoStack.ts
// 세션 실행취소 스택 훅 — 이번 세션에 근무 창·할 일 창으로 **수정**한 것, 끌어서 **옮기거나 복사**한 근무(옮긴 할 일 포함)를
// 순서대로 쌓아 여러 단계 되돌린다(설계 D9-02). 고친 것·옮긴 것은 직전 문서를 다시 저장하고, 복사로 만든 것은 그 id를 지운다.
// 되돌리기는 서버 쓰기 경로(saveSchedule/saveTodo/근무 삭제)를 그대로 거쳐 겹침·한도·가산이 재검증된다.
// 되돌리기 전에 서버가 '내가 저장한 모습' 그대로인지 본다(`domain/schedule/undoPrecondition.ts`) — 그 사이 다른 사람(또는 다른 창)이
// 고쳤으면 409로 거부되고, 여기서 그래도 되돌릴지 묻는다. 되돌리면 전제 없이 다시 보내고, 안 되돌리면 항목을 버린다.
"use client";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { deleteSchedulesBatch, deleteSchedulesIfUnchanged, saveSchedule } from "@/services/schedule.service";
import { saveTodo } from "@/services/todo.service";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { errorMessageOf } from "@/domain/shared/apiErrorCodes";
import {
  scheduleContentKey,
  todoContentKey,
  writtenTodoContent,
  type ScheduleContent,
  type TodoWrite,
} from "@/domain/schedule/undoPrecondition";
import type { Schedule, Todo } from "@/types";

/**
 * 세션 실행취소 스택 항목. `written`은 그 편집이 보낸 것(사람이 적는 칸) — 되돌리기 전에 지금도 그대로인지 서버가 견준다.
 * - `schedule`·`todo`: 고치거나 옮기기 "직전" 문서 전체(무손실 복원 — 2인 동시 지원 표시도 싣는다).
 * - `created`: 끌기 복사로 **새로 만든** 근무의 id(서버 응답) — 되돌리면 지운다. `label`은 안내 문구용("대상자 · 날짜").
 */
export type UndoEntry =
  | { kind: "schedule"; before: Schedule; written: ScheduleContent }
  | { kind: "todo"; before: Todo; written: TodoWrite }
  | { kind: "created"; id: string; written: ScheduleContent; label: string };

const MAX_UNDO = 50; // 세션 스택 상한(메모리 보호)

const CHANGED_SINCE_EDIT = new Set(["schedule-changed-since-edit", "todo-changed-since-edit"]);

/** `force` — 그 사이 바뀐 것을 확인하고도 되돌린다(전제 없이 보낸다). */
async function undoEntry(entry: UndoEntry, uid: string, force: boolean): Promise<string> {
  if (entry.kind === "created") {
    if (force) await deleteSchedulesBatch([entry.id]);
    else await deleteSchedulesIfUnchanged({ [entry.id]: scheduleContentKey(entry.written) });
    return `${entry.label} 복사한 근무를 지웠습니다.`;
  }
  if (entry.kind === "schedule") {
    const b = entry.before;
    await saveSchedule({
      date: b.date, clientId: b.clientId, service: b.service, workerId: b.workerId,
      startTime: b.startTime, endTime: b.endTime, note: b.note,
      ...(b.isOvernightEnd && { isOvernightEnd: true }),
      ...(b.pairSupport && { pairSupport: true }),
      undo: true,
      ...(!force && { ifCurrent: scheduleContentKey(entry.written) }),
    }, b.id);
    return `${b.clientName} · ${b.date} 근무를 이전 상태로 되돌렸습니다.`;
  }
  const b = entry.before;
  await saveTodo({
    date: b.date, clientId: b.clientId, clientName: b.clientName,
    content: b.content, isDone: b.isDone,
    ...(b.startTime && b.endTime && { startTime: b.startTime, endTime: b.endTime }),
    // 공개 범위도 되돌린다(B5-013) — 빠지면 서버가 지금 값을 지켜, 체크를 바꾼 수정은 되돌아가지 않는다.
    visibleToWorkers: b.visibleToWorkers === true,
    createdBy: b.createdBy, updatedBy: uid,
    // 서버가 적은 모습(완료 표시·공개 범위를 직전 값으로 채운 것)과 견준다 — 같은 함수(`writtenTodoContent`)다.
    ...(!force && { ifCurrent: todoContentKey(writtenTodoContent(entry.written, b)) }),
  }, b.id);
  return "할 일을 이전 상태로 되돌렸습니다.";
}

function changedSinceEditQuestion(entry: UndoEntry): string {
  const who = "그 사이 다른 사람(또는 다른 창)이 고쳤습니다.";
  if (entry.kind === "created") return `${entry.label} 복사한 근무를 ${who}\n지우면 그 수정도 사라집니다. 그래도 지울까요?`;
  const what = entry.kind === "schedule" ? `${entry.before.clientName} · ${entry.before.date} 근무를` : "이 할 일을";
  return `${what} ${who}\n되돌리면 그 수정이 사라집니다. 그래도 되돌릴까요?`;
}

export function useUndoStack(params: {
  user: { uid: string } | null;
  canWrite: boolean;
  isAnyModalOpen: boolean;
}): { undoCount: number; undoing: boolean; pushUndo: (entry: UndoEntry) => void; handleUndo: () => Promise<void> } {
  const { user, canWrite, isAnyModalOpen } = params;
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [undoing, setUndoing] = useState(false);

  const pushUndo = useCallback((entry: UndoEntry) => {
    setUndoStack((s) => [...s, entry].slice(-MAX_UNDO));
  }, []);

  // 실행취소 — 스택 맨 위(가장 최근 편집)의 직전 상태로 되돌린다. 서버가 겹침·한도를
  // 다시 검증하므로 stale 스냅샷이 지금 규칙에 어긋나면 실패 토스트로 알린다.
  const handleUndo = useCallback(async () => {
    if (undoing || !user) return;
    const entry = undoStack[undoStack.length - 1];
    if (!entry) return;
    setUndoing(true);
    setUndoStack((s) => s.slice(0, -1)); // 낙관적 pop — 실패 시 되돌린다
    try {
      let message: string;
      try {
        message = await undoEntry(entry, user.uid, false);
      } catch (error) {
        if (!CHANGED_SINCE_EDIT.has(errorMessageOf(error))) throw error;
        // 안 되돌리면 항목을 버린다 — 남기면 맨 위에 걸려 그 아래 편집을 되돌릴 수 없다.
        if (!window.confirm(changedSinceEditQuestion(entry))) {
          toast("되돌리지 않았습니다. 지금 모습을 그대로 둡니다.", { icon: "ℹ️" });
          return;
        }
        message = await undoEntry(entry, user.uid, true);
      }
      toast.success(message);
    } catch (error) {
      setUndoStack((s) => [...s, entry]); // 실패 → 스택 복구
      toast.error(scheduleErrorMessage(error, "되돌리기에 실패했습니다. 대상이 삭제됐거나 다른 근무와 겹칠 수 있습니다."));
    } finally {
      setUndoing(false);
    }
  }, [undoStack, undoing, user]);

  // Ctrl+Z(⌘Z) 실행취소 — 입력 중이거나 모달이 열려 있으면 무시(텍스트 편집 취소와 충돌 방지)
  useEffect(() => {
    if (!canWrite) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (e.key.toLowerCase() !== "z") return;
      if (isAnyModalOpen) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      void handleUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canWrite, handleUndo, isAnyModalOpen]);

  return { undoCount: undoStack.length, undoing, pushUndo, handleUndo };
}
