// src/features/calendar/modals/ScheduleModal.tsx
"use client";
import { useEffect, useId, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { SERVICES } from "@/constants";
import { createLiveScheduleEditorApi, type ScheduleEditorApi } from "@/services/schedule.service";
import { checkWorkerOverlap, checkClientOverlap } from "@/domain/schedule/overlap";
import {
  applyTypeADayBonusContext,
  calcWork,
  carryBreak,
  getDailyLimitHours,
  isDailyLimitHard,
  isTypeABonusService,
  matchesDailyLimitScope,
} from "@/domain/schedule/workCalculation";
import { getSeniorSessionCount } from "@/domain/schedule/seniorSessions";
import { calcCareCoachAnnualStats } from "@/domain/client/carryover";
import { suggestWorkers, type WorkerSuggestion } from "@/domain/schedule/workerSuggestion";
import { useAuth } from "@/lib/auth-context";
import { isAssignedToClient } from "@/domain/access/permissions";
import { useValidationClientScope } from "@/features/calendar/components/useValidationClientScope";
import { canEditScheduling, hasRole } from "@/domain/access/roles";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { describeOperationError } from "@/utils/operationError";
import { activeBreakFields, hasScheduleFieldErrors, validateScheduleForm } from "@/domain/schedule/scheduleFormValidation";
import { VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { findPairSupportPartners, planPairSupportSave } from "@/domain/schedule/pairSupport";
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import toast from "react-hot-toast";
import type { Schedule, ScheduleModalState, ScheduleWriteInput, Client, Worker } from "@/types";
import {
  ScheduleForm,
  type PairSupportPartnerView,
  type ScheduleFormErrors,
  type ScheduleFormState,
} from "@/features/calendar/modals/ScheduleForm";

interface Props {
  state: ScheduleModalState;
  clients: Client[];
  workers: Worker[];
  holidays: Set<string>;
  allMonthSchedules: Schedule[];    // 이번달 전체 (돌봄코치 연간 합산용)
  onClose: () => void;
  // 수정 성공 시 편집 직전 문서를 부모에 전달 — 세션 실행취소 스택에 쌓기 위함
  onEdited?: (before: Schedule) => void;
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
  const [isSaving, setIsSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<WorkerSuggestion[] | null>(null);
  // 검증 실패를 토스트 대신 필드 옆에 고정 표시 — 놓쳐도 다시 읽을 수 있게 한다
  const [errors, setErrors] = useState<ScheduleFormErrors>({});
  const [form, setForm] = useState<ScheduleFormState>({
    date: "", clientId: "", service: SERVICES[0], workerId: "",
    startTime: "09:00", endTime: "12:00", isOvernightEnd: false, pairSupport: false,
    extraBreak: false, breakStart: "", breakEnd: "", note: "",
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
        pairSupport: state.data.pairSupport ?? false,
        extraBreak: Boolean(state.data.breakStart && state.data.breakEnd),
        breakStart: state.data.breakStart ?? "",
        breakEnd: state.data.breakEnd ?? "",
        note: state.data.note,
      });
    } else {
      // 달력에서 대상자 1명을 선택한 상태로 추가하면 그 대상자를 미리 채운다.
      // (추가 모달은 canWriteSelectedClient일 때만 열리므로 프리셋은 항상 담당/선택 가능한 대상자다)
      setForm({
        date: state.date ?? "", clientId: state.presetClientId ?? "", service: SERVICES[0], workerId: "",
        startTime: "09:00", endTime: "12:00", isOvernightEnd: false, pairSupport: false,
        extraBreak: false, breakStart: "", breakEnd: "", note: "",
      });
    }
  }, [state]);

  // 배정 조건이 바뀌면 이전 추천 결과는 무효화
  useEffect(() => {
    setSuggestions(null);
  }, [form.date, form.clientId, form.service, form.startTime, form.endTime, form.isOvernightEnd]);

  // 휴게시간 추가 — 체크·휴게 공제 서비스·두 시각이 모두 있을 때만 계산·저장에 싣는다.
  const { breakStart, breakEnd } = activeBreakFields(form);

  // 실시간 계산 미리보기 — hooks는 항상 early return 전에 호출해야 함
  // 활동지원·자부담은 같은 근무자·같은 날짜의 가산 일 4h 캡 공유(활동지원 우선)까지 반영
  const calcPreview = useMemo(() => {
    if (!form.date) return null;
    const splitBonusAtMidnight =
      clients.find((c) => c.id === form.clientId)?.splitBonusAtMidnight ?? false;
    const base = calcWork(
      { date: form.date, startTime: form.startTime, endTime: form.endTime,
        service: form.service, isOvernightEnd: form.isOvernightEnd, splitBonusAtMidnight, breakStart, breakEnd },
      holidays,
    );
    // 공백(미배정)은 근무자 기준 가산 4h 캡 공유 대상이 아니므로 단건 계산만 표시한다.
    if (!isTypeABonusService(form.service) || !form.workerId || isVacantWorkerId(form.workerId)) {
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
      form.clientId, breakStart, breakEnd, clients, state.data?.id, allMonthSchedules, holidays]);
  const calcResult = calcPreview?.result ?? null;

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

  if (!state.isOpen || !state.date) return null;

  const runSaveFlow = async () => {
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
    const inputErrors = validateScheduleForm(form);
    if (hasScheduleFieldErrors(inputErrors)) {
      setErrors(inputErrors);
      return;
    }

    const isVacant = isVacantWorkerId(form.workerId);
    const client = clients.find((c) => c.id === form.clientId);
    const worker = workers.find((w) => w.id === form.workerId);
    // 공백(미배정) 근무는 실제 근무자 없이 자리표시자로 저장한다 — 근무자 조회를 건너뛴다.
    if (!client || (!isVacant && !worker) || !calcResult) return;
    const workerName = isVacant ? VACANT_WORKER_NAME : worker!.name;
    let validationSchedules: Schedule[];
    try {
      // 검증에 필요한 축만 — 이 대상자와 이 근무자의 그 날 근무.
      validationSchedules = await api.fetchSchedulesForMutationScope({
        date: form.date, clientId: form.clientId, workerIds: [form.workerId],
      });
    } catch (error) {
      const detail = describeOperationError("fetchSchedulesForMutationScope", error);
      setErrors({ form: `중복 검사를 위한 근무 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.${detail}` });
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
      const annualSchedules = await api.fetchCareCoachAnnualSchedules(
        new Date(form.date).getFullYear(),
        form.clientId,
      );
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

    // 일일 한도 체크 — 근무자별 한도이므로 공백(미배정)은 건너뛴다.
    let hasWarning = false;
    const limitH = getDailyLimitHours(form.service);
    if (limitH !== undefined && !isVacant) {
      const todayHours = validationSchedules
        .filter((s) => s.id !== state.data?.id && matchesDailyLimitScope(form, s))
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
      pairSupport: s.pairSupport === true,
    }));
    const newSlot = {
      date: form.date,
      startTime: form.startTime, endTime: form.endTime,
      isOvernightEnd: form.isOvernightEnd,
      workerId: form.workerId, clientId: form.clientId,
      service: form.service, id: state.data?.id,
      pairSupport,
    };
    // 근무자 시간 겹침은 실제 근무자 기준 — 공백(미배정)끼리는 겹쳐도 무방하므로 건너뛴다.
    // 2인 동시 지원이어도 그대로다: 짝의 두 사람은 그 시간에 다른 대상자를 지원할 수 없다.
    if (!isVacant) {
      const workerConflict = checkWorkerOverlap(newSlot, slots);
      if (workerConflict.hasOverlap) { setErrors({ form: workerConflict.message }); return; }
    }
    // 2인 동시 지원이면 겹치는 짝 근무 중 표시가 없는 것에 표시를 함께 붙여 한 번에 저장한다.
    // 붙인 뒤의 모양으로 대상자 겹침(정원 2명·다른 서비스)을 판정한다.
    const pairPlan = planPairSupportSave(newSlot, validationSchedules);
    if (!pairPlan.ok) { setErrors({ form: pairPlan.message }); return; }
    const partnersToFlag = pairPlan.partnersToFlag;
    if (!pairSupport) {
      const clientConflict = checkClientOverlap(newSlot, slots);
      if (clientConflict.hasOverlap) {
        // 표시를 풀려는데 짝과 여전히 겹치면, 무엇을 먼저 해야 하는지 알려 준다.
        const unpairing = state.data?.pairSupport === true
          && findPairSupportPartners(newSlot, validationSchedules).some((partner) => partner.pairSupport);
        setErrors({
          form: unpairing
            ? "2인 동시 지원을 풀려면 함께 지원하는 근무의 시간을 먼저 바꾸거나 삭제하세요."
            : clientConflict.message,
        });
        return;
      }
    }

    setErrors({});
    try {
      const scheduleData = {
        date: form.date,
        clientId: form.clientId,
        clientName: client.name,
        service: form.service,
        workerId: form.workerId,
        workerName,
        startTime: form.startTime,
        endTime: form.endTime,
        hours: calcResult.effectiveHours,
        ...(calcResult.bonusHours > 0 && { bonusHours: calcResult.bonusHours }),
        ...(form.isOvernightEnd && { isOvernightEnd: true }),
        ...(hasWarning && { hasWarning: true }),
        ...(pairSupport && { pairSupport: true }),
        ...(breakStart && breakEnd && { breakStart, breakEnd }),
        note: form.note,
        createdBy: user.uid,
        updatedBy: user.uid,
      };
      if (partnersToFlag.length > 0) {
        // 짝의 표시 추가를 **먼저** 보낸다 — 서버는 항목을 순서대로 검사한다.
        await api.saveSchedules([
          ...partnersToFlag.map((partner) => ({
            id: partner.id,
            data: {
              date: partner.date, clientId: partner.clientId, service: partner.service,
              workerId: partner.workerId, startTime: partner.startTime, endTime: partner.endTime,
              note: partner.note ?? "",
              ...(partner.isOvernightEnd && { isOvernightEnd: true }),
              // 짝 문서를 통째로 다시 쓰므로 짝의 지정 휴게도 그대로 실어야 한다.
              ...carryBreak(partner, partner),
              pairSupport: true,
            },
          })),
          { data: scheduleData, id: state.data?.id },
        ]);
      } else {
        await api.saveSchedule(scheduleData, state.data?.id);
      }

      // 수정이면 편집 직전 스냅샷을 부모에 넘겨 실행취소 스택에 쌓는다(추가·삭제는 제외)
      if (state.mode === "edit" && state.data) onEdited?.(state.data);
      if (pairSupport) {
        const together = partnersToFlag.map((partner) => partner.workerName).join(", ");
        toast(`2인 동시 지원으로 저장됐습니다.${together ? ` (${together} 근무도 함께 표시)` : ""}`, { icon: "⚠️" });
      } else {
        toast.success(state.mode === "create" ? "근무가 추가됐습니다." : "수정됐습니다.");
      }
      onClose();
    } catch (error) {
      // 모달 안에 고정 표시 — 토스트가 사라져도 실패 사유를 다시 읽을 수 있다
      setErrors({ form: scheduleErrorMessage(error, "저장 중 오류가 발생했습니다.") });
    }
  };

  // 중복 검사·연간 한도 조회로 서버 왕복이 시작되기 "전에" 잠근다.
  // 이전에는 저장 직전에야 잠겨서, 느린 회선에서 저장을 두 번 누르면 두 요청이 모두
  // 사전 검증을 통과해 동일 근무가 2건 생성될 수 있었다.
  // finally로 감싸 조회 실패(rejection)에도 버튼이 잠긴 채 남지 않게 한다.
  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await runSaveFlow();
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
      ...(state.data.pairSupport && { pairSupport: true }),
      ...carryBreak(state.data, state.data),
    };
    try {
      await api.deleteSchedule(state.data.id);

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
                  await api.saveSchedule(snapshot);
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
  // 휴게 구간은 근무 시각·서비스에 따라 맞고 틀림이 바뀌므로 그 필드를 고쳐도 휴게 오류를 지운다.
  const ERROR_KEYS_BY_FIELD: Partial<Record<keyof ScheduleFormState, (keyof ScheduleFormErrors)[]>> = {
    clientId: ["client"], workerId: ["worker"], service: ["break"],
    startTime: ["time", "break"], endTime: ["time", "break"], isOvernightEnd: ["time", "break"],
    extraBreak: ["break"], breakStart: ["break"], breakEnd: ["break"],
  };
  const set = (k: keyof ScheduleFormState, v: string | boolean) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => {
      const fieldKeys = ERROR_KEYS_BY_FIELD[k] ?? [];
      if (!e.form && !fieldKeys.some((key) => e[key])) return e;
      const next = { ...e, form: undefined };
      for (const key of fieldKeys) next[key] = undefined;
      return next;
    });
  };

  // 사회복지사(관리자 권한 없음)는 담당 대상자만 선택 가능
  const availableClients =
    hasRole(user, "staff") && !hasRole(user, "admin")
      ? clients.filter((c) => c.assignedStaffIds?.includes(user!.uid!))
      : clients;

  // 선택한 대상자와 연결된 지원인력만 표시 (이름순 정렬)
  const availableWorkers = (() => {
    const base = form.clientId
      ? (() => {
          const client = clients.find((c) => c.id === form.clientId);
          return client?.assignedStaffIds
            ? workers.filter((w) => client.assignedStaffIds?.includes(w.id))
            : workers;
        })()
      : workers;
    return [...base].sort((a, b) => a.name.localeCompare(b.name, "ko"));
  })();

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
      // 추천은 후보 인력 전원의 당일 부하를 본다 — 그 인력들과 대상자 축만 읽는다.
      const daySchedules = await api.fetchSchedulesForMutationScope({
        date: form.date,
        clientId: form.clientId,
        workerIds: availableWorkers.map((w) => w.id),
      });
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
        dayCapApplied={calcPreview?.dayCapApplied ?? false}
        pairSupportAvailable={pairSupportAvailable}
        pairPartners={pairPartners}
        isSaving={isSaving}
        onChange={set}
        onSuggest={handleSuggest}
        onDelete={handleDelete}
        onSave={handleSave}
        onClose={onClose}
      />
    </Modal>
  );
}
