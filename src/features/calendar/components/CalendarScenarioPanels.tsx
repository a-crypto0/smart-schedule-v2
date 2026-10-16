// src/features/calendar/components/CalendarScenarioPanels.tsx
// 시나리오(what-if) 드로어·모달 묶음 — 관리 드로어, 원본↔시나리오 비교, 실제 반영 확인.
// UnifiedCalendar에서 마운트 JSX만 분리(동작 불변). CalendarBulkPanels와 같은 자리·같은 역할이다.
"use client";
import { ScenarioPanel } from "@/features/calendar/components/ScenarioPanel";
import { ScenarioComparePanel } from "@/features/calendar/components/ScenarioComparePanel";
import { ScenarioApplyModal, type ScenarioDeletionReview } from "@/features/calendar/components/ScenarioApplyModal";
import type { Client, ScenarioSchedule, Schedule, ScheduleScenario } from "@/types";

interface Props {
  year: number;
  month: number;
  monthPrefix: string;
  scenarioActive: boolean;
  showScenarioPanel: boolean;
  showComparePanel: boolean;
  showApplyModal: boolean;
  scenarios: ScheduleScenario[];
  activeId: string | null;
  activeName: string;
  sourceCount: number;
  canCreate: boolean;
  clients: Client[];
  /** 비교용 원본 — 시나리오 스냅샷이 아니라 실제 근무다. */
  original: Schedule[];
  snapshot: ScenarioSchedule[];
  addedCount: number;
  removedCount: number;
  keptCount: number;
  scopeLabel: string;
  applying: boolean;
  promoteBlockedReason: string | null;
  deletionReview: ScenarioDeletionReview;
  onCreate: (name: string) => void;
  onOpen: (id: string) => void;
  onExit: () => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onCloseScenarioPanel: () => void;
  onCloseComparePanel: () => void;
  onCloseApplyModal: () => void;
  onPromote: () => void;
}

function PanelBackdrop({ onClick, label }: { onClick: () => void; label: string }) {
  return <button type="button" className="no-print fixed inset-0 z-30 bg-black/20" aria-label={label} onClick={onClick} />;
}

export function CalendarScenarioPanels({
  year, month, monthPrefix, scenarioActive,
  showScenarioPanel, showComparePanel, showApplyModal,
  scenarios, activeId, activeName, sourceCount, canCreate,
  clients, original, snapshot,
  addedCount, removedCount, keptCount, scopeLabel, applying, promoteBlockedReason, deletionReview,
  onCreate, onOpen, onExit, onRename, onRemove,
  onCloseScenarioPanel, onCloseComparePanel, onCloseApplyModal, onPromote,
}: Props) {
  return (
    <>
      {/* 시나리오 관리 드로어 */}
      {showScenarioPanel && (
        <>
          <PanelBackdrop label="시나리오 패널 닫기" onClick={onCloseScenarioPanel} />
          <ScenarioPanel
            year={year}
            month={month}
            scenarios={scenarios}
            activeId={activeId}
            sourceCount={sourceCount}
            canCreate={canCreate}
            onCreate={onCreate}
            onOpen={onOpen}
            onExit={onExit}
            onRename={onRename}
            onRemove={onRemove}
            onClose={onCloseScenarioPanel}
          />
        </>
      )}

      {/* 원본 ↔ 시나리오 비교 드로어 */}
      {showComparePanel && scenarioActive && (
        <>
          <PanelBackdrop label="비교 패널 닫기" onClick={onCloseComparePanel} />
          <ScenarioComparePanel
            year={year}
            month={month}
            monthPrefix={monthPrefix}
            original={original}
            snapshot={snapshot}
            clients={clients}
            onClose={onCloseComparePanel}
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
          addedCount={addedCount}
          removedCount={removedCount}
          keptCount={keptCount}
          scopeLabel={scopeLabel}
          applying={applying}
          promoteBlockedReason={promoteBlockedReason}
          deletionReview={deletionReview}
          onConfirm={onPromote}
          onClose={onCloseApplyModal}
        />
      )}
    </>
  );
}
