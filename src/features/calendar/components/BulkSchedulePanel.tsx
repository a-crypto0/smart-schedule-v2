// src/features/calendar/components/BulkSchedulePanel.tsx
// 고른 날짜에 같은 근무를 한꺼번에 만들거나, 고른 날짜의 근무 값을 한꺼번에 고친다.
// 엑셀에서 여러 셀을 골라 같은 값을 넣는 동작을 근무표로 옮긴 것.
//
// 계획(무엇이 들어가고 무엇이 왜 빠지는지)은 domain/schedule/bulkSchedulePlan이 정한다 —
// 이 파일은 폼·미리보기·저장 호출만 한다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { VACANT_WORKER_ID, VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { describeSoftDailyLimitHits } from "@/domain/schedule/dailyLimitWarning";
import { validateScheduleForm } from "@/domain/schedule/scheduleFormValidation";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import {
  buildBulkCreatePlan,
  buildBulkEditPlan,
  hasBulkEditChanges,
  type BulkEditChanges,
  type BulkPlan,
  type BulkSkipReason,
} from "@/domain/schedule/bulkSchedulePlan";
import { scheduleWriteEditorOf } from "@/domain/schedule/scheduleSaveValidation";
import { getAssignableClients, getAssignableWorkers } from "@/domain/access/permissions";
import { saveSchedulesBatch } from "@/services/schedule.service";
import { announceCreated, DirectSaveNotice } from "@/features/calendar/components/justCreatedSchedules";
import { fetchSchedulesForRangeValidation } from "@/services/schedule-queries.service";
import toast from "react-hot-toast";
import { describeOperationError } from "@/utils/operationError";
import type { AppUser, Client, Schedule, Worker } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";

export type BulkMode = "create" | "edit";

interface Props {
  mode: BulkMode;
  /** 고른 날짜(오름차순) */
  selectedDates: string[];
  /** 고른 날짜 안의, 화면 필터를 통과한 근무 — 일괄 수정 대상 */
  editTargets: Schedule[];
  clients: Client[];
  workers: Worker[];
  holidaySet: Set<string>;
  user: AppUser | null;
  validationScope: string[] | null;
  /** 대상자를 1명만 선택한 상태면 미리 채운다(달력 필터와 같은 규칙) */
  presetClientId?: string;
  onClose: () => void;
}

interface FormState {
  clientId: string;
  service: string;
  workerId: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  note: string;
}

/** 일괄 수정에서 "이 항목을 바꾼다"고 체크한 것들 */
type EditableField = "service" | "worker" | "time" | "note";

const EDIT_FIELD_LABELS: Record<EditableField, string> = {
  service: "서비스",
  worker: "지원인력",
  time: "시작·종료 시각",
  note: "메모",
};

/** 건너뛴 이유별 안내 — 미리보기 줄(`line`)과 저장 뒤 알림(`short`). 순서가 곧 표시 순서다. */
const SKIP_TEXT: Record<BulkSkipReason, { line: (count: number) => string; short: string; tone: string }> = {
  conflict: { line: (n) => `기존 근무와 겹쳐 ${n}건 건너뜀`, short: "충돌", tone: "text-destructive" },
  dailyLimit: { line: (n) => `일일 한도를 넘어 ${n}건 건너뜀`, short: "한도 초과", tone: "text-amber-600" },
  assignment: { line: (n) => `담당이 아니거나 사용 중지된 지원인력·대상자라 ${n}건 건너뜀`, short: "담당 아님", tone: "text-destructive" },
  annualLimit: { line: (n) => `돌봄코치 연간 한도 때문에 ${n}건 건너뜀`, short: "연간 한도", tone: "text-amber-600" },
  pairSupport: {
    line: (n) => `2인 동시 지원 근무라 ${n}건 건너뜀 — 서비스는 근무 창에서 바꾸세요`,
    short: "2인 지원",
    tone: "text-destructive",
  },
};

