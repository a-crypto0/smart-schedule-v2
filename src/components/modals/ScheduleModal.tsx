// src/components/modals/ScheduleModal.tsx
"use client";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { SERVICES } from "@/constants";
import { saveSchedule, deleteSchedule } from "@/services/schedule.service";
import { logAuditEvent } from "@/services/audit.service";
import { checkWorkerOverlap, checkClientOverlap } from "@/utils/overlap";
import { calcWork, getDailyLimitHours, isDailyLimitHard, getSeniorSessionCount } from "@/utils/workCalculation";
import { calcCareCoachAnnualStats } from "@/utils/carryover";
import { useAuth } from "@/lib/auth-context";
import { canEditSchedule, isAssignedToClient, isReadOnlyClient } from "@/utils/permissions";
import toast from "react-hot-toast";
import type { Schedule, ScheduleModalState, Client, Worker } from "@/types";

interface Props {
  state: ScheduleModalState;
  clients: Client[];
  workers: Worker[];
  existingSchedules: Schedule[];
  holidays: Set<string>;
  historicalSchedules: Schedule[];  // Jan ~ prev month (이월 계산용)
  allMonthSchedules: Schedule[];    // 이번달 전체 (돌봄코치 연간 합산용)
  onClose: () => void;
}

export function ScheduleModal({ state, clients, workers, existingSchedules, holidays, historicalSchedules, allMonthSchedules, onClose }: Props) {
  const { user } = useAuth();
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState<{
    clientId: string; service: string; workerId: string;
    startTime: string; endTime: string; isOvernightEnd: boolean; note: string;
  }>({
    clientId: "", service: SERVICES[0], workerId: "",
    startTime: "09:00", endTime: "12:00", isOvernightEnd: false, note: "",
  });

  useEffect(() => {
    if (state.data) {
      setForm({
        clientId: state.data.clientId,
        service: state.data.service,
        workerId: state.data.workerId,
        startTime: state.data.startTime,
        endTime: state.data.endTime,
        isOvernightEnd: state.data.isOvernightEnd ?? false,
        note: state.data.note,
      });
    } else {
      setForm({
        clientId: "", service: SERVICES[0], workerId: "",
        startTime: "09:00", endTime: "12:00", isOvernightEnd: false, note: "",
      });
    }
  }, [state]);

  // 실시간 계산 미리보기 — hooks는 항상 early return 전에 호출해야 함
  const calcResult = useMemo(() => {
    if (!state.date) return null;
    return calcWork(
      { date: state.date, startTime: form.startTime, endTime: form.endTime,
        service: form.service, isOvernightEnd: form.isOvernightEnd },
      holidays,
    );
  }, [form.startTime, form.endTime, form.service, form.isOvernightEnd, state.date, holidays]);

  if (!state.isOpen || !state.date) return null;

  const handleSave = async () => {
    if (isSaving) return;
    if (!user) {
      toast.error("로그인이 필요합니다.");
      return;
    }

    // 권한 체크: worker와 coach는 수정 불가
    if (user.role === "worker" || user.role === "coach") {
      toast.error("권한이 없습니다.");
      return;
    }

    if (!form.clientId || !form.workerId) {
      toast.error("대상자와 지원인력을 선택해주세요.");
      return;
    }

    if (!form.isOvernightEnd && form.startTime >= form.endTime) {
      toast.error("종료 시간은 시작 시간보다 이후여야 합니다.");
      return;
    }
    const client = clients.find((c) => c.id === form.clientId);
    const worker = workers.find((w) => w.id === form.workerId);
    if (!client || !worker || !calcResult) return;

    // 권한 체크: admin/staff는 담당 대상자만 수정 가능
    const isAssigned = isAssignedToClient(user, form.clientId, clients);
    if (!isAssigned) {
      toast.error("담당하지 않는 대상자의 일정을 수정할 수 없습니다.");
      return;
    }

    // 돌봄코치 연간 한도 체크 (하드 리밋)
    if (form.service === "돌봄코치" && client.돌봄코치AnnualLimit !== undefined) {
      const { remainingAnnual } = calcCareCoachAnnualStats(
        form.clientId,
        client.돌봄코치AnnualLimit,
        historicalSchedules,
        allMonthSchedules.filter((s) => s.id !== state.data?.id),
        new Date(state.date!).getFullYear(),
      );
      if (remainingAnnual - calcResult.effectiveHours < 0) {
        toast.error(`연간 한도 ${client.돌봄코치AnnualLimit}h를 초과합니다. (잔여 ${remainingAnnual.toFixed(1)}h)`);
        return;
      }
    }

    // 시니어 월-금 회차 한도 체크 (소프트 리밋)
    if (form.service === "시니어") {
      const year = new Date(state.date!).getFullYear();
      const month = new Date(state.date!).getMonth() + 1;
      const currentSessions = getSeniorSessionCount(form.clientId, year, month, allMonthSchedules.filter((s) => s.id !== state.data?.id));
      const seniorLimit = client.시니어SessionLimit ?? 20;
      if (currentSessions >= seniorLimit) {
        toast(
          `시니어 월-금 회차 한도(${seniorLimit}회) 도달했습니다. 필요시 조정 가능합니다.`,
          { icon: "⚠️" }
        );
      }
    }

    // 일일 한도 체크
    let hasWarning = false;
    const limitH = getDailyLimitHours(form.service);
    if (limitH !== undefined) {
      const todayHours = existingSchedules
        .filter((s) => s.id !== state.data?.id && s.workerId === form.workerId)
        .reduce((sum, s) => sum + (s.hours ?? 0), 0);
      const newHours = calcResult.effectiveHours;
      if (todayHours + newHours > limitH) {
        const msg = `일일 ${limitH}시간을 초과합니다. (현재 ${todayHours}h + 신규 ${newHours.toFixed(1)}h)`;
        if (isDailyLimitHard(form.service)) {
          toast.error(msg);
          return;
        }
        toast(msg, { icon: "⚠️" });
        hasWarning = true;
      }
    }

    const slots = existingSchedules.map((s) => ({
      startTime: s.startTime, endTime: s.endTime,
      workerId: s.workerId, clientId: s.clientId,
      service: s.service, id: s.id,
    }));
    const newSlot = {
      startTime: form.startTime, endTime: form.endTime,
      workerId: form.workerId, clientId: form.clientId,
      service: form.service, id: state.data?.id,
    };
    const workerConflict = checkWorkerOverlap(newSlot, slots);
    if (workerConflict.hasOverlap) { toast.error(workerConflict.message); return; }
    const clientConflict = checkClientOverlap(newSlot, slots);
    if (clientConflict.hasOverlap) { toast.error(clientConflict.message); return; }

    setIsSaving(true);
    try {
      const scheduleData = {
        date: state.date!,
        clientId: form.clientId,
        clientName: client.name,
        service: form.service,
        workerId: form.workerId,
        workerName: worker.name,
        startTime: form.startTime,
        endTime: form.endTime,
        hours: calcResult.effectiveHours,
        ...(calcResult.bonusHours > 0 && { bonusHours: calcResult.bonusHours }),
        ...(form.isOvernightEnd && { isOvernightEnd: true }),
        ...(hasWarning && { hasWarning: true }),
        note: form.note,
        createdBy: user.uid,
        updatedBy: user.uid,
      };
      await saveSchedule(scheduleData, state.data?.id);

      // 감사 로그 기록
      if (user) {
        await logAuditEvent(
          user.uid,
          user.name,
          state.mode === "create" ? "create" : "update",
          "schedules",
          state.data?.id || "",
          {
            resourceName: `${client.name} · ${form.service} · ${form.startTime}~${form.endTime}`,
            after: scheduleData,
          }
        );
      }

      toast.success(state.mode === "create" ? "근무가 추가됐습니다." : "수정됐습니다.");
      onClose();
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!state.data?.id || !user || isSaving) return;

    // 권한 체크
    if (user.role === "worker" || user.role === "coach") {
      toast.error("권한이 없습니다.");
      return;
    }

    const isAssigned = isAssignedToClient(user, state.data.clientId, clients);
    if (!isAssigned) {
      toast.error("담당하지 않는 대상자의 일정을 삭제할 수 없습니다.");
      return;
    }

    if (!confirm("이 근무를 삭제하시겠습니까?")) return;
    setIsSaving(true);
    try {
      const scheduleToDelete = state.data;
      await deleteSchedule(state.data.id);

      // 감사 로그 기록
      if (user && scheduleToDelete) {
        await logAuditEvent(
          user.uid,
          user.name,
          "delete",
          "schedules",
          state.data.id,
          {
            resourceName: `${scheduleToDelete.clientName} · ${scheduleToDelete.service}`,
            before: scheduleToDelete,
          }
        );
      }

      toast.success("삭제됐습니다.");
      onClose();
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    } finally {
      setIsSaving(false);
    }
  };

  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  // 사회복지사는 담당 대상자만 선택 가능
  const availableClients =
    user?.role === "staff" || user?.role === "admin"
      ? clients.filter((c) => c.assignedStaffIds?.includes(user.uid!))
      : clients;

  // 선택한 대상자와 연결된 지원인력만 표시
  const availableWorkers = form.clientId
    ? (() => {
        const client = clients.find((c) => c.id === form.clientId);
        return client?.assignedStaffIds
          ? workers.filter((w) => client.assignedStaffIds?.includes(w.id))
          : workers;
      })()
    : workers;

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
            {availableClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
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
          <select value={form.workerId} onChange={(e) => set("workerId", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm" disabled={!form.clientId}>
            <option value="">선택</option>
            {availableWorkers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          {!form.clientId && <p className="text-xs text-gray-400 mt-1">대상자를 먼저 선택해주세요.</p>}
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
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <input
            type="checkbox"
            checked={form.isOvernightEnd}
            onChange={(e) => set("isOvernightEnd", e.target.checked)}
            className="accent-blue-600"
          />
          익일 종료 (야간 근무)
        </label>

        {/* 계산 미리보기 */}
        {calcResult && calcResult.rawMinutes > 0 && (
          <div className="rounded bg-blue-50 px-3 py-2 text-xs text-blue-800">
            {calcResult.label}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">메모</label>
          <input type="text" value={form.note} onChange={(e) => set("note", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm" placeholder="선택사항" />
        </div>
        <div className="flex items-center justify-between pt-2">
          {state.mode === "edit" && (
            <Button variant="danger" size="sm" onClick={handleDelete} disabled={isSaving}>삭제</Button>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>취소</Button>
            <Button size="sm" onClick={handleSave} disabled={isSaving}>{isSaving ? "저장 중..." : "저장"}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
