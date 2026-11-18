// src/features/calendar/components/useCalendarActions.ts
// 근무표 화면에서 누르면 일어나는 일 — 근무·할 일·주거코치 창 열기, 날짜 칸·카드 클릭, 대상자를
// 먼저 고르라는 안내, 시나리오 모드의 쓰기 차단, 범위 선택 토글, 이달 채우기 여는 동작, 주소 바로 가기(?open=).
//
// UnifiedCalendar에서 분리(동작 불변). 셀로 내려가는 핸들러(viewHandlers)는 참조가 안정돼야
// CalendarCell memo가 유효하므로 useCallback과 의존 배열을 그대로 옮겼다. 이달 삭제·내보내기·
// 실행 취소·시나리오 창은 각자 훅(useMonthDelete·useCalendarExport·useUndoStack·useScenarioWindows)이 맡는다.
"use client";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { format, startOfMonth } from "date-fns";
import toast from "react-hot-toast";
import { toggleTodoDone } from "@/services/todo.service";
import type { CalendarLaunchAction } from "@/features/calendar/calendarLaunch";
import type { CalendarViewHandlers } from "@/features/calendar/components/CalendarViews";
import { useCalendarBulkActions } from "@/features/calendar/components/useCalendarBulkActions";
import { useCalendarLaunchAction } from "@/features/calendar/components/useCalendarLaunchAction";
import type { CalendarPanels } from "@/features/calendar/components/useCalendarPanels";
import type { CalendarPermissions } from "@/features/calendar/components/useCalendarPermissions";
import type { CalendarView } from "@/features/calendar/components/useCalendarPreferences";
import type { useCalendarSelection } from "@/features/calendar/components/useCalendarSelection";
import type { HouseCoachShift, Schedule, Todo } from "@/types";

// 권한이 없거나 시나리오 모드일 때 넘기는 no-op. 인라인 `() => {}`를 쓰면 매 렌더 새 함수가 되어
// CalendarCell의 React.memo 얕은 비교가 항상 실패한다(42개 셀 전체 리렌더).
const NOOP = () => {};

interface Options {
  /** 홈 바로 가기가 연 채 시작하라고 한 창(`?open=`) */
  launchAction?: CalendarLaunchAction;
  userReady: boolean;
  year: number;
  month: number;
  currentDate: Date;
  view: CalendarView;
  selectedClientIds: string[];
  scenarioActive: boolean;
  /** 월 달력·쓰기 권한·시나리오 아님 — 범위 선택을 쓸 수 있는가 */
  canSelectDates: boolean;
  permissions: Pick<CalendarPermissions, "canWrite" | "canWriteSelectedClient" | "canEditCoach" | "canOpenWorkerSchedule">;
  panels: Pick<CalendarPanels,
    | "actionMenu" | "setActionMenu" | "setScheduleModal" | "setTodoModal" | "setCoachModal" | "setShowWorkerSchedule"
    | "setShowMonthCopyPanel" | "setShowPatternPanel" | "setShowImportPanel" | "setShowVoucherFillPanel" | "setShowAutoRosterPanel">;
  selection: Pick<ReturnType<typeof useCalendarSelection>, "pickDate" | "pickSchedule" | "toggleSelectionMode">;
  setClientFilterOpenSignal: Dispatch<SetStateAction<number>>;
  onOpenSummary: () => void;
}

