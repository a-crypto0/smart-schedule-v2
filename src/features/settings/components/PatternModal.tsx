// src/features/settings/components/PatternModal.tsx
"use client";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { savePattern, deletePattern } from "@/services/pattern.service";
import { useAuth } from "@/lib/auth-context";
import { getAssignedClients } from "@/domain/access/permissions";
import toast from "react-hot-toast";
import { SERVICES } from "@/constants";
import { resolvePatternHolidayPolicy, type PatternHolidayPolicy } from "@/domain/voucher/patternHolidayPolicy";
import type { Pattern, Client, Worker, AppUser } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

interface Props {
  pattern: Pattern | null;
  clients: Client[];
  workers: Worker[];
  user: AppUser | null;
  onClose: () => void;
}

export function PatternModal({ pattern, clients, workers, user, onClose }: Props) {
  const { isAdmin } = useAuth();
  // admin은 모든 클라이언트, staff는 담당 클라이언트만 접근 가능
  const assignedClientIds = isAdmin() ? clients.map((c) => c.id) : getAssignedClients(user, clients).map((c) => c.id);
  const availableClients = clients.filter((c) => assignedClientIds.includes(c.id));
  const [form, setForm] = useState<{
    clientId: string; service: string; workerId: string;
    dayOfWeek: number[]; startTime: string; endTime: string;
    holidayPolicy: PatternHolidayPolicy; isOvernightEnd: boolean; note: string;
  }>({
    clientId: "", service: SERVICES[0], workerId: "",
    dayOfWeek: [1], startTime: "09:00", endTime: "12:00",
    holidayPolicy: "include", isOvernightEnd: false, note: "",
  });

  useEffect(() => {
    if (pattern) {
      setForm({
        clientId: pattern.clientId,
        service: pattern.service,
        workerId: pattern.workerId,
        dayOfWeek: Array.isArray(pattern.dayOfWeek) ? pattern.dayOfWeek : [pattern.dayOfWeek],
        startTime: pattern.startTime,
        endTime: pattern.endTime,
        holidayPolicy: resolvePatternHolidayPolicy(pattern),
        isOvernightEnd: pattern.isOvernightEnd ?? false,
        note: pattern.note,
      });
    } else {
      setForm({
        clientId: "", service: SERVICES[0], workerId: "",
        dayOfWeek: [1], startTime: "09:00", endTime: "12:00",
        holidayPolicy: "include", isOvernightEnd: false, note: "",
      });
    }
  }, [pattern]);

  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  // 선택한 대상자와 연결된 지원인력만 표시
  const availableWorkers = form.clientId
    ? (() => {
        const client = clients.find((c) => c.id === form.clientId);
        return client?.assignedStaffIds
          ? workers.filter((w) => client.assignedStaffIds?.includes(w.id))
          : workers;
      })()
    : workers;

  const toggleDay = (i: number) =>
    setForm((f) => ({
      ...f,
      dayOfWeek: f.dayOfWeek.includes(i)
        ? f.dayOfWeek.filter((d) => d !== i)
        : [...f.dayOfWeek, i].sort((a, b) => a - b),
    }));

  const handleSave = async () => {
    if (form.dayOfWeek.length === 0) {
      toast.error("요일을 하나 이상 선택해주세요.");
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

    // staff 권한 검증: 자신의 담당 클라이언트만 수정 가능
    if (!isAdmin() && !assignedClientIds.includes(form.clientId)) {
      toast.error("담당하지 않는 대상자의 패턴을 수정할 수 없습니다.");
      return;
    }

    const client = availableClients.find((c) => c.id === form.clientId);
    const worker = workers.find((w) => w.id === form.workerId);
    if (!client || !worker || !user) return;

    try {
      const patternData = {
        clientId: form.clientId,
        clientName: client.name,
        service: form.service,
        workerId: form.workerId,
        workerName: worker.name,
        dayOfWeek: form.dayOfWeek,
        startTime: form.startTime,
        endTime: form.endTime,
        skipHolidays: form.holidayPolicy === "exclude",
        holidayPolicy: form.holidayPolicy,
        isOvernightEnd: form.isOvernightEnd,
        note: form.note,
        isActive: pattern?.isActive ?? true,
      };
      await savePattern(patternData, pattern?.id);

      toast.success(
        pattern
          ? "패턴이 수정됐습니다."
          : "패턴이 추가됐습니다. 실제 근무 생성은 달력 화면의 \"패턴\" 버튼에서 적용하세요.",
      );
      onClose();
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  };

  const handleDelete = async () => {
    if (!pattern?.id || !user) return;
    if (!confirm("이 패턴을 삭제하시겠습니까?")) return;
    try {
      await deletePattern(pattern.id);

      toast.success("삭제됐습니다.");
      onClose();
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={pattern ? "패턴 수정" : "패턴 추가"}>
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">반복 요일 (복수 선택 가능)</label>
          <div className="flex gap-1">
            {DAY_LABELS.map((label, i) => (
              <button
                key={i}
                onClick={() => toggleDay(i)}
                className={`flex-1 py-1.5 text-xs rounded border font-medium transition-colors ${
                  form.dayOfWeek.includes(i)
                    ? "bg-blue-600 text-white border-blue-600"
                    : "border-gray-300 text-gray-600 hover:bg-gray-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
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
            <TimeInput value={form.startTime} onChange={(value) => set("startTime", value)} className="w-full border rounded px-2 py-1.5 text-sm" />
          </div>
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-600 mb-1">종료</label>
            <TimeInput value={form.endTime} onChange={(value) => set("endTime", value)} className="w-full border rounded px-2 py-1.5 text-sm" />
          </div>
        </div>
        <div>
          <span className="block text-xs font-medium text-gray-600 mb-1">공휴일 적용</span>
          <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="공휴일 적용 방식">
            {([
              ["include", "요일대로"],
              ["exclude", "공휴일 제외"],
              ["only", "공휴일만"],
            ] as const).map(([value, label]) => (
              <label
                key={value}
                className={`flex min-h-9 cursor-pointer items-center justify-center rounded border px-2 text-xs font-medium transition-colors ${
                  form.holidayPolicy === value
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-gray-300 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <input
                  type="radio"
                  name="holidayPolicy"
                  value={value}
                  checked={form.holidayPolicy === value}
                  onChange={() => set("holidayPolicy", value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-gray-400">공휴일만은 선택한 요일 중 공휴일인 날짜에만 생성합니다.</p>
        </div>
        <div>
          <label className="flex items-center gap-2 text-xs font-medium text-gray-600 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isOvernightEnd}
              onChange={(e) => set("isOvernightEnd", e.target.checked)}
              className="accent-blue-600"
            />
            야간 근무 (익일 종료, 가산 적용)
          </label>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">메모</label>
          <input type="text" value={form.note} onChange={(e) => set("note", e.target.value)} className="w-full border rounded px-2 py-1.5 text-sm" placeholder="선택사항" />
        </div>
        <div className="flex items-center justify-between pt-2">
          {pattern && (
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