export function BulkSchedulePanel({
  mode, selectedDates, editTargets, clients, workers, holidaySet,
  user, validationScope, presetClientId, onClose,
}: Props) {
  const [validationSchedules, setValidationSchedules] = useState<Schedule[]>([]);
  const [validationLoading, setValidationLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [changed, setChanged] = useState<Set<EditableField>>(() => new Set());
  const [form, setForm] = useState<FormState>(() => ({
    clientId: presetClientId ?? "",
    service: "활동지원",
    workerId: "",
    startTime: "09:00",
    endTime: "12:00",
    isOvernightEnd: false,
    note: "",
  }));

  // 겹침·한도 검증에 필요한 날짜 = **실제로 손대는 날**뿐이다(작성은 고른 날짜, 수정은 대상
  // 근무의 날짜 — 일괄 수정은 날짜를 바꾸지 않는다). 예전에는 그 달 전체를 읽었는데,
  // 무스코프 사용자(admin·coach)에겐 며칠 작업에도 월 전체(≈6,000건)가 나갔다.
  const [rangeFrom, rangeTo] = useMemo(() => {
    const dates = (mode === "create" ? selectedDates : editTargets.map((s) => s.date))
      .filter(Boolean)
      .sort();
    return [dates[0], dates.at(-1)] as [string | undefined, string | undefined];
  }, [mode, selectedDates, editTargets]);

  // 겹침·한도는 같은 대상자 또는 같은 근무자 안에서만 성립한다 — 손대는 근무의 두 축만 읽는다.
  // 예전에는 축 없이 불러 관리자에게 그 날짜들의 센터 전체(1~31일이면 ≈6,400건)가 나갔다.
  // 작성은 고른 대상자·지원인력, 수정은 대상 근무의 대상자·근무자(+바꾸려는 지원인력)다.
  const axesKey = useMemo(() => {
    const clientIds = mode === "create"
      ? (form.clientId ? [form.clientId] : [])
      : editTargets.map((schedule) => schedule.clientId);
    const workerIds = mode === "create"
      ? (form.workerId ? [form.workerId] : [])
      : [
          ...editTargets.map((schedule) => schedule.workerId),
          ...(changed.has("worker") && form.workerId ? [form.workerId] : []),
        ];
    return [
      [...new Set(clientIds.filter(Boolean))].sort().join(","),
      [...new Set(workerIds.filter((id) => !!id && !isVacantWorkerId(id)))].sort().join(","),
    ].join("|");
  }, [mode, form.clientId, form.workerId, editTargets, changed]);
  // 스코프가 있는 사용자(사회복지사)는 rules 범위 그대로 읽어 축과 무관하다 — 지원인력을 바꿀
  // 때마다 같은 범위를 다시 읽지 않도록 "대상자를 골랐는지"만 키로 쓴다.
  const fetchKey = validationScope === null ? axesKey : (axesKey.startsWith("|") ? "|" : "scoped|");

  useEffect(() => {
    let active = true;
    const [clientKey, workerKey] = fetchKey.split("|");
    // 대상자를 고르기 전(작성)에는 검사할 근무가 없다 — 아무것도 읽지 않는다.
    if (!rangeFrom || !rangeTo || !clientKey) {
      setValidationSchedules([]);
      setValidationLoading(false);
      return;
    }
    setValidationLoading(true);
    fetchSchedulesForRangeValidation(rangeFrom, rangeTo, user, validationScope, validationScope === null
      ? { clientIds: clientKey.split(","), workerIds: workerKey.split(",").filter(Boolean) }
      : undefined)
      .then((items) => { if (active) setValidationSchedules(items); })
      .catch((error) => {
        const detail = describeOperationError("fetchSchedulesForRangeValidation", error);
        if (active) toast.error(`중복 검사를 위한 근무 데이터를 불러오지 못했습니다.${detail}`);
      })
      .finally(() => { if (active) setValidationLoading(false); });
    return () => { active = false; };
  }, [rangeFrom, rangeTo, user, validationScope, fetchKey]);

  const availableClients = useMemo(() => getAssignableClients(user, clients), [clients, user]);

  // 선택한 대상자에게 배정된 지원인력만(모달과 같은 규칙). 수정 모드는 대상자가 섞일 수 있어 전체.
  const availableWorkers = useMemo(() => {
    const client = mode === "create" ? clients.find((c) => c.id === form.clientId) : undefined;
    return [...getAssignableWorkers(client, workers)].sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [mode, clients, workers, form.clientId]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFormError(null);
  };

  const toggleChanged = (field: EditableField) =>
    setChanged((prev) => {
      const next = new Set(prev);
      if (next.has(field)) next.delete(field); else next.add(field);
      return next;
    });

  const editChanges = useMemo<BulkEditChanges>(() => ({
    ...(changed.has("service") && { service: form.service }),
    ...(changed.has("worker") && {
      workerId: form.workerId,
      workerName: isVacantWorkerId(form.workerId)
        ? VACANT_WORKER_NAME
        : (workers.find((w) => w.id === form.workerId)?.name ?? ""),
    }),
    ...(changed.has("time") && {
      startTime: form.startTime,
      endTime: form.endTime,
      isOvernightEnd: form.isOvernightEnd,
    }),
    ...(changed.has("note") && { note: form.note }),
  }), [changed, form, workers]);

  // 서버와 같은 판정을 돌릴 저장하는 사람 — 일괄 작업은 근무를 고칠 수 있는 사람에게만 열린다.
  const editor = useMemo(() => scheduleWriteEditorOf(user), [user]);

  const plan = useMemo<BulkPlan>(() => {
    if (!editor) return { items: [], skipped: [], softLimitHits: [] };
    const writeContext = { editor, clients, workers, existingSchedules: validationSchedules, holidaySet };
    if (mode === "create") {
      const client = clients.find((c) => c.id === form.clientId);
      if (!client || !form.workerId) return { items: [], skipped: [], softLimitHits: [] };
      return buildBulkCreatePlan({
        ...writeContext,
        dates: selectedDates,
        template: {
          clientId: client.id,
          clientName: client.name,
          service: form.service,
          workerId: form.workerId,
          workerName: isVacantWorkerId(form.workerId)
            ? VACANT_WORKER_NAME
            : (workers.find((w) => w.id === form.workerId)?.name ?? ""),
          startTime: form.startTime,
          endTime: form.endTime,
          isOvernightEnd: form.isOvernightEnd,
          note: form.note,
        },
      });
    }
    if (!hasBulkEditChanges(editChanges)) return { items: [], skipped: [], softLimitHits: [] };
    return buildBulkEditPlan({ ...writeContext, targets: editTargets, changes: editChanges });
  }, [editor, mode, clients, workers, form, selectedDates, editTargets, editChanges, validationSchedules, holidaySet]);

  const skipCounts = (Object.keys(SKIP_TEXT) as BulkSkipReason[])
    .map((reason) => ({ reason, count: plan.skipped.filter((skip) => skip.reason === reason).length }))
    .filter(({ count }) => count > 0);
  // 소프트 한도는 건너뛰지 않고 저장된다 — 몇 건이 넘는지만 알린다.
  const softLimitText = describeSoftDailyLimitHits(plan.softLimitHits);
  const overBatch = plan.items.length > MAX_SCHEDULE_BATCH_SIZE;

  const handleSave = async () => {
    if (saving) return;
    if (mode === "create") {
      // 시각 역전·빈 칸을 한 번에 보여준다(모달과 같은 검증 함수).
      const errors = validateScheduleForm({
        date: selectedDates[0] ?? "",
        clientId: form.clientId,
        workerId: form.workerId,
        startTime: form.startTime,
        endTime: form.endTime,
        isOvernightEnd: form.isOvernightEnd,
      });
      const message = errors.form ?? errors.client ?? errors.worker ?? errors.time;
      if (message) { setFormError(message); return; }
    } else if (!hasBulkEditChanges(editChanges)) {
      setFormError("바꿀 항목을 하나 이상 선택해주세요.");
      return;
    }
    if (plan.items.length === 0) {
      setFormError(mode === "create"
        ? "선택한 날짜 전부가 기존 근무와 겹치거나 한도를 넘습니다."
        : "값이 실제로 바뀌는 근무가 없습니다.");
      return;
    }
    if (overBatch) {
      setFormError(`한 번에 ${MAX_SCHEDULE_BATCH_SIZE}건까지 저장할 수 있습니다. 날짜를 나눠 진행해주세요.`);
      return;
    }

    setSaving(true);
    try {
      const createdIds = await saveSchedulesBatch(plan.items);
      const skipped = skipCounts.map(({ reason, count }) => `${SKIP_TEXT[reason].short} ${count}건`).join(", ");
      announceCreated(`${plan.items.length}건을 ${mode === "create" ? "생성" : "수정"}했습니다.${skipped ? ` (${skipped} 건너뜀)` : ""}`, createdIds);
      onClose();
    } catch (error) {
      const message = apiErrorText(error, "알 수 없는 오류");
      setFormError(`저장 중 오류가 발생했습니다: ${message}`);
    } finally {
      setSaving(false);
    }
  };

  const isCreate = mode === "create";
  const showField = (field: EditableField) => isCreate || changed.has(field);

  return (
    <div className="no-print fixed inset-y-0 right-0 z-40 flex w-80 max-w-[90vw] flex-col border-l border-border bg-card shadow-2xl">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h3 className="text-sm font-semibold text-foreground">
          {isCreate ? "일괄 작성" : "일괄 수정"} — {selectedDates.length}일 선택
        </h3>
        <button onClick={onClose} aria-label="일괄 작업 패널 닫기" className="text-lg leading-none text-muted-foreground hover:text-foreground">×</button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        <DirectSaveNotice creates={isCreate} />
        {formError && <p className="rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive" role="alert">{formError}</p>}

        {!isCreate && (
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-xs font-medium text-foreground">바꿀 항목을 고르세요</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              체크한 항목만 덮어씁니다. 나머지는 근무마다 지금 값이 그대로 남습니다.
            </p>
            <div className="mt-2 space-y-1.5">
              {(Object.keys(EDIT_FIELD_LABELS) as EditableField[]).map((field) => (
                <label key={field} className="flex min-h-8 cursor-pointer select-none items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={changed.has(field)}
                    onChange={() => toggleChanged(field)}
                    className="size-4 accent-primary"
                  />
                  {EDIT_FIELD_LABELS[field]}
                </label>
              ))}
            </div>
          </div>
        )}

        {isCreate && (
          <div>
            <label htmlFor="bulk-client" className="form-label">대상자</label>
            <select id="bulk-client" value={form.clientId} onChange={(e) => update("clientId", e.target.value)} className="form-select">
              <option value="">선택</option>
              {availableClients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
            </select>
          </div>
        )}

        {showField("service") && (
          <div>
            <label htmlFor="bulk-service" className="form-label">서비스</label>
            <select id="bulk-service" value={form.service} onChange={(e) => update("service", e.target.value)} className="form-select">
              {SERVICE_NAMES.map((service) => <option key={service} value={service}>{service}</option>)}
            </select>
          </div>
        )}

        {showField("worker") && (
          <div>
            <label htmlFor="bulk-worker" className="form-label">지원인력</label>
            <select
              id="bulk-worker"
              value={form.workerId}
              onChange={(e) => update("workerId", e.target.value)}
              className="form-select disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isCreate && !form.clientId}
            >
              <option value="">선택</option>
              <option value={VACANT_WORKER_ID}>공백 (미배정)</option>
              {availableWorkers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
            </select>
            {isCreate && !form.clientId && <p className="mt-1 text-sm text-muted-foreground">대상자를 먼저 선택해주세요.</p>}
          </div>
        )}

        {showField("time") && (
          <>
            <div className="flex gap-2">
              <div className="flex-1">
                <label htmlFor="bulk-start" className="form-label">시작</label>
                <TimeInput id="bulk-start" value={form.startTime} onChange={(value) => update("startTime", value)} className="form-input" />
              </div>
              <div className="flex-1">
                <label htmlFor="bulk-end" className="form-label">종료</label>
                <TimeInput id="bulk-end" value={form.endTime} onChange={(value) => update("endTime", value)} className="form-input" />
              </div>
            </div>
            <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 text-base">
              <input type="checkbox" checked={form.isOvernightEnd} onChange={(e) => update("isOvernightEnd", e.target.checked)} className="size-5 accent-primary" />
              익일 종료 (야간 근무)
            </label>
          </>
        )}

        {showField("note") && (
          <div>
            <label htmlFor="bulk-note" className="form-label">메모</label>
            <input id="bulk-note" type="text" value={form.note} onChange={(e) => update("note", e.target.value)} className="form-input" placeholder="선택사항" />
          </div>
        )}

        {!isCreate && editTargets.length === 0 && (
          <p className="text-xs text-muted-foreground">선택한 날짜에 수정할 근무가 없습니다.</p>
        )}

        <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
          <p className="text-foreground">
            {isCreate ? "생성" : "수정"} 예정 <b>{plan.items.length}건</b>
            {!isCreate && <span className="text-muted-foreground"> / 대상 {editTargets.length}건</span>}
          </p>
          {skipCounts.map(({ reason, count }) => (
            <p key={reason} className={`mt-0.5 ${SKIP_TEXT[reason].tone}`}>{SKIP_TEXT[reason].line(count)}</p>
          ))}
          {softLimitText && <p className="mt-0.5 text-warning">⚠️ {softLimitText} — 저장은 됩니다</p>}
          {overBatch && (
            <p className="mt-0.5 text-destructive">한 번에 {MAX_SCHEDULE_BATCH_SIZE}건까지만 저장할 수 있습니다.</p>
          )}
        </div>
      </div>

      <div className="space-y-2 border-t border-border px-4 py-3">
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1" disabled={saving}>취소</Button>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={validationLoading || saving || plan.items.length === 0 || overBatch}
            className="flex-1"
          >
            {validationLoading ? "검증 중..." : saving ? "저장 중..." : `${plan.items.length}건 저장`}
          </Button>
        </div>
      </div>
    </div>
  );
}
