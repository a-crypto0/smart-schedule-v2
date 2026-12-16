// src/features/calendar/modals/ScheduleModal.tsx
// 근무 창 — 입력 상태(`useScheduleForm`)·계산 미리보기(`useScheduleCalcPreview`)·2인 지원 짝 미리보기·저장(`useScheduleSave`)·
// 삭제와 되돌리기(`useScheduleDelete`)·자동 추천(`useWorkerSuggestion`)·근무 불가 알림(`useWorkerUnavailability`)을 엮어
// `ScheduleForm`에 넘긴다(A5-052 · B1 3-C).
"use client";
import { useId, useMemo } from "react";
import { Modal } from "@/components/ui/Modal";
import { createLiveScheduleEditorApi, type ScheduleEditorApi } from "@/services/schedule.service";
import { useAuth } from "@/lib/auth-context";
import { getAssignableClients, getAssignableWorkers } from "@/domain/access/permissions";
import { useValidationClientScope } from "@/features/calendar/components/useValidationClientScope";
import { findPairSupportPartners } from "@/domain/schedule/pairSupport";
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import type { ScheduleContent } from "@/domain/schedule/undoPrecondition";
import type { Schedule, ScheduleModalState, Client, Worker } from "@/types";
import { ScheduleForm, type PairSupportPartnerView, type WorkerUnavailableView } from "@/features/calendar/modals/ScheduleForm";
import { useScheduleCalcPreview } from "@/features/calendar/modals/useScheduleCalcPreview";
import { useScheduleDelete } from "@/features/calendar/modals/useScheduleDelete";
import { useScheduleForm } from "@/features/calendar/modals/useScheduleForm";
import { useScheduleSave } from "@/features/calendar/modals/useScheduleSave";
import { useWorkerSuggestion } from "@/features/calendar/modals/useWorkerSuggestion";
import { useWorkerUnavailability } from "@/features/calendar/modals/useWorkerUnavailability";

interface Props {
  state: ScheduleModalState;
  clients: Client[];
  workers: Worker[];
  holidays: Set<string>;
  allMonthSchedules: Schedule[];    // 달력이 받아 둔 이번 달 근무 — 가산 4h 캡·2인 짝·시니어 회차 미리보기용(선택한 대상자 것뿐)
  onClose: () => void;
  // 수정 성공 시 편집 직전 문서를 부모에 전달 — 세션 실행취소 스택에 쌓기 위함
  onEdited?: (before: Schedule, written: ScheduleContent) => void;
  // 시나리오 편집 시 스냅샷 기반 쓰기/검증 조회로 주입 교체(기본은 실제 서버 경로)
  editorApi?: ScheduleEditorApi;
}

export function ScheduleModal({ state, clients, workers, holidays, allMonthSchedules, onClose, onEdited, editorApi }: Props) {
  const { user } = useAuth();
  // 검증 조회는 rules 읽기 범위와 같은 스코프를 걸어야 한다(무스코프면 staff는 쿼리 전체가 거부됨).
  const validationScope = useValidationClientScope(user, clients);
  const liveApi = useMemo(() => createLiveScheduleEditorApi(user, validationScope), [user, validationScope]);
  const api = editorApi ?? liveApi;
  const fieldId = useId();
  // hooks는 항상 early return 전에 호출해야 함
  const { form, errors, setErrors, setField, pickWorker } = useScheduleForm(state);
  const { calcResult, dayCapApplied } = useScheduleCalcPreview({
    user, form, editing: state.data, clients, holidays, allMonthSchedules,
  });

  // 2인 동시 지원 — 허용 서비스가 아니면 체크가 남아 있어도 없는 것으로 본다(체크박스도 감춘다).
  const pairSupportAvailable = allowsPairSupport(form.service);
  const pairSupport = form.pairSupport && pairSupportAvailable;
  // 짝 미리보기는 이미 받아 둔 이번 달 근무로 한다(읽기 없음). 저장 때는 검증 조회로 다시 판정한다.
  const pairPartners = useMemo<PairSupportPartnerView[]>(() => {
    if (!pairSupport || !form.date || !form.clientId) return [];
    const target = {
      id: state.data?.id, date: form.date, startTime: form.startTime, endTime: form.endTime,
      isOvernightEnd: form.isOvernightEnd, workerId: form.workerId, clientId: form.clientId, service: form.service,
    };
    return findPairSupportPartners(target, allMonthSchedules).map((partner) => ({
      id: partner.id,
      workerName: partner.workerName,
      startTime: partner.startTime,
      endTime: partner.endTime,
      service: partner.service,
      marked: partner.pairSupport === true,
    }));
  }, [pairSupport, form.date, form.clientId, form.startTime, form.endTime, form.isOvernightEnd,
      form.workerId, form.service, state.data?.id, allMonthSchedules]);

  // 선택한 대상자와 연결된 지원인력만 표시 (이름순 정렬) — 자동 추천도 이 목록·순서로 읽는다.
  const availableWorkers = useMemo(() => [
    ...getAssignableWorkers(form.clientId ? clients.find((c) => c.id === form.clientId) : undefined, workers),
  ].sort((a, b) => a.name.localeCompare(b.name, "ko")), [form.clientId, clients, workers]);

  // 저장(검증 조회 → 서버와 같은 판정 → 짝 먼저 보내기 → 실행 취소·토스트)은 useScheduleSave가 맡는다(A5-052).
  const { isSaving, save: handleSave, runLocked } = useScheduleSave({
    user, api, state, form, pairSupport, calcResult, clients, workers, holidays, allMonthSchedules,
    setErrors, onClose, onEdited,
  });
  const handleDelete = useScheduleDelete({
    user, api, editing: state.data, clients, isSaving, runLocked, setErrors, onClose,
  });
  const { suggestions, suggesting, suggest: handleSuggest } = useWorkerSuggestion({
    api, form, editingId: state.data?.id, candidates: availableWorkers, onPick: pickWorker,
  });

  const unavailability = useWorkerUnavailability(user, form, state.isOpen);
  const workerUnavailable = useMemo<WorkerUnavailableView | null>(() => unavailability && {
    ...unavailability,
    workerName: workers.find((worker) => worker.id === form.workerId)?.name ?? state.data?.workerName ?? "지원인력",
  }, [unavailability, workers, form.workerId, state.data?.workerName]);

  if (!state.isOpen || !state.date) return null;

  // 사회복지사(관리자 권한 없음)는 담당 대상자만 선택 가능
  const availableClients = getAssignableClients(user, clients);

  return (
    <Modal isOpen={state.isOpen} onClose={onClose} title={state.mode === "create" ? "근무 추가" : "근무 수정"}>
      <ScheduleForm
        state={state}
        fieldId={fieldId}
        form={form}
        errors={errors}
        availableClients={availableClients}
        availableWorkers={availableWorkers}
        suggestions={suggestions}
        suggesting={suggesting}
        calculation={calcResult}
        dayCapApplied={dayCapApplied}
        pairSupportAvailable={pairSupportAvailable}
        pairPartners={pairPartners}
        workerUnavailable={workerUnavailable}
        isSaving={isSaving}
        onChange={setField}
        onSuggest={handleSuggest}
        onDelete={handleDelete}
        onSave={handleSave}
        onClose={onClose}
      />
    </Modal>
  );
}
