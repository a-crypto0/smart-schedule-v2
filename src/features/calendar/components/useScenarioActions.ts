// src/features/calendar/components/useScenarioActions.ts
// 시나리오(what-if 근무표) 오케스트레이션 — 만들기·나가기·실제 반영(promote).
//
// 편집 자체는 useScenarioEditor(스냅샷 상태·디바운스 저장)가 맡는다. 여기 있는 것은
// **달력 화면과 시나리오를 잇는 동작**이라 패널 열림 상태를 함께 다뤄야 해서 분리했다
// (useScenarioEditor에 넣으면 그 훅이 UI 패널 상태를 알아야 한다). UnifiedCalendar에서
// 옮긴 것으로 동작은 그대로다.
"use client";
import { useCallback, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { saveSchedulesBatch, deleteSchedulesBatch } from "@/services/schedule.service";
import { canReadAllClients, isWorkerOnlyUser } from "@/domain/access/roles";
import { getViewableClients } from "@/domain/access/permissions";
import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import type { AppUser, Client, Schedule, ScheduleWriteInput } from "@/types";
import type { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";

type ScenarioEditor = ReturnType<typeof useScenarioEditor>;

interface Options {
  scenario: ScenarioEditor;
  user: AppUser | null;
  clients: Client[];
  /** 실제(라이브) 근무 — 시나리오 스냅샷이 아니다. */
  schedules: Schedule[];
  monthPrefix: string;
  filterWorkers: string[];
  /** 바우처(서비스) 필터 — 시나리오도 화면에 보이는 근무만 복제한다. */
  filterServices: string[];
  selectedClientIds: string[];
  closeComparePanel: () => void;
  closeApplyModal: () => void;
  closeScenarioPanel: () => void;
}

/** 실제 근무 문서를 저장 입력(ScheduleWriteInput)으로 — 서버가 hours·가산을 다시 산출한다. */
function toWriteInput(s: Schedule): ScheduleWriteInput {
  return {
    date: s.date, clientId: s.clientId, service: s.service, workerId: s.workerId,
    startTime: s.startTime, endTime: s.endTime, note: s.note,
    ...(s.isOvernightEnd && { isOvernightEnd: true }),
  };
}

export function useScenarioActions({
  scenario, user, clients, schedules, monthPrefix, filterWorkers, filterServices, selectedClientIds,
  closeComparePanel, closeApplyModal, closeScenarioPanel,
}: Options) {
  const [applyingScenario, setApplyingScenario] = useState(false);

  // 시나리오 복제 원본 — 항상 "실제(라이브) 근무표"에서 현재 화면 필터(권한·대상자·인력·바우처)로 뽑는다.
  // (effectiveSchedules가 아니라 raw schedules 사용 — 시나리오 편집 중 다른 시나리오를 만들어도
  //  실제 근무를 복사한다.)
  const scenarioSourceSchedules = useMemo(() => {
    if (!user) return [] as Schedule[];
    let base: Schedule[];
    if (canReadAllClients(user)) base = schedules;
    else if (isWorkerOnlyUser(user)) base = schedules.filter((s) => s.workerId === user.uid);
    else {
      const ids = new Set(getViewableClients(user, clients).map((c) => c.id));
      base = schedules.filter((s) => ids.has(s.clientId));
    }
    return base
      .filter((s) => s.date.startsWith(monthPrefix))
      .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.workerId))
      .filter((s) => filterServices.length === 0 || filterServices.includes(s.service))
      .filter((s) => selectedClientIds.includes(s.clientId));
  }, [schedules, user, clients, monthPrefix, filterWorkers, filterServices, selectedClientIds]);

  const handleExitScenario = useCallback(() => {
    closeComparePanel();
    closeApplyModal();
    void scenario.exitScenario();
  }, [scenario, closeComparePanel, closeApplyModal]);

  const handleCreateScenario = useCallback(async (name: string) => {
    const id = await scenario.createScenario(name, scenarioSourceSchedules);
    if (id) {
      closeScenarioPanel();
      toast.success(`시나리오 "${name}"을(를) 만들었습니다. 자유롭게 편집해 보세요.`);
    }
  }, [scenario, scenarioSourceSchedules, closeScenarioPanel]);

  // 적용(promote) 범위 — 시나리오 스냅샷의 대상자들, 이번 달. 실제 근무를 스냅샷으로 교체한다.
  const promoteScope = useMemo(() => {
    const snapMonth = scenario.workingSnapshot.filter((s) => s.date.startsWith(monthPrefix));
    const clientIds = new Set(snapMonth.map((s) => s.clientId));
    const liveTargets = schedules.filter((s) => s.date.startsWith(monthPrefix) && clientIds.has(s.clientId));
    const diff = buildScenarioDiff(liveTargets, snapMonth);
    return { snapMonth, clientIds, liveTargets, diff };
  }, [scenario.workingSnapshot, schedules, monthPrefix]);

  const handleScenarioPromote = useCallback(async () => {
    setApplyingScenario(true);
    const { snapMonth, liveTargets } = promoteScope;
    const restoreSnapshots: ScheduleWriteInput[] = liveTargets.map(toWriteInput);
    try {
      if (liveTargets.length > 0) await deleteSchedulesBatch(liveTargets.map((s) => s.id));
      try {
        if (snapMonth.length > 0) await saveSchedulesBatch(snapMonth.map(toWriteInput));
      } catch (saveError) {
        // 저장 실패 시 삭제한 실제 근무를 복구 시도(비원자적 교체의 안전장치)
        if (restoreSnapshots.length > 0) {
          try { await saveSchedulesBatch(restoreSnapshots); } catch { /* 복구 실패는 아래 안내로 이어짐 */ }
        }
        throw saveError;
      }
      toast.success("시나리오를 실제 근무표에 반영했습니다.");
      closeApplyModal();
      await scenario.exitScenario();
    } catch (error) {
      toast.error(scheduleErrorMessage(error, "반영 중 오류가 발생했습니다. 달력을 확인해주세요."));
    } finally {
      setApplyingScenario(false);
    }
  }, [promoteScope, scenario, closeApplyModal]);

  return {
    applyingScenario,
    scenarioSourceSchedules,
    promoteScope,
    handleExitScenario,
    handleCreateScenario,
    handleScenarioPromote,
  };
}