export function useCalendarActions({
  launchAction, userReady, year, month, currentDate, view, selectedClientIds, scenarioActive, canSelectDates,
  permissions: { canWrite, canWriteSelectedClient, canEditCoach, canOpenWorkerSchedule },
  panels: {
    actionMenu, setActionMenu, setScheduleModal, setTodoModal, setCoachModal, setShowWorkerSchedule,
    setShowMonthCopyPanel, setShowPatternPanel, setShowImportPanel, setShowVoucherFillPanel, setShowAutoRosterPanel,
  },
  selection: { pickDate, pickSchedule, toggleSelectionMode },
  setClientFilterOpenSignal, onOpenSummary,
}: Options) {
  // 대상자를 고르지 않은 채 쓰기 동작을 시도한 경우 — 아무 반응이 없으면 "고장난 줄" 오해한다.
  // 빈 셀 클릭·"+ 근무 추가"·범위 선택 세 곳이 같은 말을 하고 같은 필터를 연다.
  const promptClientSelection = useCallback(() => {
    toast("먼저 위 ‘대상자’ 필터에서 담당 대상자를 선택하세요.", { icon: "ℹ️" });
    setClientFilterOpenSignal((n) => n + 1);
  }, [setClientFilterOpenSignal]);

  const handleDateClick = useCallback(
    (date: string, x: number, y: number, modifiers: { shiftKey: boolean }) => {
      if (canWriteSelectedClient) {
        if (pickDate(date, modifiers) === "selected") return;
        setActionMenu({ date, x, y });
        return;
      }
      // 쓰기 권한은 있으나(관리/복지사) 담당 대상자를 아직 고르지 않은 경우.
      if (canWrite) promptClientSelection();
    },
    [canWriteSelectedClient, canWrite, promptClientSelection, setActionMenu, pickDate],
  );

  // 현재 보는 달에 오늘이 포함되면 오늘, 아니면 그 달 1일을 기본 날짜로.
  const defaultCreateDate = () =>
    year === new Date().getFullYear() && month === new Date().getMonth() + 1
      ? format(new Date(), "yyyy-MM-dd")
      : format(startOfMonth(currentDate), "yyyy-MM-dd");

  // 대상자를 정확히 1명만 선택한 상태면 추가 모달에 그 대상자를 미리 채운다
  // (여러 명 선택 시엔 어느 대상자인지 모호하므로 비운다)
  const presetClientId = selectedClientIds.length === 1 ? selectedClientIds[0] : undefined;
  const openCreateSchedule = useCallback((date: string) =>
    setScheduleModal({ isOpen: true, mode: "create", date, data: null, presetClientId }), [setScheduleModal, presetClientId]);

  // "근무 추가"(데스크톱 툴바·모바일 더보기 메뉴)와 홈 바로 가기(`?open=add`)의 공통 핸들러
  const handleAddSchedule = () => {
    if (!canWriteSelectedClient) { promptClientSelection(); return; }
    openCreateSchedule(defaultCreateDate());
  };

  // 셀에 내려가는 핸들러는 참조가 안정돼야 CalendarCell memo가 유효하다.
  // 수정자 키·범위 선택 모드에서는 편집 대신 그 근무를 선택 목록에 넣는다.
  const openEditSchedule = useCallback(
    (s: Schedule, modifiers?: { shiftKey: boolean; metaKey: boolean }) => {
      if (pickSchedule(s.id, modifiers) === "selected") return;
      setScheduleModal({ isOpen: true, mode: "edit", date: s.date, data: s });
    },
    [setScheduleModal, pickSchedule],
  );
  const openCreateTodo = (date: string) =>
    setTodoModal({ isOpen: true, mode: "create", date, data: null, presetClientId });
  const openEditTodo = useCallback((t: Todo) =>
    setTodoModal({ isOpen: true, mode: "edit", date: t.date, data: t }), [setTodoModal]);
  const openCreateCoach = (date: string) =>
    setCoachModal({ isOpen: true, mode: "create", date, data: null });
  const openEditCoach = useCallback((s: HouseCoachShift) =>
    setCoachModal({ isOpen: true, mode: "edit", date: s.date, data: s }), [setCoachModal]);

  // 시나리오 모드에서는 근무만 스냅샷으로 편집한다 — 할일/주거코치는 실제 데이터라 안내 후 막는다.
  const blockInScenario = useCallback(() => {
    toast("시나리오에서는 근무만 편집할 수 있어요. (할일·주거코치는 실제 데이터)", { icon: "ℹ️" });
  }, []);

  // "이달 채우기" 메뉴와 빈 달 안내가 같은 여는 동작을 쓴다.
  const fillActions = useCalendarBulkActions({
    scenarioActive, blockInScenario, selectedClientCount: selectedClientIds.length,
    setShowMonthCopyPanel, setShowPatternPanel, setShowImportPanel, setShowVoucherFillPanel, setShowAutoRosterPanel,
  });
  // 홈 바로 가기(`?open=`)가 가리키는 창을 준비되는 대로 한 번 연다.
  useCalendarLaunchAction(launchAction, {
    userReady, hasSelectedClients: selectedClientIds.length > 0, canWrite, canWriteSelectedClient,
    canOpenWorkerSchedule, onAdd: handleAddSchedule, onPromptClientSelection: promptClientSelection,
    onOpenSummary, onOpenWorkerSchedule: () => setShowWorkerSchedule(true),
  });

  // 범위 선택을 못 쓰는 이유는 셋뿐이다 — 무반응 대신 무엇을 먼저 해야 하는지 말해준다.
  const blockSelection = () => {
    if (scenarioActive) { blockInScenario(); return; }
    if (view !== "month") { toast("범위 선택은 월 달력에서만 쓸 수 있어요.", { icon: "ℹ️" }); return; }
    promptClientSelection();
  };
  const toggleSelection = () => (canSelectDates ? toggleSelectionMode() : blockSelection());

  // 날짜 칸 메뉴 — 근무는 시나리오에서도 열고(스냅샷 편집기), 할 일·주거코치는 막는다.
  const handleActionSelect = (type: "schedule" | "todo" | "coach") => {
    if (!actionMenu) return;
    if (type === "schedule") openCreateSchedule(actionMenu.date);
    else if (scenarioActive) blockInScenario();
    else if (type === "todo") openCreateTodo(actionMenu.date);
    else if (canEditCoach) openCreateCoach(actionMenu.date);
  };

  const handleTodoToggle = useCallback(async (id: string, isDone: boolean) => {
    if (!canWriteSelectedClient || scenarioActive) return;
    try { await toggleTodoDone(id, isDone); }
    catch { toast.error("변경 중 오류가 발생했습니다."); }
  }, [canWriteSelectedClient, scenarioActive]);

  const viewHandlers: CalendarViewHandlers = {
    onDateClick: handleDateClick,
    onScheduleClick: openEditSchedule,
    onTodoClick: scenarioActive ? blockInScenario : openEditTodo,
    onTodoToggle: scenarioActive ? NOOP : handleTodoToggle,
    onCoachShiftClick: scenarioActive ? blockInScenario : (canEditCoach ? openEditCoach : NOOP),
    onQuickAdd: canWriteSelectedClient ? openCreateSchedule : undefined,
  };

  return {
    presetClientId, promptClientSelection, blockInScenario, fillActions,
    addSchedule: handleAddSchedule, selectDateAction: handleActionSelect, toggleSelection, viewHandlers,
  };
}
