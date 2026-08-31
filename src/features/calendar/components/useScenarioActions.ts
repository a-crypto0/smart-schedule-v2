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
import { buildScenarioPromotePlan, promoteWriteCount } from "@/domain/scenario/scenarioPromote";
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
  monthPrefix: string;
  filterWorkers: string[];
  /** 바우처(서비스) 필터 — 시나리오도 화면에 보이는 근무만 복제한다. */
  filterServices: string[];
  selectedClientIds: string[];
  closeComparePanel: () => void;
  closeApplyModal: () => void;
  closeScenarioPanel: () => void;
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

  // 적용(promote) 범위 — 시나리오 스냅샷의 대상자들, 이번 달.
  // ⚠️ 계획은 **바뀐 것만** 쓴다(전체 교체 아님). 유지되는 근무는 문서를 건드리지 않아
  //    감사 로그·캐시 무효화·부분 실패 위험이 모두 그만큼 줄어든다.
  const promoteScope = useMemo(() => {
    const snapMonth = scenario.workingSnapshot.filter((s) => s.date.startsWith(monthPrefix));
    const clientIds = new Set(snapMonth.map((s) => s.clientId));
    const liveTargets = schedules.filter((s) => s.date.startsWith(monthPrefix) && clientIds.has(s.clientId));
    const diff = buildScenarioDiff(liveTargets, snapMonth);
    const plan = buildScenarioPromotePlan(liveTargets, snapMonth);
    return { snapMonth, clientIds, liveTargets, diff, plan, writeCount: promoteWriteCount(plan) };
  }, [scenario.workingSnapshot, schedules, monthPrefix]);

  const handleScenarioPromote = useCallback(async () => {
    setApplyingScenario(true);
    const { plan } = promoteScope;
    let savedCount = 0;
    try {
      // ⚠️ 삭제가 먼저다. 시간이 바뀐 근무는 diff에서 삭제+추가로 나타나므로,
      //    저장을 먼저 하면 옛 근무와 겹쳐 서버가 거부한다.
      if (plan.deleteIds.length > 0) await deleteSchedulesBatch(plan.deleteIds);
      try {
        if (plan.writes.length > 0) {
          await saveSchedulesBatch(plan.writes, (done) => { savedCount = done; });
        }
      } catch (saveError) {
        // 삭제→저장이 비원자적이라, 저장이 실패하면 지운 것을 되돌린다.
        // 되돌릴 대상이 그 달 전체가 아니라 **실제로 지운 것**뿐이라 복구도 가볍다.
        if (plan.restores.length > 0) {
          try { await saveSchedulesBatch(plan.restores); } catch { /* 복구 실패는 아래 안내로 이어짐 */ }
        }
        throw saveError;
      }
      toast.success(
        `시나리오를 실제 근무표에 반영했습니다. (추가 ${plan.writes.length}건 · 삭제 ${plan.deleteIds.length}건 · 유지 ${plan.keptCount}건)`,
      );
      closeApplyModal();
      await scenario.exitScenario();
    } catch (error) {
      // 청크는 각각 독립 트랜잭션이라 앞선 청크는 이미 반영돼 있다. 어디까지 됐는지 알려야
      // 사용자가 "다시 누르면 되는지"를 판단할 수 있다(계획은 매번 실제 근무에서 다시 계산돼
      // 재실행이 안전하다).
      const progress = savedCount > 0 && savedCount < plan.writes.length
        ? ` (${savedCount}/${plan.writes.length}건까지 반영됨 — 다시 누르면 나머지만 반영됩니다)`
        : "";
      toast.error(
        scheduleErrorMessage(error, "반영 중 오류가 발생했습니다. 달력을 확인해주세요.") + progress,
      );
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
