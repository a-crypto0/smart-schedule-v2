// src/features/coach/HouseCoachModal.tsx
"use client";
import { useEffect, useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { saveHouseCoachShift, deleteHouseCoachShift } from "@/services/house-coach.service";
import { useAuth } from "@/lib/auth-context";
import { canEditScheduling } from "@/domain/access/roles";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { COACH_DEFAULT_EDUCATION_MINUTES } from "@/domain/coach/houseCoachValidation";
import { COACH_DEFAULT_BREAK_MINUTES } from "@/domain/payroll/coachPayroll";
import { HOUSE_COACH_DAY_TYPE_LABELS } from "@/constants";
import toast from "react-hot-toast";
import type { CoachModalState, HouseCoachConfig, HouseCoachDayType, Worker } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";

interface Props {
  state: CoachModalState;
  coaches: Worker[];
  config: HouseCoachConfig | null;
  onClose: () => void;
}

const DAY_TYPE_OPTIONS: HouseCoachDayType[] = ["work", "weeklyRest", "annualLeave", "education"];

interface FormState {
  coachId: string;
  dayType: HouseCoachDayType;
  shiftCode: string;       // "" = 직접 입력
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  breakMinutes: number;
  nightBreakMinutes: number;
  educationMinutes: number;
  note: string;
}

const DEFAULT_FORM: FormState = {
  coachId: "", dayType: "work", shiftCode: "", startTime: "20:00", endTime: "08:00",
  isOvernightEnd: true, breakMinutes: COACH_DEFAULT_BREAK_MINUTES, nightBreakMinutes: 0,
  educationMinutes: COACH_DEFAULT_EDUCATION_MINUTES, note: "",
};

interface FormErrors {
  coach?: string;
  time?: string;
  education?: string;
  form?: string;
}

export function HouseCoachModal({ state, coaches, config, onClose }: Props) {
  const { user } = useAuth();
  const fieldId = useId();
  const [isSaving, setIsSaving] = useState(false);
  // 검증 오류: 필드 인라인 + form 배너(토스트는 놓치기 쉬워 저장 차단 오류는 화면에 남긴다)
  const [errors, setErrors] = useState<FormErrors>({});
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);

  useEffect(() => {
    setErrors({});
    if (state.data) {
      setForm({
        coachId: state.data.coachId,
        dayType: state.data.dayType ?? "work",
        shiftCode: state.data.shiftCode ?? "",
        startTime: state.data.startTime,
        endTime: state.data.endTime,
        isOvernightEnd: state.data.isOvernightEnd,
        breakMinutes: state.data.breakMinutes ?? COACH_DEFAULT_BREAK_MINUTES,
        nightBreakMinutes: state.data.nightBreakMinutes ?? 0,
        educationMinutes: state.data.educationMinutes ?? COACH_DEFAULT_EDUCATION_MINUTES,
        note: state.data.note,
      });
    } else {
      setForm(DEFAULT_FORM);
    }
  }, [state]);

  if (!state.isOpen || !state.date) return null;

  const presets = config?.presets ?? [];
  const set = (k: keyof FormState, v: string | boolean | number) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors({});
  };
  // 시간·휴게를 직접 고치면 프리셋 코드 표기가 실제와 어긋나므로 코드를 지운다
  const setTimeField = (k: keyof FormState, v: string | boolean | number) => {
    setForm((f) => ({ ...f, [k]: v, shiftCode: "" }));
    setErrors({});
  };

  const applyPreset = (code: string) => {
    if (!code) {
      set("shiftCode", "");
      return;
    }
    const preset = presets.find((p) => p.code === code);
    if (!preset) return;
    setForm((f) => ({
      ...f,
      shiftCode: preset.code,
      startTime: preset.startTime,
      endTime: preset.endTime,
      isOvernightEnd: preset.isOvernightEnd,
      breakMinutes: preset.breakMinutes,
      nightBreakMinutes: preset.nightBreakMinutes,
    }));
    setErrors({});
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (!user || !canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }
    const isWork = form.dayType === "work";
    const next: FormErrors = {};
    if (!form.coachId) next.coach = "주거코치를 선택해주세요.";
    if (isWork && !form.isOvernightEnd && form.startTime >= form.endTime) {
      next.time = "종료 시간은 시작 시간보다 이후여야 합니다. 야간 근무라면 ‘익일 종료’를 체크하세요.";
    }
    if (isWork && form.nightBreakMinutes > form.breakMinutes) {
      next.time = "야간대 휴게는 전체 휴게시간을 넘을 수 없습니다.";
    }
    if (form.dayType === "education" && form.educationMinutes <= 0) {
      next.education = "교육·회의 시간을 입력해주세요.";
    }
    if (next.coach || next.time || next.education) {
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
        note: form.note,
        createdBy: user.uid,
        updatedBy: user.uid,
        ...(isWork
          ? {
            startTime: form.startTime,
            endTime: form.endTime,
            isOvernightEnd: form.isOvernightEnd,
            shiftCode: form.shiftCode || undefined,
            // 0분도 그대로 보낸다. 서버가 문서를 통째로 바꾸므로 키가 빠지면 급여가
            // 레거시 기본값(휴게 60분)을 공제하고, 다시 열면 60으로 보인다(A6-001).
            breakMinutes: form.breakMinutes,
            nightBreakMinutes: form.nightBreakMinutes,
          }
          : {
            dayType: form.dayType,
            startTime: "00:00",
            endTime: "00:00",
            isOvernightEnd: false,
            ...(form.dayType === "education" && { educationMinutes: form.educationMinutes }),
          }),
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
    if (!confirm("이 기록을 삭제하시겠습니까?")) return;
    setIsSaving(true);
    try {
      await deleteHouseCoachShift(state.data.id);

      toast.success("삭제됐습니다.");
      onClose();
    } catch (error) { setErrors({ form: scheduleErrorMessage(error, "삭제 중 오류가 발생했습니다.") }); }
    finally { setIsSaving(false); }
  };

  const isWork = form.dayType === "work";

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
          <span className="form-label">유형</span>
          <div className="flex flex-wrap gap-1.5">
            {DAY_TYPE_OPTIONS.map((dayType) => (
              <button
                key={dayType}
                type="button"
                onClick={() => set("dayType", dayType)}
                className={`px-3 h-9 rounded-full text-sm border transition-colors ${
                  form.dayType === dayType
                    ? "bg-purple-600 text-white border-purple-600"
                    : "bg-background text-foreground border-input hover:bg-muted"
                }`}
              >
                {HOUSE_COACH_DAY_TYPE_LABELS[dayType]}
              </button>
            ))}
          </div>
        </div>

        {isWork && (
          <>
            {presets.length > 0 && (
              <div>
                <label htmlFor={`${fieldId}-preset`} className="form-label">근무 코드</label>
                <select
                  id={`${fieldId}-preset`}
                  value={form.shiftCode}
                  onChange={(e) => applyPreset(e.target.value)}
                  className="form-select"
                >
                  <option value="">직접 입력</option>
                  {presets.map((preset) => (
                    <option key={preset.code} value={preset.code}>
                      {preset.code} · {preset.startTime}~{preset.endTime}{preset.isOvernightEnd ? "(익일)" : ""} · 휴게 {preset.breakMinutes}분
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label htmlFor={`${fieldId}-start`} className="form-label">시작</label>
                  <TimeInput id={`${fieldId}-start`} value={form.startTime} onChange={(value) => setTimeField("startTime", value)} className="form-input" aria-invalid={errors.time ? "true" : undefined} />
                </div>
                <div className="flex-1">
                  <label htmlFor={`${fieldId}-end`} className="form-label">종료</label>
                  <TimeInput id={`${fieldId}-end`} value={form.endTime} onChange={(value) => setTimeField("endTime", value)} className="form-input" aria-invalid={errors.time ? "true" : undefined} />
                </div>
              </div>
              {errors.time && <p className="form-error">{errors.time}</p>}
            </div>
            <label className="flex items-center gap-2 text-base cursor-pointer select-none min-h-[44px]">
              <input type="checkbox" checked={form.isOvernightEnd} onChange={(e) => setTimeField("isOvernightEnd", e.target.checked)} className="w-5 h-5 accent-purple-600" />
              익일 종료 (야간 근무)
            </label>
            <div className="flex gap-2">
              <div className="flex-1">
                <label htmlFor={`${fieldId}-break`} className="form-label">휴게시간</label>
                <div className="flex items-center gap-2">
                  <input
                    id={`${fieldId}-break`}
                    type="number"
                    min={0}
                    step={30}
                    value={form.breakMinutes}
                    onChange={(e) => setTimeField("breakMinutes", Math.max(0, Number(e.target.value)))}
                    className="form-input w-24 text-right"
                  />
                  <span className="text-base text-muted-foreground">분</span>
                </div>
              </div>
              <div className="flex-1">
                <label htmlFor={`${fieldId}-night-break`} className="form-label">그중 야간대(22~06시)</label>
                <div className="flex items-center gap-2">
                  <input
                    id={`${fieldId}-night-break`}
                    type="number"
                    min={0}
                    step={30}
                    value={form.nightBreakMinutes}
                    onChange={(e) => setTimeField("nightBreakMinutes", Math.max(0, Number(e.target.value)))}
                    className="form-input w-24 text-right"
                  />
                  <span className="text-base text-muted-foreground">분</span>
                </div>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              야간근로시간은 22~06시 근무에서 야간대 휴게를 뺀 값으로 계산됩니다.
            </p>
          </>
        )}

        {form.dayType === "education" && (
          <div>
            <label htmlFor={`${fieldId}-education`} className="form-label">교육·회의 시간</label>
            <div className="flex items-center gap-2">
              <input
                id={`${fieldId}-education`}
                type="number"
                min={0}
                step={30}
                value={form.educationMinutes}
                onChange={(e) => set("educationMinutes", Math.max(0, Number(e.target.value)))}
                className="form-input w-28 text-right"
                aria-invalid={errors.education ? "true" : undefined}
              />
              <span className="text-base text-muted-foreground">분</span>
            </div>
            {errors.education && <p className="form-error">{errors.education}</p>}
          </div>
        )}

        {(form.dayType === "weeklyRest" || form.dayType === "annualLeave") && (
          <p className="text-sm text-muted-foreground">
            {form.dayType === "weeklyRest"
              ? "지정 주휴일 표시입니다. 이 날에는 근무를 배정할 수 없습니다."
              : "연차 사용일입니다. 급여의 연차수당(1일 소정근로시간 × 시급)에 반영됩니다."}
          </p>
        )}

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
