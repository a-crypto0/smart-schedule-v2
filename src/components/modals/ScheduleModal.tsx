// src/components/modals/ScheduleModal.tsx
"use client";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { SERVICES } from "@/constants";
import { saveSchedule, deleteSchedule } from "@/services/schedule.service";
import { checkWorkerOverlap, checkClientOverlap } from "@/utils/overlap";
import { useAuth } from "@/lib/auth-context";
import toast from "react-hot-toast";
import type { Schedule, ScheduleModalState, Client, Worker } from "@/types";

interface Props {
  state: ScheduleModalState;
  clients: Client[];
  workers: Worker[];
  existingSchedules: Schedule[];
  onClose: () => void;
}

export function ScheduleModal({ state, clients, workers, existingSchedules, onClose }: Props) {
  const { user } = useAuth();
  const [form, setForm] = useState<{
    clientId: string; service: string; workerId: string;
    startTime: string; endTime: string; note: string;
  }>({
    clientId: "", service: SERVICES[0], workerId: "",
    startTime: "09:00", endTime: "12:00", note: "",
  });

  useEffect(() => {
    if (state.data) {
      setForm({
        clientId: state.data.clientId,
        service: state.data.service,
        workerId: state.data.workerId,
        startTime: state.data.startTime,
        endTime: state.data.endTime,
        note: state.data.note,
      });
    } else {
      setForm({ clientId: "", service: SERVICES[0], workerId: "", startTime: "09:00", endTime: "12:00", note: "" });
    }
  }, [state]);

  if (!state.isOpen || !state.date) return null;

  const calcHours = () => {
    const [sh, sm] = form.startTime.split(":").map(Number);
    const [eh, em] = form.endTime.split(":").map(Number);
    return Math.max(0, (eh * 60 + em - sh * 60 - sm) / 60);
  };

  const handleSave = async () => {
    if (!form.clientId || !form.workerId) {
      toast.error("대상자와 지원인력을 선택해주세요.");
      return;
    }
    const client = clients.find((c) => c.id === form.clientId);
    const worker = workers.find((w) => w.id === form.workerId);
    if (!client || !worker || !user) return;

    const slots = existingSchedules.map((s) => ({
      startTime: s.startTime, endTime: s.endTime,
      workerId: s.workerId, clientId: s.clientId, id: s.id,
    }));
    const newSlot = {
      startTime: form.startTime, endTime: form.endTime,
      workerId: form.workerId, clientId: form.clientId,
      id: state.data?.id,
    };
    const workerConflict = checkWorkerOverlap(newSlot, slots);
    if (workerConflict.hasOverlap) { toast.error(workerConflict.message); return; }
    const clientConflict = checkClientOverlap(newSlot, slots);
    if (clientConflict.hasOverlap) { toast.error(clientConflict.message); return; }

    try {
      await saveSchedule(
        {
          date: state.date!,
          clientId: form.clientId,
          clientName: client.name,
          service: form.service,
          workerId: form.workerId,
          workerName: worker.name,
          startTime: form.startTime,
          endTime: form.endTime,
          hours: calcHours(),
          note: form.note,
          createdBy: user.uid,
          updatedBy: user.uid,
        },
        state.data?.id
      );
      toast.success(state.mode === "create" ? "근무가 추가됐습니다." : "수정됐습니다.");
      onClose();
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  };

  const handleDelete = async () => {
    if (!state.data?.id) return;
    if (!confirm("이 근무를 삭제하시겠습니까?")) return;
    try {
      await deleteSchedule(state.data.id);
      toast.success("삭제됐습니다.");
      onClose();
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <Modal isOpen={state.isOpen} onClose={onClose} title={state.mode === "create" ? "근무 추가" : "근무 수정"}>
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">날짜</label>
          <p className="text-sm text-gray-800">{state.date}</p>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">대상자</label>
          <select value={form.clientId} onChange={(e) => set("clientId", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm">
            <option value="">선택</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">서비스</label>
          <select value={form.service} onChange={(e) => set("service", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm">
            {SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">지원인력</label>
          <select value={form.workerId} onChange={(e) => set("workerId", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm">
            <option value="">선택</option>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-600 mb-1">시작</label>
            <input type="time" value={form.startTime} onChange={(e) => set("startTime", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm" />
          </div>
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-600 mb-1">종료</label>
            <input type="time" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">메모</label>
          <input type="text" value={form.note} onChange={(e) => set("note", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm" placeholder="선택사항" />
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
