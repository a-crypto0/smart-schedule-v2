// src/components/calendar/useUndoStack.ts
// UnifiedCalendar의 세션 실행취소 스택을 분리한 훅. 이번 세션에 수정한 근무/할일의
// 편집 "직전" 스냅샷을 쌓아 여러 단계 되돌리기를 지원한다(새로고침하면 사라짐).
// 되돌리기는 서버 쓰기 경로(saveSchedule/saveTodo)를 그대로 거쳐 겹침·한도·가산이
// 재검증된다. 동작은 UnifiedCalendar에 인라인이던 것과 동일하게 유지한다.
"use client";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { saveSchedule } from "@/services/schedule.service";
import { saveTodo } from "@/services/todo.service";
import { scheduleErrorMessage } from "@/utils/scheduleErrorMessage";
import type { AppUser, Schedule, Todo } from "@/types";

// 세션 실행취소 스택 항목 — 편집 "직전" 문서 전체를 보관한다(무손실 복원용).
export type UndoEntry =
  | { kind: "schedule"; before: Schedule }
  | { kind: "todo"; before: Todo };

const MAX_UNDO = 50; // 세션 스택 상한(메모리 보호)

export interface UndoStack {
  undoStack: UndoEntry[];
  undoing: boolean;
  pushUndo: (entry: UndoEntry) => void;
  handleUndo: () => Promise<void>;
}

export function useUndoStack(
  { user, canWrite, suppressShortcut }: {
    user: AppUser | null;
    canWrite: boolean;
    /** 입력 포커스·모달 열림 등으로 Ctrl+Z를 무시해야 하는 상태. */
    suppressShortcut: boolean;
  },
): UndoStack {
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [undoing, setUndoing] = useState(false);

  const pushUndo = useCallback((entry: UndoEntry) => {
    setUndoStack((s) => [...s, entry].slice(-MAX_UNDO));
  }, []);

  const handleUndo = useCallback(async () => {
    if (undoing || !user) return;
    const entry = undoStack[undoStack.length - 1];
    if (!entry) return;
    setUndoing(true);
    setUndoStack((s) => s.slice(0, -1)); // 낙관적 pop — 실패 시 되돌린다
    try {
      if (entry.kind === "schedule") {
        const b = entry.before;
        await saveSchedule({
          date: b.date, clientId: b.clientId, service: b.service, workerId: b.workerId,
          startTime: b.startTime, endTime: b.endTime, note: b.note,
          ...(b.isOvernightEnd && { isOvernightEnd: true }),
        }, b.id);
        toast.success(`${b.clientName} · ${b.date} 근무를 이전 상태로 되돌렸습니다.`);
      } else {
        const b = entry.before;
        await saveTodo({
          date: b.date, clientId: b.clientId, clientName: b.clientName,
          content: b.content, isDone: b.isDone,
          ...(b.startTime && b.endTime && { startTime: b.startTime, endTime: b.endTime }),
          createdBy: b.createdBy, updatedBy: user.uid,
        }, b.id);
        toast.success("할 일을 이전 상태로 되돌렸습니다.");
      }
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
      if (suppressShortcut) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      void handleUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canWrite, handleUndo, suppressShortcut]);

  return { undoStack, undoing, pushUndo, handleUndo };
}
