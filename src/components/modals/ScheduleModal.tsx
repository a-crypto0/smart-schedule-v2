// src/components/modals/ScheduleModal.tsx
"use client";
import { useEffect, useId, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { SERVICES } from "@/constants";
import { saveSchedule, deleteSchedule, fetchSchedulesForMutationDate, fetchSchedulesForYearValidation } from "@/services/schedule.service";
import { checkWorkerOverlap, checkClientOverlap } from "@/domain/schedule/overlap";
import {
  applyTypeADayBonusContext,
  calcWork,
  getDailyLimitHours,
  getSeniorSessionCount,
  isDailyLimitHard,
  isTypeABonusService,
} from "@/domain/schedule/workCalculation";
import { calcCareCoachAnnualStats } from "@/domain/client/carryover";
import { suggestWorkers, type WorkerSuggestion } from "@/domain/schedule/workerSuggestion";
import { useAuth } from "@/lib/auth-context";
import { isAssignedToClient } from "@/domain/access/permissions";
import { canEditScheduling, hasRole } from "@/domain/access/roles";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { InfoTip } from "@/components/ui/InfoTip";
import toast from "react-hot-toast";
import type { Schedule, ScheduleModalState, ScheduleWriteInput, Client, Worker } from "@/types";

interface Props {
  state: ScheduleModalState;
  clients: Client[];
  workers: Worker[];
  holidays: Set<string>;
  allMonthSchedules: Schedule[];    // 이번달 전체 (돌봄코치 연간 합산용)
  onClose: () => void;
  // 수정 성공 시 편집 직전 문서를 부모에 전달 — 세션 실행취소 스택에 쌓기 위함
  onEdited?: (before: Schedule) => void;
}

export function ScheduleModal({ state, clients, workers, holidays, allMonthSchedules, onClose, onEdited }: Props) {
  const { user } = useAuth();
  const fieldId = useId();
  const [isSaving, setIsSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<WorkerSuggestion[] | null>(null);
  // 검증 실패를 토스트 대신 필드 옆에 고정 표시 — 놓쳐도 다시 읽을 수 있게 한다
  const [errors, setErrors] = useState<{
    client?: string; worker?: string; time?: string; form?: string;
  }>({});
  const [form, setForm] = useState<{
    date: string; clientId: string; service: string; workerId: string;
    startTime: string; endTime: string; isOvernightEnd: boolean; note: string;
  }>({
    date: "", clientId: "", service: SERVICES[0], workerId: "",
    startTime: "09:00", endTime: "12:00", isOvernightEnd: false, note: "",
  });

  useEffect(() => {
    setErrors({});
    if (state.data) {
      setForm({
        date: state.data.date ?? state.date ?? "",
        clientId: state.data.clientId,
        service: state.data.service,
        workerId: state.data.workerId,
        startTime: state.data.startTime,
        endTime: state.data.endTime,
        isOvernightEnd: state.data.isOvernightEnd ?? false,
        note: state.data.note,
      });
    } else {
      // 달력에서 대상자 1명을 선택한 상태로 추가하면 그 대상자를 미리 채운다.
      // (추가 모달은 canWriteSelectedClient일 때만 열리므로 프리셋은 항상 담당/선택 가능한 대상자다)
      setForm({
        date: state.date ?? "", clientId: state.presetClientId ?? "", service: SERVICES[0], workerId: "",
        startTime: "09:00", endTime: "12:00", isOvernightEnd: false, note: "",
      });
    }
  }, [state]);

  // 배정 조건이 바뀌면 이전 추천 결과는 무효화
  useEffect(() => {
    setSuggestions(null);
  }, [form.date, form.clientId, form.service, form.startTime, form.endTime, form.isOvernightEnd]);

  // 실시간 계산 미리보기 — hooks는 항상 early return 전에 호출해야 함
  // 활동지원·자부담은 같은 근무자·같은 날짜의 가산 일 4h 캡 공유(활동지원 우선)까지 반영
  const calcPreview = useMemo(() => {
    if (!form.date) return null;
    const splitBonusAtMidnight =
      clients.find((c) => c.id === form.clientId)?.splitBonusAtMidnight ?? false;
    const base = calcWork(
      { date: form.date, startTime: form.startTime, endTime: form.endTime,
        service: form.service, isOvernightEnd: form.isOvernightEnd, splitBonusAtMidnight },
      holidays,
    );
    if (!isTypeABonusService(form.service) || !form.workerId) {
      return { result: base, dayCapApplied: false };
    }
    const sameDaySchedules = allMonthSchedules.filter((s) =>
      s.workerId === form.workerId &&
      s.date === form.date &&
      isTypeABonusService(s.service) &&
      s.id !== state.data?.id,
    );
    if (sameDaySchedules.length === 0) return { result: base, dayCapApplied: false };
    const result = applyTypeADayBonusContext(
      base,
      { id: state.data?.id, workerId: form.workerId, date: form.date,
        startTime: form.startTime, endTime: form.endTime,
        isOvernightEnd: form.isOvernightEnd, service: form.service, splitBonusAtMidnight },
      sameDaySchedules,
      holidays,
    );
    return { result, dayCapApplied: result.bonusMinutes < base.bonusMinutes };
  }, [form.date, form.startTime, form.endTime, form.service, form.isOvernightEnd, form.workerId,
      form.clientId, clients, state.data?.id, allMonthSchedules, holidays]);
  const calcResult = calcPreview?.result ?? null;

  if (!state.isOpen || !state.date) return null;

  const handleSave = async () => {
    if (isSaving) return;
    if (!user) {
      setErrors({ form: "로그인이 필요합니다." });
      return;
    }

    // 권한 체크: 운영 편집 권한(admin/staff)이 없으면 불가
    if (!canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }

    // 입력 검증은 한 번에 모두 표시 — 하나 고치면 또 다른 오류가 나오는 반복을 막는다
    const inputErrors: typeof errors = {};
    if (!form.date) inputErrors.form = "날짜를 선택해주세요.";
    if (!form.clientId) inputErrors.client = "대상자를 선택해주세요.";
    if (!form.workerId) inputErrors.worker = "지원인력을 선택해주세요.";
    if (!form.isOvernightEnd && form.startTime >= form.endTime) {
      inputErrors.time = "종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 '익일 종료'를 체크해주세요.";
    }
    if (Object.keys(inputErrors).length > 0) {
      setErrors(inputErrors);
      return;
    }

    const client = clients.find((c) => c.id === form.clientId);
    const worker = workers.find((w) => w.id === form.workerId);
    if (!client || !worker || !calcResult) return;
    let validationSchedules: Schedule[];
    try {
      validationSchedules = await fetchSchedulesForMutationDate(form.date);
    } catch {
      setErrors({ form: "중복 검사를 위한 근무 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요." });
      return;
    }

    // 권한 체크: admin/staff는 담당 대상자만 수정 가능
    const isAssigned = isAssignedToClient(user, form.clientId, clients);
    if (!isAssigned) {
      setErrors({ form: "담당하지 않는 대상자의 일정을 수정할 수 없습니다." });
      return;
    }

    // 돌봄코치 연간 한도 체크 (하드 리밋)
    if (form.service === "돌봄코치") {
      const annualLimit = client.돌봄코치AnnualLimit ?? 240;
      const annualSchedules = await fetchSchedulesForYearValidation(new Date(form.date).getFullYear());
      const { remainingAnnual } = calcCareCoachAnnualStats(
        form.clientId,
        annualLimit,
        [],
        annualSchedules.filter((s) => s.id !== state.data?.id),
        new Date(form.date).getFullYear(),
      );
      if (remainingAnnual - calcResult.effectiveHours < 0) {
        setErrors({ form: `연간 한도 ${annualLimit}시간을 초과합니다. (남은 시간 ${remainingAnnual.toFixed(1)}시간)` });
        return;
      }
    }

    // 시니어 월-금 회차 한도 체크 (소프트 리밋)
    if (form.service === "시니어") {
      const year = new Date(form.date).getFullYear();
      const month = new Date(form.date).getMonth() + 1;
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
      const todayHours = validationSchedules
        .filter((s) =>
          s.id !== state.data?.id &&
          s.date === form.date &&
          s.workerId === form.workerId &&
          s.service === form.service
        )
        .reduce((sum, s) => sum + (s.hours ?? 0), 0);
      const newHours = calcResult.effectiveHours;
      if (todayHours + newHours > limitH) {
        const msg = `일일 ${limitH}시간을 초과합니다. (현재 ${todayHours}시간 + 신규 ${newHours.toFixed(1)}시간)`;
        if (isDailyLimitHard(form.service)) {
          setErrors({ form: msg });
          return;
        }
        toast(msg, { icon: "⚠️" });
        hasWarning = true;
      }
    }

    const slots = validationSchedules.map((s) => ({
      date: s.date,
      startTime: s.startTime, endTime: s.endTime,
      isOvernightEnd: s.isOvernightEnd,
      workerId: s.workerId, clientId: s.clientId,
      service: s.service, id: s.id,
    }));
    const newSlot = {
      date: form.date,
      startTime: form.startTime, endTime: form.endTime,
      isOvernightEnd: form.isOvernightEnd,
      workerId: form.workerId, clientId: form.clientId,
      service: form.service, id: state.data?.id,
    };
    const workerConflict = checkWorkerOverlap(newSlot, slots);
    if (workerConflict.hasOverlap) { setErrors({ form: workerConflict.message }); return; }
    const clientConflict = checkClientOverlap(newSlot, slots);
    if (clientConflict.hasOverlap) { setErrors({ form: clientConflict.message }); return; }

    setErrors({});
    setIsSaving(true);
    try {
      const scheduleData = {
        date: form.date,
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

      // 수정이면 편집 직전 스냅샷을 부모에 넘겨 실행취소 스택에 쌓는다(추가·삭제는 제외)
      if (state.mode === "edit" && state.data) onEdited?.(state.data);
      toast.success(state.mode === "create" ? "근무가 추가됐습니다." : "수정됐습니다.");
      onClose();
    } catch (error) {
      // 모달 안에 고정 표시 — 토스트가 사라져도 실패 사유를 다시 읽을 수 있다
      setErrors({ form: scheduleErrorMessage(error, "저장 중 오류가 발생했습니다.") });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!state.data?.id || !user || isSaving) return;

    // 권한 체크
    if (!canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }

    const isAssigned = isAssignedToClient(user, state.data.clientId, clients);
    if (!isAssigned) {
      setErrors({ form: "담당하지 않는 대상자의 일정을 삭제할 수 없습니다." });
      return;
    }

    if (!confirm("이 근무를 삭제하시겠습니까?")) return;
    setIsSaving(true);
    // 되돌리기용 스냅샷 — 삭제 후 8초 안에 같은 내용으로 재등록할 수 있다(서버가 겹침·한도 재검증)
    const snapshot: Omit<ScheduleWriteInput, "id"> = {
      date: state.data.date,
      clientId: state.data.clientId,
      service: state.data.service,
      workerId: state.data.workerId,
      startTime: state.data.startTime,
      endTime: state.data.endTime,
      note: state.data.note,
      ...(state.data.isOvernightEnd && { isOvernightEnd: true }),
    };
    try {
      await deleteSchedule(state.data.id);

      toast.success(
        (t) => (
          <span className="flex items-center gap-3">
            삭제됐습니다.
            <button
              type="button"
              className="shrink-0 font-semibold text-primary underline underline-offset-2"
              onClick={async () => {
                toast.dismiss(t.id);
                try {
                  await saveSchedule(snapshot);
                  toast.success("근무를 복구했습니다.");
                } catch (error) {
                  toast.error(scheduleErrorMessage(error, "복구하지 못했습니다. 다시 등록해주세요."));
                }
              }}
            >
              되돌리기
            </button>
          </span>
        ),
        { duration: 8000 },
      );
      onClose();
    } catch (error) {
      setErrors({ form: scheduleErrorMessage(error, "삭제 중 오류가 발생했습니다.") });
    } finally {
      setIsSaving(false);
    }
  };

  // 필드를 고치기 시작하면 해당 필드 오류와 폼 오류를 지운다
  const ERROR_KEY_BY_FIELD: Record<string, "client" | "worker" | "time" | undefined> = {
    clientId: "client", workerId: "worker",
    startTime: "time", endTime: "time", isOvernightEnd: "time",
  };
  const set = (k: string, v: string | boolean) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => {
      if (!e.form && !e[ERROR_KEY_BY_FIELD[k] ?? "form"]) return e;
      const next = { ...e, form: undefined };
      const fieldKey = ERROR_KEY_BY_FIELD[k];
      if (fieldKey) next[fieldKey] = undefined;
      return next;
    });
  };

  // 사회복지사(관리자 권한 없음)는 담당 대상자만 선택 가능
  const availableClients =
    hasRole(user, "staff") && !hasRole(user, "admin")
      ? clients.filter((c) => c.assignedStaffIds?.includes(user!.uid!))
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

  // 자동 배치 추천 — 가능 여부 + 당일 부하 기준으로 지원인력 추천
  const handleSuggest = async () => {
    if (suggesting) return;
    if (!form.clientId) { toast.error("대상자를 먼저 선택해주세요."); return; }
    if (availableWorkers.length === 0) { toast.error("배정 가능한 지원인력이 없습니다."); return; }
    if (!form.isOvernightEnd && form.startTime >= form.endTime) {
      toast.error("종료 시간은 시작 시간보다 이후여야 합니다.");
      return;
    }
    setSuggesting(true);
    try {
      const daySchedules = await fetchSchedulesForMutationDate(form.date);
      const ranked = suggestWorkers(availableWorkers, daySchedules, {
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        isOvernightEnd: form.isOvernightEnd,
        clientId: form.clientId,
        service: form.service,
        excludeScheduleId: state.data?.id,
      });
      setSuggestions(ranked);
      const best = ranked.find((r) => r.available);
      if (best) {
        setForm((f) => ({ ...f, workerId: best.worker.id }));
        toast.success(`추천: ${best.worker.name} (당일 ${best.dailyHours.toFixed(1)}h 배정)`);
      } else {
        toast("해당 시간에 배정 가능한 지원인력이 없습니다.", { icon: "⚠️" });
      }
    } catch {
      toast.error("추천 계산 중 오류가 발생했습니다.");
    } finally {
      setSuggesting(false);
    }
  };

  return (
    <Modal isOpen={state.isOpen} onClose={onClose} title={state.mode === "create" ? "근무 추가" : "근무 수정"}>
      <div className="space-y-3">
        {errors.form && (
          <p className="rounded-lg bg-destructive/10 text-destructive text-sm px-3 py-2.5" role="alert">
            {errors.form}
          </p>
        )}
        <div>
          <label htmlFor={`${fieldId}-date`} className="form-label">날짜</label>
          <input
            id={`${fieldId}-date`}
            type="date"
            value={form.date}
            onChange={(e) => set("date", e.target.value)}
            className="form-input"
          />
          {state.mode === "edit" && form.date !== (state.data?.date ?? state.date) && (
            <p className="text-sm text-muted-foreground mt-1">저장하면 이 근무가 선택한 날짜로 이동합니다.</p>
          )}
        </div>
        <div>
          <label htmlFor={`${fieldId}-client`} className="form-label">대상자</label>
          <select id={`${fieldId}-client`} value={form.clientId} onChange={(e) => set("clientId", e.target.value)} className="form-select" aria-invalid={errors.client ? "true" : undefined}>
            <option value="">선택</option>
            {availableClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {errors.client && <p className="form-error" role="alert">{errors.client}</p>}
        </div>
        <div>
          <label htmlFor={`${fieldId}-service`} className="form-label">서비스</label>
          <select id={`${fieldId}-service`} value={form.service} onChange={(e) => set("service", e.target.value)} className="form-select">
            {SERVICES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${fieldId}-worker`} className="form-label">지원인력</label>
          <div className="flex gap-2">
            <select id={`${fieldId}-worker`} value={form.workerId} onChange={(e) => set("workerId", e.target.value)} className="form-select flex-1 disabled:opacity-50 disabled:cursor-not-allowed" disabled={!form.clientId} aria-invalid={errors.worker ? "true" : undefined}>
              <option value="">선택</option>
              {availableWorkers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleSuggest}
              disabled={!form.clientId || suggesting}
              title="해당 시간에 배정 가능하고 당일 근무가 적은 지원인력을 추천합니다"
            >
              {suggesting ? "추천 중..." : "자동 추천"}
            </Button>
          </div>
          {!form.clientId && <p className="text-sm text-muted-foreground mt-1">대상자를 먼저 선택해주세요.</p>}
          {form.clientId && availableWorkers.length === 0 && (
            <p className="form-error" role="alert">
              이 대상자에게 배정된 지원인력이 없습니다. 설정 → 대상자에서 담당 인력을 지정한 뒤 근무를 등록할 수 있습니다.
            </p>
          )}
          {errors.worker && <p className="form-error" role="alert">{errors.worker}</p>}
          {suggestions && suggestions.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.slice(0, 5).map((s) => (
                <button
                  key={s.worker.id}
                  type="button"
                  onClick={() => set("workerId", s.worker.id)}
                  className={`px-2 py-1.5 rounded text-xs border transition ${
                    form.workerId === s.worker.id
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-gray-200 bg-white text-gray-600 hover:border-blue-300"
                  } ${s.available ? "" : "opacity-50"}`}
                  title={s.available ? "해당 시간 배정 가능" : "해당 시간에 다른 근무와 겹침"}
                >
                  {s.available ? "✅" : "⛔"} {s.worker.name} · {s.dailyHours.toFixed(1)}h
                </button>
              ))}
            </div>
          )}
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
          {errors.time && <p className="form-error" role="alert">{errors.time}</p>}
        </div>
        <label className="flex items-center gap-2 text-base cursor-pointer select-none min-h-[44px]">
          <input
            type="checkbox"
            checked={form.isOvernightEnd}
            onChange={(e) => set("isOvernightEnd", e.target.checked)}
            className="w-5 h-5 accent-primary"
          />
          익일 종료 (야간 근무)
        </label>

        {/* 계산 미리보기 */}
        {calcResult && calcResult.rawMinutes > 0 && (
          <div className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800">
            {calcResult.label}
            {calcResult.bonusHours > 0 && <InfoTip termKey="가산" className="ml-1" />}
            {calcPreview?.dayCapApplied && (
              <p className="mt-1 text-xs text-amber-700">
                같은 근무자의 같은 날 활동지원·자부담 가산은 합산 일 4시간까지만 인정되어 가산이 조정됐습니다.
              </p>
            )}
          </div>
        )}

        <div>
          <label htmlFor={`${fieldId}-note`} className="form-label">메모</label>
          <input id={`${fieldId}-note`} type="text" value={form.note} onChange={(e) => set("note", e.target.value)} className="form-input" placeholder="선택사항" />
        </div>
        {/* 저장/삭제 실패 사유 — 토스트와 달리 사라지지 않고 남는다 */}
        {errors.form && (
          <div role="alert" className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-sm text-destructive">
            {errors.form}
          </div>
        )}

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
