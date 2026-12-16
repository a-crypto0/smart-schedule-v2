// src/features/calendar/modals/useScheduleSave.ts
// 근무 창의 저장 — 저장 전 판정(`precheckSave` — 관리자·시나리오는 검증 조회 + `validateScheduleSave`(서버와 같은 함수), 사회복지사는
// 서버 사전 판정 `api.serverCheck`) → 보내기(2인 지원 짝 먼저) → 실행 취소·토스트.
// 근무 창 컴포넌트 안에 있던 190줄 흐름을 옮겼다(A5-052). 판정은 순수 함수라 끌기(`useCalendarDrag`)도 같은 것을 쓴다.
"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { getSeniorSessionLimit } from "@/domain/client/clientLimits";
import { hasScheduleFieldErrors, validateScheduleForm } from "@/domain/schedule/scheduleFormValidation";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import {
  needsCareCoachAnnualSchedules,
  scheduleWriteEditorOf,
  validateScheduleSave,
  type ScheduleSaveInput,
  type ScheduleSaveValidation,
} from "@/domain/schedule/scheduleSaveValidation";
import { getSeniorSessionCount } from "@/domain/schedule/seniorSessions";
import { VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { WorkCalcResult } from "@/domain/schedule/workCalculation";
import type { ScheduleContent } from "@/domain/schedule/undoPrecondition";
import type { ScheduleEditorApi, ScheduleEditorSaveInput } from "@/services/schedule.service";
import { describeOperationError } from "@/utils/operationError";
import type { AppUser, Client, Schedule, ScheduleModalState, ScheduleWriteInput, Worker } from "@/types";
import type { ScheduleFormErrors, ScheduleFormState } from "@/features/calendar/modals/ScheduleForm";
import { countsSessions } from "@/domain/service/serviceRegistry";

interface Params {
  user: AppUser | null;
  api: ScheduleEditorApi;
  state: ScheduleModalState;
  form: ScheduleFormState;
  /** 허용 서비스일 때만 켜진 2인 동시 지원 체크 */
  pairSupport: boolean;
  /** 미리보기 계산(가산 일 4h 캡 반영) — 시나리오 편집기가 쓰는 값이라 그대로 싣는다(서버는 다시 계산한다) */
  calcResult: WorkCalcResult | null;
  clients: Client[];
  workers: Worker[];
  holidays: Set<string>;
  /** 달력이 받아 둔 이번 달 근무 — 시니어 회차 경고용 */
  allMonthSchedules: Schedule[];
  setErrors: (errors: ScheduleFormErrors) => void;
  onClose: () => void;
  /** 수정을 저장했다 — 편집 직전 문서와 보낸 것(실행 취소가 '내가 쓴 모습'과 견준다). */
  onEdited?: (before: Schedule, written: ScheduleContent) => void;
}

/** 시니어 월-금 회차 한도(소프트) — 이번 달 근무로 센다. 수정 중인 근무는 빼고 센다(A2-004: 편집한 회차 한도로). */
function seniorSessionWarning(item: ScheduleWriteInput, client: Client | undefined, monthSchedules: Schedule[]): string | null {
  if (!countsSessions(item.service) || !client) return null;
  const year = Number(item.date.slice(0, 4));
  const month = Number(item.date.slice(5, 7));
  const current = getSeniorSessionCount(item.clientId, year, month, monthSchedules.filter((s) => s.id !== item.id));
  const limit = getSeniorSessionLimit(client);
  return current >= limit ? `시니어 월-금 회차 한도(${limit}회) 도달했습니다. 필요시 조정 가능합니다.` : null;
}

/**
 * 저장을 마친 뒤의 안내. 2인 동시 지원은 함께 표시한 짝을 말하고, 시나리오에 배정할 수 없는 인력의 근무를 넣었으면
 * "시나리오에 넣었습니다. 다만 …"이 성공 안내를 대신한다(반영 때 서버가 막는다 — 사용자 결정 2026-11-18).
 */
function announceSaved(mode: ScheduleModalState["mode"], pairSupport: boolean, check: Extract<ScheduleSaveValidation, { ok: true }>) {
  if (pairSupport) {
    const together = check.partners.map((partner) => partner.workerName).join(", ");
    toast(`2인 동시 지원으로 저장됐습니다.${together ? ` (${together} 근무도 함께 표시)` : ""}`, { icon: "⚠️" });
  } else if (check.assignmentWarnings.length === 0) {
    toast.success(mode === "create" ? "근무가 추가됐습니다." : "수정됐습니다.");
  }
  for (const warning of check.assignmentWarnings) toast(warning, { icon: "⚠️", duration: 8000 });
}

/** 판정 전 읽기에 실패했다 — 막고 다시 시도하게 한다(판정 결과와 같은 자리에 띄운다). */
type PrecheckReadFailure = { ok: false; message: string };

/**
 * 저장 전 판정. 사회복지사의 실제 근무표(`api.serverCheck`)는 서버 사전 판정이다 — 판정(연간 누계 포함)은 서버가 하고(3-4 3-b · 계획 5.3),
 * 화면은 2인 동시 지원 표시를 붙이거나 뗄 때만 이 대상자의 그날을 읽는다(짝 찾기·"표시를 풀려면 짝을 먼저" 안내 — 화면 문구가 쓰는 근무는
 * 그것뿐이다). 사전 판정 요청이 실패하면 막지 않고 판정 없이 보낸다(저장 트랜잭션이 최종 판정).
 * 관리자·시나리오는 화면 판정이다 — 이 대상자와 이 근무자의 그날을 읽어 같은 함수로 판정한다.
 */
async function precheckSave(
  api: ScheduleEditorApi,
  request: Omit<ScheduleSaveInput, "schedules" | "careCoachAnnualSchedules">,
): Promise<ScheduleSaveValidation | PrecheckReadFailure> {
  const { item } = request;
  const { serverCheck } = api;
  let schedules: Schedule[] = [];
  try {
    if (!serverCheck) {
      schedules = await api.fetchSchedulesForMutationScope({ date: item.date, clientId: item.clientId, workerIds: [item.workerId] });
    } else if (item.pairSupport === true || request.previous?.pairSupport === true) {
      schedules = await serverCheck.fetchClientSchedules(item.date, item.clientId);
    }
  } catch (error) {
    const detail = describeOperationError(serverCheck ? "fetchSaveClientSchedules" : "fetchSchedulesForMutationScope", error);
    return { ok: false, message: `중복 검사를 위한 근무 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.${detail}` };
  }
  const input: ScheduleSaveInput = { ...request, schedules, careCoachAnnualSchedules: null };
  if (serverCheck) return serverCheck.validate(input);
  const check = validateScheduleSave(input);
  // 돌봄코치 연간 한도(하드) — 다른 판정을 모두 통과했을 때만 그 해 누계를 읽는다(읽기는 저장할 때 한 번).
  // 연간 조회는 시작일의 해 기준(전년 12/31부터)이라 이듬해 몫은 서버가 최종 판정한다.
  if (!check.ok || !needsCareCoachAnnualSchedules(item)) return check;
  try {
    const annual = await api.fetchCareCoachAnnualSchedules(Number(item.date.slice(0, 4)), item.clientId);
    return validateScheduleSave({ ...input, careCoachAnnualSchedules: annual });
  } catch (error) {
    const detail = describeOperationError("fetchCareCoachAnnualSchedules", error);
    return { ok: false, message: `연간 한도 확인에 필요한 근무를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.${detail}` };
  }
}

export function useScheduleSave(params: Params) {
  const [isSaving, setIsSaving] = useState(false);

  const runSaveFlow = async () => {
    const { user, api, state, form, pairSupport, calcResult, clients, workers, setErrors } = params;
    if (!user) {
      setErrors({ form: "로그인이 필요합니다." });
      return;
    }
    // 권한: 운영 편집 권한(admin/staff)이 없으면 불가 — 서버와 같은 정규화(admin이 staff보다 우선).
    const editor = scheduleWriteEditorOf(user);
    if (!editor) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }
    // 입력 검증은 한 번에 모두 표시 — 하나 고치면 또 다른 오류가 나오는 반복을 막는다
    const inputErrors = validateScheduleForm(form);
    if (hasScheduleFieldErrors(inputErrors)) {
      setErrors(inputErrors);
      return;
    }
    if (!calcResult) return;

    const editingId = state.data?.id;
    const fields: Omit<ScheduleWriteInput, "id"> = {
      date: form.date,
      clientId: form.clientId,
      service: form.service,
      workerId: form.workerId,
      startTime: form.startTime,
      endTime: form.endTime,
      note: form.note,
      ...(form.isOvernightEnd && { isOvernightEnd: true }),
      ...(pairSupport && { pairSupport: true }),
    };
    const item: ScheduleWriteInput = { ...fields, ...(editingId && { id: editingId }) };
    const check = await precheckSave(api, {
      item,
      ...(state.data && { previous: state.data }),
      editor,
      clients,
      workers,
      holidaySet: params.holidays,
      flagPairPartners: true,
      // 시나리오 편집만 배정할 수 없는 인력을 막지 않고 경고한다(쓰기 대상이 스냅샷 — 반영 때 서버가 막는다).
      invalidAssignment: api.target === "scenario" ? "warn" : "block",
    });
    if (!check.ok) {
      setErrors({ form: check.message });
      return;
    }
    // 판정을 통과했으니 대상자·근무자(공백이 아니면)는 목록에 있다.
    const client = clients.find((entry) => entry.id === form.clientId);
    // 시니어 회차·소프트 일일 한도는 막지 않고 알린다.
    const seniorWarning = seniorSessionWarning(item, client, params.allMonthSchedules);
    for (const warning of [...(seniorWarning ? [seniorWarning] : []), ...check.warnings]) toast(warning, { icon: "⚠️" });

    setErrors({});
    try {
      const workerName = isVacantWorkerId(form.workerId)
        ? VACANT_WORKER_NAME
        : workers.find((worker) => worker.id === form.workerId)?.name ?? "";
      const scheduleData: ScheduleEditorSaveInput = {
        ...fields,
        clientName: client?.name ?? "",
        workerName,
        hours: calcResult.effectiveHours,
        ...(calcResult.bonusHours > 0 && { bonusHours: calcResult.bonusHours }),
        ...(check.hasWarning && { hasWarning: true }),
        createdBy: user.uid,
        updatedBy: user.uid,
      };
      if (check.partnerSaves.length > 0) {
        // 짝의 표시 추가를 **먼저** 보낸다 — 서버는 항목을 순서대로 검사한다. 한 요청(한 트랜잭션)이라
        // 거부되면 짝의 표시도 남지 않는다.
        await api.saveSchedules([...check.partnerSaves, { data: scheduleData, id: editingId }]);
      } else {
        await api.saveSchedule(scheduleData, editingId);
      }

      // 수정이면 편집 직전 스냅샷을 부모에 넘겨 실행취소 스택에 쌓는다(추가·삭제는 제외)
      if (state.mode === "edit" && state.data) params.onEdited?.(state.data, scheduleData);
      announceSaved(state.mode, pairSupport, check);
      params.onClose();
    } catch (error) {
      // 모달 안에 고정 표시 — 토스트가 사라져도 실패 사유를 다시 읽을 수 있다
      setErrors({ form: scheduleErrorMessage(error, "저장 중 오류가 발생했습니다.") });
    }
  };

  /**
   * 저장·삭제를 잠그고 돌린다. 중복 검사·연간 한도 조회로 서버 왕복이 시작되기 "전에" 잠근다 — 저장 직전에야
   * 잠그면 느린 회선에서 두 번 누른 요청이 모두 사전 검증을 통과해 같은 근무가 2건 생길 수 있었다.
   * finally로 감싸 조회 실패(rejection)에도 단추가 잠긴 채 남지 않게 한다.
   */
  const runLocked = async (task: () => Promise<void>) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await task();
    } finally {
      setIsSaving(false);
    }
  };

  return { isSaving, save: () => runLocked(runSaveFlow), runLocked };
}
