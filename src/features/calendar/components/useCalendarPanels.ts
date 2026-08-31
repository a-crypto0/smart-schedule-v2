// src/features/calendar/components/useCalendarPanels.ts
// 달력이 띄우는 드로어·모달의 열림 상태.
//
// UnifiedCalendar 상단에 `useState` 14개가 늘어서 있어 "이 컴포넌트가 무슨 상태를 갖는가"가
// 데이터·필터·설정 상태와 섞여 보이지 않았다. 여는 것/닫는 것만 모아 분리(동작 불변).
"use client";
import { useCallback, useMemo, useState } from "react";
import type { CoachModalState, ScheduleModalState, TodoModalState } from "@/types";

const CLOSED_MODAL = { isOpen: false, mode: "create", date: null, data: null } as const;

/** 일괄 작업 드로어 — 달력 옆에서 밀려 나오고, 서로 배타적이지 않다. */
export type BulkDrawerKey = "import" | "monthCopy" | "voucherFill" | "autoRoster" | "pattern";
export type BulkDrawerState = Record<BulkDrawerKey, boolean>;

export function useCalendarPanels() {
  // 드로어(달력 옆에서 밀려 나오는 패널)
  const [showPatternPanel, setShowPatternPanel] = useState(false);
  const [showMonthCopyPanel, setShowMonthCopyPanel] = useState(false);
  const [showVoucherFillPanel, setShowVoucherFillPanel] = useState(false);
  const [showAutoRosterPanel, setShowAutoRosterPanel] = useState(false);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [showScenarioPanel, setShowScenarioPanel] = useState(false);
  const [showComparePanel, setShowComparePanel] = useState(false);
  // 모달
  const [showGlossary, setShowGlossary] = useState(false);
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [scheduleModal, setScheduleModal] = useState<ScheduleModalState>({ ...CLOSED_MODAL });
  const [todoModal, setTodoModal] = useState<TodoModalState>({ ...CLOSED_MODAL });
  const [coachModal, setCoachModal] = useState<CoachModalState>({ ...CLOSED_MODAL });
  // 날짜 셀을 눌렀을 때 뜨는 "무엇을 추가할까" 메뉴 (좌표 포함)
  const [actionMenu, setActionMenu] = useState<{ date: string; x: number; y: number } | null>(null);

  // 일괄 작업 드로어는 열림 여부와 닫기가 기계적으로 같아, 소비처에 개별 prop 10개로
  // 넘기면 배선만 보이고 의도가 안 보인다. 한 묶음으로 접어 전달한다.
  const bulkDrawers = useMemo(() => ({
    import: showImportPanel,
    monthCopy: showMonthCopyPanel,
    voucherFill: showVoucherFillPanel,
    autoRoster: showAutoRosterPanel,
    pattern: showPatternPanel,
  }), [showImportPanel, showMonthCopyPanel, showVoucherFillPanel, showAutoRosterPanel, showPatternPanel]);

  const closeBulkDrawer = useCallback((key: BulkDrawerKey) => {
    const setters: Record<BulkDrawerKey, (value: boolean) => void> = {
      import: setShowImportPanel,
      monthCopy: setShowMonthCopyPanel,
      voucherFill: setShowVoucherFillPanel,
      autoRoster: setShowAutoRosterPanel,
      pattern: setShowPatternPanel,
    };
    setters[key](false);
  }, []);

  return {
    bulkDrawers, closeBulkDrawer,
    showPatternPanel, setShowPatternPanel,
    showMonthCopyPanel, setShowMonthCopyPanel,
    showVoucherFillPanel, setShowVoucherFillPanel,
    showAutoRosterPanel, setShowAutoRosterPanel,
    showImportPanel, setShowImportPanel,
    showScenarioPanel, setShowScenarioPanel,
    showComparePanel, setShowComparePanel,
    showGlossary, setShowGlossary,
    showApplyModal, setShowApplyModal,
    scheduleModal, setScheduleModal,
    todoModal, setTodoModal,
    coachModal, setCoachModal,
    actionMenu, setActionMenu,
  };
}
