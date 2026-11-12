// src/features/calendar/components/useUndoStack.ts
// 세션 실행취소 스택 훅 — UnifiedCalendar에서 분리(동작 불변).
// 이번 세션에 "수정"한 근무/할일의 편집 직전 스냅샷을 순서대로 쌓아 여러 단계 되돌린다.
// 되돌리기는 서버 쓰기 경로(saveSchedule/saveTodo)를 그대로 거쳐 겹침·한도·가산이 재검증된다.
"use client";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { saveSchedule } from "@/services/schedule.service";
import { saveTodo } from "@/services/todo.service";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { carryBreak } from "@/domain/schedule/workCalculation";
import type { Schedule, Todo } from "@/types";

// 세션 실행취소 스택 항목 — 편집 "직전" 문서 전체를 보관한다(무손실 복원용).
export type UndoEntry =
  | { kind: "schedule"; before: Schedule }
  | { kind: "todo"; before: Todo };

const MAX_UNDO = 50; // 세션 스택 상한(메모리 보호)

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
      if (entry.kind === "schedule") {
        const b = entry.before;
        await saveSchedule({
          date: b.date, clientId: b.clientId, service: b.service, workerId: b.workerId,
          startTime: b.startTime, endTime: b.endTime, note: b.note,
          ...(b.isOvernightEnd && { isOvernightEnd: true }),
          ...(b.pairSupport && { pairSupport: true }),
          // 지정 휴게도 함께 — 빠지면 서버가 문서를 통째로 다시 써 휴게가 사라지고 실근무가 늘어난다.
          ...carryBreak(b, b),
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
