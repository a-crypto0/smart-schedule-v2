// src/features/calendar/components/CalendarScenarioPanels.tsx
// 시나리오(what-if) 드로어·모달 묶음 — 관리 드로어, 원본↔시나리오 비교, 실제 반영 확인.
// UnifiedCalendar에서 마운트 JSX만 분리(동작 불변). CalendarBulkPanels와 같은 자리·같은 역할이다.
"use client";
import { PanelBackdrop } from "@/components/ui/PanelBackdrop";
import { ScenarioPanel } from "@/features/calendar/components/ScenarioPanel";
import { ScenarioComparePanel } from "@/features/calendar/components/ScenarioComparePanel";
import { ScenarioApplyModal } from "@/features/calendar/components/ScenarioApplyModal";
import type { CalendarPanels } from "@/features/calendar/components/useCalendarPanels";
import type { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";
import type { useScenarioWindows } from "@/features/calendar/components/useScenarioWindows";
import type { Client, Schedule } from "@/types";

interface Props {
  year: number;
  month: number;
  monthPrefix: string;
  /** 세 창의 열림·닫기 */
  panels: Pick<CalendarPanels,
    | "showScenarioPanel" | "showComparePanel" | "showApplyModal"
    | "closeScenarioPanel" | "closeComparePanel" | "closeApplyModal">;
  /** 시나리오 세션 — 목록·열린 시나리오·스냅샷·이름 바꾸기·지우기 */
  scenario: Pick<ReturnType<typeof useScenarioEditor>,
    | "isActive" | "scenarios" | "activeId" | "activeName" | "workingSnapshot" | "renameScenario" | "removeScenario">;
  /** 새 창으로 만들기·열기, 편집 종료, 실제 반영과 그 범위(더해지고 지워지는 건수·막힌 이유·삭제 확인) */
  windows: Pick<ReturnType<typeof useScenarioWindows>,
    | "applyingScenario" | "promoteScope" | "scenarioSourceSchedules"
    | "createScenarioWindow" | "openSavedScenarioWindow" | "handleExitScenario" | "handleScenarioPromote">;
  /** 고른 대상자가 있고 이달 근무를 다 받았을 때만 새로 만든다. */
  canCreate: boolean;
  clients: Client[];
  /** 비교용 원본 — 시나리오 스냅샷이 아니라 실제 근무다. */
  original: Schedule[];
}

export function CalendarScenarioPanels({
  year, month, monthPrefix, panels, scenario, windows, canCreate, clients, original,
}: Props) {
  const { showScenarioPanel, showComparePanel, showApplyModal, closeScenarioPanel, closeComparePanel, closeApplyModal } = panels;
  const { isActive: scenarioActive, scenarios, activeId, activeName, workingSnapshot: snapshot } = scenario;
  const { promoteScope } = windows;
  return (
    <>
      {/* 시나리오 관리 드로어 */}
      {showScenarioPanel && (
        <>
          <PanelBackdrop label="시나리오 패널 닫기" onClick={closeScenarioPanel} />
          <ScenarioPanel
            year={year}
            month={month}
            scenarios={scenarios}
            activeId={activeId}
            sourceCount={windows.scenarioSourceSchedules.length}
            canCreate={canCreate}
            onCreate={windows.createScenarioWindow}
            onOpen={windows.openSavedScenarioWindow}
            onExit={windows.handleExitScenario}
            onRename={scenario.renameScenario}
            onRemove={scenario.removeScenario}
            onClose={closeScenarioPanel}
          />
        </>
      )}

      {/* 원본 ↔ 시나리오 비교 드로어 */}
      {showComparePanel && scenarioActive && (
        <>
          <PanelBackdrop label="비교 패널 닫기" onClick={closeComparePanel} />
          <ScenarioComparePanel
            year={year}
            month={month}
            monthPrefix={monthPrefix}
            original={original}
            snapshot={snapshot}
            clients={clients}
            onClose={closeComparePanel}
          />
        </>
      )}

      {/* 실제 반영(promote) 확인 모달 */}
      {scenarioActive && (
        <ScenarioApplyModal
          isOpen={showApplyModal}
          name={activeName}
          year={year}
          month={month}
          addedCount={promoteScope.diff.added.length}
          removedCount={promoteScope.diff.removed.length}
          keptCount={promoteScope.diff.keptCount}
          scopeLabel={`대상자 ${promoteScope.clientIds.size}명`}
          applying={windows.applyingScenario}
          promoteBlockedReason={promoteScope.promoteBlockedReason}
          deletionReview={promoteScope.deletionReview}
          assignmentIssues={promoteScope.assignmentIssues}
          onConfirm={windows.handleScenarioPromote}
          onClose={closeApplyModal}
        />
      )}
    </>
  );
}
