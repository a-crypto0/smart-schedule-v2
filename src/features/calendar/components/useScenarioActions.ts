// src/features/calendar/components/useScenarioActions.ts
// 시나리오(what-if 근무표) 오케스트레이션 — 만들기·나가기·실제 반영(promote).
//
// 편집 자체는 useScenarioEditor(스냅샷 상태·디바운스 저장)가 맡는다. 여기 있는 것은
// **달력 화면과 시나리오를 잇는 동작**이라 패널 열림 상태를 함께 다뤄야 해서 분리했다
// (useScenarioEditor에 넣으면 그 훅이 UI 패널 상태를 알아야 한다). UnifiedCalendar에서
// 옮긴 것으로 동작은 그대로다.
"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { saveSchedulesBatch, deleteSchedulesBatch } from "@/services/schedule.service";
import { fetchSchedulesByDateRangeForUser } from "@/services/schedule-queries.service";
import { getMonthRange, pad2 } from "@/domain/shared/dateHelpers";
import { canReadAllClients, isWorkerOnlyUser } from "@/domain/access/roles";
import { getViewableClients } from "@/domain/access/permissions";
import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import {
  buildScenarioPromotePlan, findUnconfirmedDeletions, promoteWriteCount, unconfirmedDeletionSignature,
} from "@/domain/scenario/scenarioPromote";
import { restoreMissingOriginals } from "@/features/calendar/components/scenarioPromotionRecovery";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import type { AppUser, Client, Schedule } from "@/types";
import type { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";

type ScenarioEditor = ReturnType<typeof useScenarioEditor>;

interface Options {
  scenario: ScenarioEditor;
  user: AppUser | null;
  clients: Client[];
  /** 실제(라이브) 근무 — 시나리오 스냅샷이 아니다. */
  schedules: Schedule[];
  schedulesLoaded: boolean;
  monthPrefix: string;
  selectedClientIds: string[];
  closeComparePanel: () => void;
  closeApplyModal: () => void;
  closeScenarioPanel: () => void;
}

export function useScenarioActions({
  scenario, user, clients, schedules, schedulesLoaded, monthPrefix, selectedClientIds,
  closeComparePanel, closeApplyModal, closeScenarioPanel,
}: Options) {
  const [applyingScenario, setApplyingScenario] = useState(false);
  const [promotionInterrupted, setPromotionInterrupted] = useState(false);
  // 확인한 "확인 필요 삭제" 목록의 서명. 목록이 바뀌면(실시간으로 근무가 또 바뀌면) 서명이
  // 달라져 확인이 자동으로 풀린다 — 본 적 없는 근무를 지우는 확인이 되지 않게.
  const [confirmedDeletionSignature, setConfirmedDeletionSignature] = useState<string | null>(null);
  useEffect(() => {
    setPromotionInterrupted(false);
    setConfirmedDeletionSignature(null);
  }, [scenario.activeId]);

  // 실제 반영은 선택 대상자의 월 전체를 대체할 수 있으므로 복제 역시 그 전체를 담는다.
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
      .filter((s) => selectedClientIds.includes(s.clientId));
  }, [schedules, user, clients, monthPrefix, selectedClientIds]);

  const handleExitScenario = useCallback(() => {
    closeComparePanel();
    closeApplyModal();
    void scenario.exitScenario();
  }, [scenario, closeComparePanel, closeApplyModal]);

  const handleCreateScenario = useCallback(async (name: string) => {
    const id = await scenario.createScenario(name, scenarioSourceSchedules, false, selectedClientIds);
    if (id) {
      closeScenarioPanel();
      toast.success(`시나리오 "${name}"을(를) 만들었습니다. 새 창에서 편집해 보세요.`);
    }
    return id;
  }, [scenario, scenarioSourceSchedules, selectedClientIds, closeScenarioPanel]);

  // 적용(promote) 범위 — 시나리오 스냅샷의 대상자들, 이번 달.
  // ⚠️ 계획은 **바뀐 것만** 쓴다(전체 교체 아님). 유지되는 근무는 문서를 건드리지 않아
  //    감사 로그·캐시 무효화·부분 실패 위험이 모두 그만큼 줄어든다.
  const promoteScope = useMemo(() => {
    const snapMonth = scenario.workingSnapshot.filter((s) => s.date.startsWith(monthPrefix));
    const baseline = scenario.scenarios.find((item) => item.id === scenario.activeId)?.baseline;
    const scopeClientIds = scenario.scenarios.find((item) => item.id === scenario.activeId)?.scopeClientIds ?? [];
    const clientIds = new Set([...scopeClientIds, ...snapMonth.map((s) => s.clientId), ...(baseline?.map((item) => item.clientId) ?? [])]);
    const liveTargets = schedules.filter((s) => s.date.startsWith(monthPrefix) && clientIds.has(s.clientId));
    const diff = buildScenarioDiff(liveTargets, snapMonth);
    const plan = buildScenarioPromotePlan(liveTargets, snapMonth);
    const unconfirmedDeletions = findUnconfirmedDeletions(diff.removed, baseline);
    const deletionSignature = unconfirmedDeletionSignature(unconfirmedDeletions);
    const deletionsConfirmed = unconfirmedDeletions.length === 0 || confirmedDeletionSignature === deletionSignature;
    const missingClients = [...clientIds].some((id) => !selectedClientIds.includes(id));
    // 반영은 지금 보는 달의 실제 근무와 비교한다. 시나리오가 다른 달 것이면 그 달 근무 전부가
    // 삭제 후보가 되므로 막는다 — 달을 넘기면 세션이 닫히지만 그 순서에만 기대지 않는다.
    const activeYear = scenario.activeYear;
    const activeMonth = scenario.activeMonth;
    const otherMonth = activeYear !== null && activeMonth !== null && `${activeYear}-${pad2(activeMonth)}-` !== monthPrefix;
    // 위 비교는 문서의 year·month만 본다. 수정 전 버그로 이미 다른 달로 옮겨진 문서는 year·month가
    // 보는 달과 같고 스냅샷만 원래 달 근무라, 이 달 근무 전부가 삭제 후보가 된다(확인 체크 한 번).
    // 그래서 내용으로도 막는다 — 정상 흐름의 스냅샷은 그 달 근무만 담는다(만들기가 달로 거르고
    // 달력의 이웃 달 칸은 읽기 전용).
    const snapshotOutsideMonth = scenario.workingSnapshot.length > 0 && snapMonth.length === 0;
    const promoteBlockedReason = promotionInterrupted
      ? "이 시나리오의 반영이 중단되었습니다. 실제 근무표를 확인하고 새 시나리오를 만들어주세요."
      : otherMonth
      ? `이 시나리오는 ${activeYear}년 ${activeMonth}월 근무표입니다. 그 달로 이동해 시나리오를 다시 열어주세요.`
      : snapshotOutsideMonth
      ? "이 시나리오의 근무가 이 달에 없습니다 — 다른 달로 옮겨진 시나리오일 수 있어 반영하지 않습니다. 새 시나리오를 만들어주세요."
      : !schedulesLoaded
      ? "실제 근무표를 불러오는 중입니다. 잠시 후 다시 시도해주세요."
      : missingClients
        ? "시나리오 대상자가 현재 대상자 필터에서 빠져 있습니다. 대상자를 모두 선택한 뒤 다시 시도해주세요."
      : !deletionsConfirmed
        ? `시나리오를 만든 뒤 추가·수정된 실제 근무 ${unconfirmedDeletions.length}건이 삭제 대상입니다. 목록을 확인하고 체크하면 시나리오대로 반영합니다.`
        : null;
    const deletionReview = {
      items: unconfirmedDeletions,
      confirmed: deletionsConfirmed,
      setConfirmed: (checked: boolean) => setConfirmedDeletionSignature(checked ? deletionSignature : null),
    };
    return { snapMonth, clientIds, liveTargets, diff, plan, writeCount: promoteWriteCount(plan), promoteBlockedReason, deletionReview };
  }, [scenario.workingSnapshot, scenario.scenarios, scenario.activeId, scenario.activeYear, scenario.activeMonth, schedules, schedulesLoaded, monthPrefix, selectedClientIds, promotionInterrupted, confirmedDeletionSignature]);

  const handleScenarioPromote = useCallback(async () => {
    if (promoteScope.promoteBlockedReason) { toast.error(promoteScope.promoteBlockedReason); return; }
    setApplyingScenario(true);
    const { plan } = promoteScope;
    try {
      // ⚠️ 삭제가 먼저다. 시간이 바뀐 근무는 diff에서 삭제+추가로 나타나므로,
      //    저장을 먼저 하면 옛 근무와 겹쳐 서버가 거부한다.
      if (plan.deleteIds.length > 0) await deleteSchedulesBatch(plan.deleteIds);
      if (plan.writes.length > 0) await saveSchedulesBatch(plan.writes);
      toast.success(
        `시나리오를 실제 근무표에 반영했습니다. (추가 ${plan.writes.length}건 · 삭제 ${plan.deleteIds.length}건 · 유지 ${plan.keptCount}건)`,
      );
      closeApplyModal();
      await scenario.exitScenario();
    } catch (error) {
      setPromotionInterrupted(true);
      // 실패 응답만으로는 마지막 청크의 커밋 여부를 알 수 없어 서버에서 한 번 재조회한다.
      // 응답 유실 뒤 커밋이 조회보다 늦거나 일부 새 근무가 이미 저장된 경우가 있으므로,
      // 이 복구 시도만으로 원상복구를 보장하지 않는다.
      try {
        const [year, month] = monthPrefix.split("-").map(Number);
        const { from, to } = getMonthRange(year, month);
        const restoredCount = await restoreMissingOriginals(
          promoteScope.diff.removed,
          () => fetchSchedulesByDateRangeForUser(from, to, user, [...promoteScope.clientIds], true),
          (items) => saveSchedulesBatch(items),
        );
        toast.error(`${scheduleErrorMessage(error, "반영이 중단되었습니다.")} 조회 시점에 누락된 원본 ${restoredCount}건의 복구를 시도했습니다. 반영·복구 결과는 실제 근무표에서 반드시 확인하고 새 시나리오를 만들어주세요.`, { duration: 10000 });
      } catch {
        toast.error("시나리오 반영이 중단되었고 원본 근무 복구도 확인할 수 없습니다. 실제 근무표를 반드시 확인하고 관리자에게 문의해주세요. 이 시나리오를 다시 반영하지 마세요.", { duration: 10000 });
      }
    } finally {
      setApplyingScenario(false);
    }
  }, [promoteScope, scenario, closeApplyModal, monthPrefix, user]);

  return {
    applyingScenario,
    scenarioSourceSchedules,
    promoteScope,
    handleExitScenario,
    handleCreateScenario,
    handleScenarioPromote,
  };
}
