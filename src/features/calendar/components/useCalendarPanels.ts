// src/features/calendar/components/useCalendarPanels.ts
// 달력이 띄우는 드로어·모달의 열림 상태.
//
// UnifiedCalendar 상단에 `useState` 14개가 늘어서 있어 "이 컴포넌트가 무슨 상태를 갖는가"가
// 데이터·필터·설정 상태와 섞여 보이지 않았다. 여는 것/닫는 것만 모아 분리(동작 불변).
// 다른 팀 근무표·일괄 작성/수정 창도 여기서 연다 — 열림 상태가 화면 곳곳에 흩어지지 않게(A5-051).
"use client";
import { useCallback, useMemo, useState } from "react";
import type { BulkMode } from "@/features/calendar/components/BulkSchedulePanel";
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
  // 다른 팀 지원인력 1명의 한 달 근무(읽기 전용) — 사회복지사만 연다.
  const [showWorkerSchedule, setShowWorkerSchedule] = useState(false);
  // 달력에서 날짜·근무를 고른 뒤 여는 일괄 작성/수정 — null이면 닫힘.
  const [bulkMode, setBulkMode] = useState<BulkMode | null>(null);
  // 일괄 작성 열기 — 선택 바 단추와 Ctrl+Enter가 같이 쓴다(단축키 effect 의존이라 참조를 고정한다).
  const openBulkCreate = useCallback(() => setBulkMode("create"), []);

  // 시나리오 창 닫기 — useScenarioActions에 넘기므로 참조가 안정돼야 그쪽 useCallback이 매번 새로 만들어지지 않는다.
  const closeComparePanel = useCallback(() => setShowComparePanel(false), []);
  const closeApplyModal = useCallback(() => setShowApplyModal(false), []);
  const closeScenarioPanel = useCallback(() => setShowScenarioPanel(false), []);
  // 편집 창(근무·할 일·주거코치)이 떠 있으면 달력 단축키(Ctrl+Z·Ctrl+Enter)를 무시한다.
  const isEditModalOpen = scheduleModal.isOpen || todoModal.isOpen || coachModal.isOpen;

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
    showScenarioPanel, setShowScenarioPanel, closeScenarioPanel,
    showComparePanel, setShowComparePanel, closeComparePanel,
    showGlossary, setShowGlossary,
    showApplyModal, setShowApplyModal, closeApplyModal,
    scheduleModal, setScheduleModal,
    todoModal, setTodoModal,
    coachModal, setCoachModal,
    isEditModalOpen,
    actionMenu, setActionMenu,
    showWorkerSchedule, setShowWorkerSchedule,
    bulkMode, setBulkMode, openBulkCreate,
  };
}

export type CalendarPanels = ReturnType<typeof useCalendarPanels>;
