// src/components/modals/TodoModal.tsx
"use client";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { saveTodo, deleteTodo } from "@/services/todo.service";
import { useAuth } from "@/lib/auth-context";
import toast from "react-hot-toast";
import type { TodoModalState, Client } from "@/types";

interface Props {
  state: TodoModalState;
  clients: Client[];
  onClose: () => void;
}

export function TodoModal({ state, clients, onClose }: Props) {
  const { user } = useAuth();
  const [content, setContent] = useState("");
  const [clientId, setClientId] = useState("");

  useEffect(() => {
    setContent(state.data?.content ?? "");
    setClientId(state.data?.clientId ?? "");
  }, [state]);

  if (!state.isOpen || !state.date) return null;

  const handleSave = async () => {
    if (!content.trim() || !user) { toast.error("내용을 입력해주세요."); return; }
    const client = clients.find((c) => c.id === clientId);
    try {
      await saveTodo(
        {
          date: state.date!,
          clientId: clientId || null,
          clientName: client?.name ?? "",
          content: content.trim(),
          isDone: state.data?.isDone ?? false,
          createdBy: user.uid,
          updatedBy: user.uid,
        },
        state.data?.id
      );
      toast.success(state.mode === "create" ? "일정이 추가됐습니다." : "수정됐습니다.");
      onClose();
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  };

  const handleDelete = async () => {
    if (!state.data?.id) return;
    if (!confirm("이 일정을 삭제하시겠습니까?")) return;
    try {
      await deleteTodo(state.data.id);
      toast.success("삭제됐습니다.");
      onClose();
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

  return (
    <Modal isOpen={state.isOpen} onClose={onClose} title={state.mode === "create" ? "일정 추가" : "일정 수정"}>
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">날짜</label>
          <p className="text-sm text-gray-800">{state.date}</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">대상자 (선택)</label>
          <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm">
            <option value="">센터 공통</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">내용</label>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full border rounded px-2 py-1.5 text-sm resize-none h-20"
            placeholder="일정 내용 입력"
            autoFocus
          />
        </div>
        <div className="flex items-center justify-between pt-2">
          {state.mode === "edit" && (
            <Button variant="danger" size="sm" onClick={handleDelete}>삭제</Button>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="secondary" size="sm" onClick={onClose}>취소</Button>
            <Button size="sm" onClick={handleSave}>저장</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
