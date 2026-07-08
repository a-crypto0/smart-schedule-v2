// src/components/modals/HouseCoachModal.tsx
"use client";
import { useEffect, useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { saveHouseCoachShift, deleteHouseCoachShift } from "@/services/house-coach.service";
import { useAuth } from "@/lib/auth-context";
import { canEditScheduling } from "@/utils/roles";
import { scheduleErrorMessage } from "@/utils/scheduleErrorMessage";
import toast from "react-hot-toast";
import type { CoachModalState, Worker } from "@/types";

interface Props {
  state: CoachModalState;
  coaches: Worker[];
  onClose: () => void;
}

export function HouseCoachModal({ state, coaches, onClose }: Props) {
  const { user } = useAuth();
  const fieldId = useId();
  const [isSaving, setIsSaving] = useState(false);
  // 검증 오류: 필드 인라인 + form 배너(토스트는 놓치기 쉬워 저장 차단 오류는 화면에 남긴다)
  const [errors, setErrors] = useState<{ coach?: string; time?: string; form?: string }>({});
  const [form, setForm] = useState({
    coachId: "", startTime: "20:00", endTime: "08:00",
    isOvernightEnd: true, breakMinutes: 60, note: "",
  });

  useEffect(() => {
    setErrors({});
    if (state.data) {
      setForm({
        coachId: state.data.coachId,
        startTime: state.data.startTime,
        endTime: state.data.endTime,
        isOvernightEnd: state.data.isOvernightEnd,
        breakMinutes: state.data.breakMinutes ?? 60,
        note: state.data.note,
      });
    } else {
      setForm({ coachId: "", startTime: "20:00", endTime: "08:00", isOvernightEnd: true, breakMinutes: 60, note: "" });
    }
  }, [state]);

  if (!state.isOpen || !state.date) return null;

  const set = (k: string, v: string | boolean | number) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors({});
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (!user || !canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }
    const next: { coach?: string; time?: string; form?: string } = {};
    if (!form.coachId) next.coach = "주거코치를 선택해주세요.";
    if (!form.isOvernightEnd && form.startTime >= form.endTime) {
      next.time = "종료 시간은 시작 시간보다 이후여야 합니다. 야간 근무라면 ‘익일 종료’를 체크하세요.";
    }
    if (next.coach || next.time) {
      setErrors(next);
      return;
    }
    setErrors({});
    const coach = coaches.find((c) => c.id === form.coachId);
    if (!coach) return;
    setIsSaving(true);
    try {
      const shiftData = {
        coachId: form.coachId,
        coachName: coach.name,
        date: state.date!,
        startTime: form.startTime,
        endTime: form.endTime,
        isOvernightEnd: form.isOvernightEnd,
        breakMinutes: form.breakMinutes > 0 ? form.breakMinutes : undefined,
        note: form.note,
        createdBy: user.uid,
        updatedBy: user.uid,
      };
      await saveHouseCoachShift(shiftData, state.data?.id);

      toast.success(state.mode === "create" ? "근무가 추가됐습니다." : "수정됐습니다.");
      onClose();
    } catch (error) { setErrors({ form: scheduleErrorMessage(error, "저장 중 오류가 발생했습니다.") }); }
    finally { setIsSaving(false); }
  };

  const handleDelete = async () => {
    if (!state.data?.id || isSaving || !user) return;
    if (!canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }
    if (!confirm("이 근무를 삭제하시겠습니까?")) return;
    setIsSaving(true);
    try {
      await deleteHouseCoachShift(state.data.id);

      toast.success("삭제됐습니다.");
      onClose();
    } catch (error) { setErrors({ form: scheduleErrorMessage(error, "삭제 중 오류가 발생했습니다.") }); }
    finally { setIsSaving(false); }
  };

  return (
    <Modal isOpen={state.isOpen} onClose={onClose} title={state.mode === "create" ? "주거코치 근무 추가" : "주거코치 근무 수정"}>
      <div className="space-y-3">
        {errors.form && (
          <p className="rounded-lg bg-destructive/10 text-destructive text-sm px-3 py-2.5" role="alert">
            {errors.form}
          </p>
        )}
        <div>
          <span className="form-label">날짜 (근무 시작일)</span>
          <p className="text-base text-foreground">{state.date}</p>
        </div>
        <div>
          <label htmlFor={`${fieldId}-coach`} className="form-label">주거코치</label>
          <select id={`${fieldId}-coach`} value={form.coachId} onChange={(e) => set("coachId", e.target.value)} className="form-select" aria-invalid={errors.coach ? "true" : undefined}>
            <option value="">선택</option>
            {coaches.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {errors.coach && <p className="form-error">{errors.coach}</p>}
        </div>
        <div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label htmlFor={`${fieldId}-start`} className="form-label">시작</label>
              <input id={`${fieldId}-start`} type="time" value={form.startTime} onChange={(e) => set("startTime", e.target.value)} className="form-input" aria-invalid={errors.time ? "true" : undefined} />
            </div>
            <div className="flex-1">
              <label htmlFor={`${fieldId}-end`} className="form-label">종료</label>
              <input id={`${fieldId}-end`} type="time" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} className="form-input" aria-invalid={errors.time ? "true" : undefined} />
            </div>
          </div>
          {errors.time && <p className="form-error">{errors.time}</p>}
        </div>
        <label className="flex items-center gap-2 text-base cursor-pointer select-none min-h-[44px]">
          <input type="checkbox" checked={form.isOvernightEnd} onChange={(e) => set("isOvernightEnd", e.target.checked)} className="w-5 h-5 accent-purple-600" />
          익일 종료 (야간 근무)
        </label>
        <div>
          <label htmlFor={`${fieldId}-break`} className="form-label">휴게시간</label>
          <div className="flex items-center gap-2">
            <input
              id={`${fieldId}-break`}
              type="number"
              min={0}
              step={30}
              value={form.breakMinutes}
              onChange={(e) => set("breakMinutes", Math.max(0, Number(e.target.value)))}
              className="form-input w-28 text-right"
            />
            <span className="text-base text-muted-foreground">분</span>
          </div>
        </div>
        <div>
          <label htmlFor={`${fieldId}-note`} className="form-label">메모</label>
          <input id={`${fieldId}-note`} type="text" value={form.note} onChange={(e) => set("note", e.target.value)} className="form-input" placeholder="선택사항" />
        </div>
        <div className="flex items-center justify-between pt-2">
          {state.mode === "edit" && <Button variant="danger" size="sm" onClick={handleDelete} disabled={isSaving}>삭제</Button>}
          <div className="flex gap-2 ml-auto">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>취소</Button>
            <Button size="sm" onClick={handleSave} disabled={isSaving}>{isSaving ? "저장 중..." : "저장"}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
