// src/features/calendar/modals/ScheduleForm.tsx
import { Button } from "@/components/ui/Button";
import { InfoTip } from "@/components/ui/InfoTip";
import { SERVICES } from "@/constants";
import { VACANT_WORKER_ID, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { calcBreakMinutes, fmtH, type WorkCalcResult } from "@/domain/schedule/workCalculation";
import { activeBreakFields, breakFieldError } from "@/domain/schedule/scheduleFormValidation";
import { hasBreakDeduction } from "@/domain/service/serviceRegistry";
import type { WorkerSuggestion } from "@/domain/schedule/workerSuggestion";
import type { Client, ScheduleModalState, Worker } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";

export interface ScheduleFormState {
  date: string;
  clientId: string;
  service: string;
  workerId: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  /** 2인 동시 지원(예외) 체크 — 허용 서비스가 아니면 저장 때 무시된다. */
  pairSupport: boolean;
  /** 휴게시간 추가 체크 — 휴게 공제 서비스(돌봄코치·일용근로)가 아니면 저장 때 무시된다. */
  extraBreak: boolean;
  /** 그날 휴게 전체 시간대(법정 휴게 포함). 자정 넘김 근무는 다음 날 시각을 그대로 적는다. */
  breakStart: string;
  breakEnd: string;
  note: string;
}

/** 근무 창이 보여 주는 2인 동시 지원 짝(같은 대상자·같은 시간). */
export interface PairSupportPartnerView {
  id: string;
  workerName: string;
  startTime: string;
  endTime: string;
  service: string;
  /** 이미 2인 지원으로 표시돼 있는가 — 아니면 저장할 때 함께 표시된다. */
  marked: boolean;
}

export interface ScheduleFormErrors {
  client?: string;
  worker?: string;
  time?: string;
  break?: string;
  form?: string;
}

interface ScheduleFormProps {
  state: ScheduleModalState;
  fieldId: string;
  form: ScheduleFormState;
  errors: ScheduleFormErrors;
  availableClients: Client[];
  availableWorkers: Worker[];
  suggestions: WorkerSuggestion[] | null;
  suggesting: boolean;
  calculation: WorkCalcResult | null;
  dayCapApplied: boolean;
  /** 지금 서비스가 2인 동시 지원을 체크할 수 있는가 — 아니면 체크박스를 감춘다. */
  pairSupportAvailable: boolean;
  pairPartners: PairSupportPartnerView[];
  isSaving: boolean;
  onChange: (key: keyof ScheduleFormState, value: string | boolean) => void;
  onSuggest: () => void;
  onDelete: () => void;
  onSave: () => void;
  onClose: () => void;
}

export function ScheduleForm({
  state,
  fieldId,
  form,
  errors,
  availableClients,
  availableWorkers,
  suggestions,
  suggesting,
  calculation,
  dayCapApplied,
  pairSupportAvailable,
  pairPartners,
  isSaving,
  onChange,
  onSuggest,
  onDelete,
  onSave,
  onClose,
}: ScheduleFormProps) {
  const breakAvailable = hasBreakDeduction(form.service);
  const designatedBreak = activeBreakFields(form);
  // 두 시각을 다 적었는데 근무 밖이면 바로 알린다 — 미리보기가 법정 휴게로 조용히 바뀌는 것을 막는다.
  const liveBreakError = designatedBreak.breakStart ? breakFieldError(form) : undefined;
  const breakError = errors.break ?? liveBreakError;
  return (
    <div className="space-y-3">
      {errors.form && <p className="rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive" role="alert">{errors.form}</p>}
      <div>
        <label htmlFor={`${fieldId}-date`} className="form-label">날짜</label>
        <input id={`${fieldId}-date`} type="date" value={form.date} onChange={(event) => onChange("date", event.target.value)} className="form-input" />
        {state.mode === "edit" && form.date !== (state.data?.date ?? state.date) && <p className="mt-1 text-sm text-muted-foreground">저장하면 이 근무가 선택한 날짜로 이동합니다.</p>}
      </div>
      <div>
        <label htmlFor={`${fieldId}-client`} className="form-label">대상자</label>
        <select id={`${fieldId}-client`} value={form.clientId} onChange={(event) => onChange("clientId", event.target.value)} className="form-select" aria-invalid={errors.client ? "true" : undefined}>
          <option value="">선택</option>
          {availableClients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
        </select>
        {errors.client && <p className="form-error" role="alert">{errors.client}</p>}
      </div>
      <div>
        <label htmlFor={`${fieldId}-service`} className="form-label">서비스</label>
        <select id={`${fieldId}-service`} value={form.service} onChange={(event) => onChange("service", event.target.value)} className="form-select">
          {SERVICES.map((service) => <option key={service} value={service}>{service}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${fieldId}-worker`} className="form-label">지원인력</label>
        <div className="flex gap-2">
          <select id={`${fieldId}-worker`} value={form.workerId} onChange={(event) => onChange("workerId", event.target.value)} className="form-select flex-1 disabled:cursor-not-allowed disabled:opacity-50" disabled={!form.clientId} aria-invalid={errors.worker ? "true" : undefined}>
            <option value="">선택</option>
            <option value={VACANT_WORKER_ID}>공백 (미배정)</option>
            {availableWorkers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
          </select>
          <Button type="button" variant="secondary" size="sm" onClick={onSuggest} disabled={!form.clientId || suggesting} title="해당 시간에 배정 가능하고 당일 근무가 적은 지원인력을 추천합니다">{suggesting ? "추천 중..." : "자동 추천"}</Button>
        </div>
        {!form.clientId && <p className="mt-1 text-sm text-muted-foreground">대상자를 먼저 선택해주세요.</p>}
        {form.clientId && availableWorkers.length === 0 && !isVacantWorkerId(form.workerId) && <p className="form-error" role="alert">이 대상자에게 배정된 지원인력이 없습니다. 설정 → 대상자에서 담당 인력을 지정하거나, 우선 &lsquo;공백(미배정)&rsquo;으로 근무를 등록할 수 있습니다.</p>}
        {isVacantWorkerId(form.workerId) && (
          <p className="mt-1 rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning" role="status">
            ⚠ 담당자가 지정되지 않은 공백 근무입니다. 나중에 담당 인력을 지정해주세요.
          </p>
        )}
        {errors.worker && <p className="form-error" role="alert">{errors.worker}</p>}
        {suggestions && suggestions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {suggestions.slice(0, 5).map((suggestion) => (
              <button key={suggestion.worker.id} type="button" onClick={() => onChange("workerId", suggestion.worker.id)} className={`rounded border px-2 py-1.5 text-xs transition ${form.workerId === suggestion.worker.id ? "border-blue-500 bg-blue-50 text-blue-700" : "border-gray-200 bg-white text-gray-600 hover:border-blue-300"} ${suggestion.available ? "" : "opacity-50"}`} title={suggestion.available ? "해당 시간 배정 가능" : "해당 시간에 다른 근무와 겹침"}>
                {suggestion.available ? "✅" : "⛔"} {suggestion.worker.name} · {suggestion.dailyHours.toFixed(1)}h
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <div className="flex gap-2">
          <TimeField id={`${fieldId}-start`} label="시작" value={form.startTime} invalid={Boolean(errors.time)} onChange={(value) => onChange("startTime", value)} />
          <TimeField id={`${fieldId}-end`} label="종료" value={form.endTime} invalid={Boolean(errors.time)} onChange={(value) => onChange("endTime", value)} />
        </div>
        {errors.time && <p className="form-error" role="alert">{errors.time}</p>}
      </div>
      <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 text-base">
        <input type="checkbox" checked={form.isOvernightEnd} onChange={(event) => onChange("isOvernightEnd", event.target.checked)} className="size-5 accent-primary" />
        익일 종료 (야간 근무)
      </label>
      {breakAvailable && (
        <ExtraBreakField
          fieldId={fieldId}
          checked={form.extraBreak}
          breakStart={form.breakStart}
          breakEnd={form.breakEnd}
          error={breakError}
          onChange={onChange}
        />
      )}
      {pairSupportAvailable && (
        <PairSupportField
          checked={form.pairSupport}
          partners={pairPartners}
          onChange={(checked) => onChange("pairSupport", checked)}
        />
      )}
      {calculation && calculation.rawMinutes > 0 && (
        <div className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800">
          {calculation.label}
          {calculation.bonusHours > 0 && <InfoTip termKey="가산" className="ml-1" />}
          {calculation.breakMinutes > 0 && (
            <p className="mt-1 text-xs">
              근무 {fmtH(calculation.rawMinutes)} − 휴게 {fmtH(calculation.breakMinutes)}
              {designatedBreak.breakStart && !breakError &&
                ` (휴게 ${designatedBreak.breakStart}~${designatedBreak.breakEnd}, 법정 최소 ${fmtH(calcBreakMinutes(calculation.rawMinutes, form.service))})`}
            </p>
          )}
          {dayCapApplied && <p className="mt-1 text-xs text-amber-700">같은 근무자의 같은 날 활동지원·자부담 가산은 합산 일 4시간까지만 인정되어 가산이 조정됐습니다.</p>}
        </div>
      )}
      <div>
        <label htmlFor={`${fieldId}-note`} className="form-label">메모</label>
        <input id={`${fieldId}-note`} type="text" value={form.note} onChange={(event) => onChange("note", event.target.value)} className="form-input" placeholder="선택사항" />
      </div>
      <div className="flex items-center justify-between pt-2">
        {state.mode === "edit" && <Button variant="danger" size="sm" onClick={onDelete} disabled={isSaving}>삭제</Button>}
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>취소</Button>
          <Button size="sm" onClick={onSave} disabled={isSaving}>{isSaving ? "저장 중..." : "저장"}</Button>
        </div>
      </div>
    </div>
  );
}

function PairSupportField({ checked, partners, onChange }: {
  checked: boolean;
  partners: PairSupportPartnerView[];
  onChange: (checked: boolean) => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-1">
        <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 text-base">
          <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-5 accent-primary" />
          2인 동시 지원 (예외)
        </label>
        <InfoTip termKey="두명지원" />
      </div>
      {checked && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning" role="status">
          <p className="font-semibold">⚠ 예외 근무: 같은 시간에 이 대상자에게 지원인력 2명이 함께 배정됩니다.</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>두 근무 모두 시간이 차감됩니다 (예: 2시간 × 2명 = 4시간).</li>
            <li>두 지원인력은 이 시간에 다른 대상자를 지원할 수 없습니다.</li>
            {partners.length === 0 ? (
              <li>아직 함께 지원할 근무가 없습니다. 두 번째 지원인력 근무를 넣을 때도 이 칸을 체크하세요.</li>
            ) : partners.map((partner) => (
              <li key={partner.id}>
                함께 지원: {partner.workerName} {partner.startTime}~{partner.endTime} ({partner.service})
                {!partner.marked && " — 이 근무도 2인 동시 지원으로 함께 표시됩니다."}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ExtraBreakField({ fieldId, checked, breakStart, breakEnd, error, onChange }: {
  fieldId: string;
  checked: boolean;
  breakStart: string;
  breakEnd: string;
  error?: string;
  onChange: (key: keyof ScheduleFormState, value: string | boolean) => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-1">
        <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 text-base">
          <input type="checkbox" checked={checked} onChange={(event) => onChange("extraBreak", event.target.checked)} className="size-5 accent-primary" />
          휴게시간 추가
        </label>
        <InfoTip termKey="휴게추가" />
      </div>
      {checked && (
        <div className="space-y-1">
          <div className="flex gap-2">
            <TimeField id={`${fieldId}-break-start`} label="휴게 시작" value={breakStart} invalid={Boolean(error)} onChange={(value) => onChange("breakStart", value)} />
            <TimeField id={`${fieldId}-break-end`} label="휴게 종료" value={breakEnd} invalid={Boolean(error)} onChange={(value) => onChange("breakEnd", value)} />
          </div>
          <p className="text-sm text-muted-foreground">그날 휴게 전체 시간을 적어 주세요(법정 휴게 포함). 자정을 넘는 근무는 다음 날 시각을 그대로 적습니다.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}

function TimeField({ id, label, value, invalid, onChange }: { id: string; label: string; value: string; invalid: boolean; onChange: (value: string) => void }) {
  return <div className="flex-1"><label htmlFor={id} className="form-label">{label}</label><TimeInput id={id} value={value} onChange={onChange} className="form-input" aria-invalid={invalid ? "true" : undefined} /></div>;
}
