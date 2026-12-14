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
import { markScenarioPromotion } from "@/services/scenario.service";
import { fetchSchedulesByDateRangeForUser } from "@/services/schedule-queries.service";
import { getMonthRange, pad2 } from "@/domain/shared/dateHelpers";
import { filterSchedulesForUser } from "@/domain/access/permissions";
import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import {
  buildScenarioPromotePlan, findPromoteAssignmentIssues, findUnconfirmedDeletions, promoteWriteCount, unconfirmedDeletionSignature,
} from "@/domain/scenario/scenarioPromote";
import { restoreMissingOriginals } from "@/features/calendar/components/scenarioPromotionRecovery";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { formatPromotionAt } from "@/features/calendar/components/scenarioPromotionText";
import type { AppUser, Client, ScenarioPromotion, ScenarioSchedule, Schedule, Worker } from "@/types";
import type { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";

type ScenarioEditor = ReturnType<typeof useScenarioEditor>;

interface Options {
  scenario: ScenarioEditor;
  user: AppUser | null;
  clients: Client[];
  /** 배정 판정(역할·활성·담당)용 인력 목록 — 근무 창과 같은 목록. 반영 전에 서버가 막을 근무를 센다 */
  workers: Worker[];
  /** 실제(라이브) 근무 — 시나리오 스냅샷이 아니다. */
  schedules: Schedule[];
  schedulesLoaded: boolean;
  monthPrefix: string;
  selectedClientIds: string[];
  closeComparePanel: () => void;
  closeApplyModal: () => void;
  closeScenarioPanel: () => void;
}

/** 반영을 막는 이유 — 앞의 것이 먼저다. 막을 이유가 없으면 null. */
function promoteBlockedReasonOf(state: {
  interrupted: boolean;
  otherMonth: { year: number; month: number } | null;
  snapshotOutsideMonth: boolean;
  schedulesLoaded: boolean;
  missingClients: boolean;
  assignmentIssueCount: number;
  workersLoaded: boolean;
  /** 이미 반영한 시나리오인데 다시 반영을 아직 확인하지 않았으면 그 반영 결과 */
  unconfirmedRepromote: ScenarioPromotion | null;
  unconfirmedDeletionCount: number | null;
}): string | null {
  // 중단 표시는 시나리오 문서에 남아(설계 D4-05) 새로 고침해도 그대로 막는다.
  if (state.interrupted) return "이 시나리오의 반영이 중단되었습니다. 실제 근무표를 확인하고 새 시나리오를 만들어주세요.";
  if (state.otherMonth) {
    return `이 시나리오는 ${state.otherMonth.year}년 ${state.otherMonth.month}월 근무표입니다. 그 달로 이동해 시나리오를 다시 열어주세요.`;
  }
  // 문서의 year·month만 보면 수정 전 버그로 이미 다른 달로 옮겨진 문서(year·month는 보는 달, 스냅샷은 원래 달)를 놓친다 —
  // 이 달 근무 전부가 삭제 후보가 된다(확인 체크 한 번). 그래서 내용으로도 막는다(정상 스냅샷은 그 달 근무만 담는다).
  if (state.snapshotOutsideMonth) {
    return "이 시나리오의 근무가 이 달에 없습니다 — 다른 달로 옮겨진 시나리오일 수 있어 반영하지 않습니다. 새 시나리오를 만들어주세요.";
  }
  if (!state.schedulesLoaded) return "실제 근무표를 불러오는 중입니다. 잠시 후 다시 시도해주세요.";
  if (state.missingClients) return "시나리오 대상자가 현재 대상자 필터에서 빠져 있습니다. 대상자를 모두 선택한 뒤 다시 시도해주세요.";
  // 시나리오 편집은 배정할 수 없는 인력의 근무를 경고만 하고 넣는다(사용자 결정 2026-11-18). 그대로 보내면 삭제가 끝난 뒤 저장이
  // 거부돼 반만 반영된 달이 남으므로(복구는 원상복구를 보장하지 않는다) 보내기 전에 막는다.
  if (state.assignmentIssueCount > 0) {
    return state.workersLoaded
      ? `배정할 수 없는 지원인력의 근무 ${state.assignmentIssueCount}건이 있어 반영하지 않습니다 — 그대로 보내면 서버가 막습니다. `
        + "담당을 먼저 추가하거나(관리 › 대상자) 시나리오에서 다른 지원인력으로 바꾼 뒤 반영하세요."
      : "지원인력 목록을 불러오는 중입니다. 잠시 후 다시 시도해주세요.";
  }
  if (state.unconfirmedRepromote) {
    return `이 시나리오는 ${formatPromotionAt(state.unconfirmedRepromote.at)}에 이미 반영했습니다. 다시 반영하려면 아래 확인에 체크하세요.`;
  }
  if (state.unconfirmedDeletionCount !== null) {
    return `시나리오를 만든 뒤 추가·수정된 실제 근무 ${state.unconfirmedDeletionCount}건이 삭제 대상입니다. 목록을 확인하고 체크하면 시나리오대로 반영합니다.`;
  }
  return null;
}

/**
 * 반영 확인의 배정 판정 — `assignmentIssues`는 확인 창이 인력별로 보여 줄 목록, `blockingCount`는 반영을 막는 건수.
 * ⚠️ 인력 목록을 아직 못 받았으면 판정상 모든 인력이 '목록에 없음'이 된다. 그때도 막는 건수는 그대로 세되(불러오는 중으로 막는다)
 *    확인 창에 인력별 목록은 넘기지 않는다 — staff는 인력 요약이 조각이면 다시 만들 때까지(1시간 5회) 목록이 비어 있을 수 있다.
 */
function promoteAssignmentCheck(added: readonly ScenarioSchedule[], clients: readonly Client[], workers: readonly Worker[]) {
  const workersLoaded = workers.length > 0;
  const found = findPromoteAssignmentIssues(added, clients, workers);
  return {
    workersLoaded,
    assignmentIssues: workersLoaded ? found : [],
    blockingCount: found.reduce((sum, issue) => sum + issue.count, 0),
  };
}

/** 반영 결과를 시나리오 문서에 남긴다(설계 D4-05). 실패해도 반영 자체는 되돌리지 않는다 — 남겼는지만 돌려준다. */
async function recordPromotion(
  id: string | null, outcome: ScenarioPromotion["status"], counts: { added: number; deleted: number },
): Promise<boolean> {
  if (!id) return false;
  try {
    await markScenarioPromotion(id, outcome, counts);
    return true;
  } catch {
    return false;
  }
}

/**
 * 반영이 중간에 거부된 뒤 지운 원본 가운데 빠진 것을 되살려 본다.
 * 실패 응답만으로는 마지막 청크의 커밋 여부를 알 수 없어 서버에서 한 번 재조회한다.
 * 응답 유실 뒤 커밋이 조회보다 늦거나 일부 새 근무가 이미 저장된 경우가 있으므로, 이 복구 시도만으로 원상복구를 보장하지 않는다.
 */
async function restoreAfterInterruptedPromote(
  error: unknown, removed: Schedule[], clientIds: string[], monthPrefix: string, user: AppUser | null,
): Promise<void> {
  try {
    const [year, month] = monthPrefix.split("-").map(Number);
    const { from, to } = getMonthRange(year, month);
    const restoredCount = await restoreMissingOriginals(
      removed,
      () => fetchSchedulesByDateRangeForUser(from, to, user, clientIds, true),
      async (items) => { await saveSchedulesBatch(items); },
    );
    toast.error(`${scheduleErrorMessage(error, "반영이 중단되었습니다.")} 조회 시점에 누락된 원본 ${restoredCount}건의 복구를 시도했습니다. 반영·복구 결과는 실제 근무표에서 반드시 확인하고 새 시나리오를 만들어주세요.`, { duration: 10000 });
  } catch {
    toast.error("시나리오 반영이 중단되었고 원본 근무 복구도 확인할 수 없습니다. 실제 근무표를 반드시 확인하고 관리자에게 문의해주세요. 이 시나리오를 다시 반영하지 마세요.", { duration: 10000 });
  }
}

/** 다시 반영 확인 — 지난 반영 결과가 '반영됨'일 때만. 확인은 그 반영 시각에 묶여, 새 반영 결과가 오면 다시 묻는다. */
function repromoteReviewOf(
  promotion: ScenarioPromotion | undefined, confirmedAt: string | null, setConfirmedAt: (at: string | null) => void,
) {
  if (promotion?.status !== "promoted") return null;
  return {
    promotion,
    confirmed: confirmedAt === promotion.at,
    setConfirmed: (checked: boolean) => setConfirmedAt(checked ? promotion.at : null),
  };
}

export function useScenarioActions({
  scenario, user, clients, workers, schedules, schedulesLoaded, monthPrefix, selectedClientIds,
  closeComparePanel, closeApplyModal, closeScenarioPanel,
}: Options) {
  const [applyingScenario, setApplyingScenario] = useState(false);
  const [promotionInterrupted, setPromotionInterrupted] = useState(false);
  // 확인한 "확인 필요 삭제" 목록의 서명. 목록이 바뀌면(실시간으로 근무가 또 바뀌면) 서명이
  // 달라져 확인이 자동으로 풀린다 — 본 적 없는 근무를 지우는 확인이 되지 않게.
  const [confirmedDeletionSignature, setConfirmedDeletionSignature] = useState<string | null>(null);
  const [confirmedRepromoteAt, setConfirmedRepromoteAt] = useState<string | null>(null);
  useEffect(() => {
    setPromotionInterrupted(false);
    setConfirmedDeletionSignature(null);
    setConfirmedRepromoteAt(null);
  }, [scenario.activeId]);

  // 실제 반영은 선택 대상자의 월 전체를 대체할 수 있으므로 복제 역시 그 전체를 담는다.
  // (effectiveSchedules가 아니라 raw schedules 사용 — 시나리오 편집 중 다른 시나리오를 만들어도
  //  실제 근무를 복사한다.)
  // 볼 수 있는 근무는 달력 화면과 같은 함수로 거른다(filterSchedulesForUser, A5-054) — 그 위에 이번 달·선택 대상자.
  // 화면 필터의 인력·서비스 축은 일부러 보지 않는다(위 주석 — 반영이 대상자-월 전체를 대체한다).
  const scenarioSourceSchedules = useMemo(
    () => filterSchedulesForUser(user, schedules, clients)
      .filter((s) => s.date.startsWith(monthPrefix))
      .filter((s) => selectedClientIds.includes(s.clientId)),
    [schedules, user, clients, monthPrefix, selectedClientIds],
  );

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
    const active = scenario.scenarios.find((item) => item.id === scenario.activeId);
    const baseline = active?.baseline;
    const scopeClientIds = active?.scopeClientIds ?? [];
    const repromoteReview = repromoteReviewOf(active?.promotion, confirmedRepromoteAt, setConfirmedRepromoteAt);
    const clientIds = new Set([...scopeClientIds, ...snapMonth.map((s) => s.clientId), ...(baseline?.map((item) => item.clientId) ?? [])]);
    const liveTargets = schedules.filter((s) => s.date.startsWith(monthPrefix) && clientIds.has(s.clientId));
    const diff = buildScenarioDiff(liveTargets, snapMonth);
    const plan = buildScenarioPromotePlan(liveTargets, snapMonth);
    const unconfirmedDeletions = findUnconfirmedDeletions(diff.removed, baseline);
    const deletionSignature = unconfirmedDeletionSignature(unconfirmedDeletions);
    const deletionsConfirmed = unconfirmedDeletions.length === 0 || confirmedDeletionSignature === deletionSignature;
    // 반영은 지금 보는 달의 실제 근무와 비교한다. 시나리오가 다른 달 것이면 그 달 근무 전부가
    // 삭제 후보가 되므로 막는다 — 달을 넘기면 세션이 닫히지만 그 순서에만 기대지 않는다.
    const activeYear = scenario.activeYear;
    const activeMonth = scenario.activeMonth;
    const otherMonth = activeYear !== null && activeMonth !== null && `${activeYear}-${pad2(activeMonth)}-` !== monthPrefix
      ? { year: activeYear, month: activeMonth } : null;
    // 반영이 새로 쓸 근무 가운데 서버가 배정 불가로 막을 것 — 확인 창이 인력별로 보여 준다(메모리의 목록만 본다, 읽기 0).
    const { assignmentIssues, blockingCount, workersLoaded } = promoteAssignmentCheck(diff.added, clients, workers);
    const promoteBlockedReason = promoteBlockedReasonOf({
      interrupted: promotionInterrupted || active?.promotion?.status === "interrupted",
      otherMonth,
      snapshotOutsideMonth: scenario.workingSnapshot.length > 0 && snapMonth.length === 0,
      schedulesLoaded,
      missingClients: [...clientIds].some((id) => !selectedClientIds.includes(id)),
      assignmentIssueCount: blockingCount,
      workersLoaded,
      unconfirmedRepromote: repromoteReview && !repromoteReview.confirmed ? repromoteReview.promotion : null,
      unconfirmedDeletionCount: deletionsConfirmed ? null : unconfirmedDeletions.length,
    });
    const deletionReview = {
      items: unconfirmedDeletions,
      confirmed: deletionsConfirmed,
      setConfirmed: (checked: boolean) => setConfirmedDeletionSignature(checked ? deletionSignature : null),
    };
    return {
      snapMonth, clientIds, liveTargets, diff, plan, writeCount: promoteWriteCount(plan), promoteBlockedReason, deletionReview, assignmentIssues,
      repromoteReview,
    };
  }, [scenario.workingSnapshot, scenario.scenarios, scenario.activeId, scenario.activeYear, scenario.activeMonth, schedules, schedulesLoaded, monthPrefix, selectedClientIds, promotionInterrupted, confirmedDeletionSignature, confirmedRepromoteAt, clients, workers]);

  const handleScenarioPromote = useCallback(async () => {
    if (promoteScope.promoteBlockedReason) { toast.error(promoteScope.promoteBlockedReason); return; }
    setApplyingScenario(true);
    const { plan } = promoteScope;
    const scenarioId = scenario.activeId;
    const counts = { added: plan.writes.length, deleted: plan.deleteIds.length };
    try {
      // ⚠️ 삭제가 먼저다. 시간이 바뀐 근무는 diff에서 삭제+추가로 나타나므로,
      //    저장을 먼저 하면 옛 근무와 겹쳐 서버가 거부한다.
      if (plan.deleteIds.length > 0) await deleteSchedulesBatch(plan.deleteIds);
      if (plan.writes.length > 0) await saveSchedulesBatch(plan.writes);
      const marked = await recordPromotion(scenarioId, "promoted", counts);
      toast.success(
        `시나리오를 실제 근무표에 반영했습니다. (추가 ${plan.writes.length}건 · 삭제 ${plan.deleteIds.length}건 · 유지 ${plan.keptCount}건)`,
      );
      if (!marked) toast.error("반영은 끝났지만 시나리오에 '반영됨' 표시를 남기지 못했습니다. 이 시나리오를 다시 반영하지 마세요.", { duration: 10000 });
      closeApplyModal();
      await scenario.exitScenario();
    } catch (error) {
      setPromotionInterrupted(true);
      // 새로 고침한 뒤에도 다시 반영하지 않게 문서에 남긴다(설계 D4-05). 남기지 못하면 이 화면에서만 막는다.
      await recordPromotion(scenarioId, "interrupted", counts);
      await restoreAfterInterruptedPromote(error, promoteScope.diff.removed, [...promoteScope.clientIds], monthPrefix, user);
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
