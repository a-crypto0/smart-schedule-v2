// src/features/calendar/components/UnifiedCalendar.tsx
"use client";
import { useEffect, useState, useMemo, useCallback } from "react";
import { format, startOfMonth, parseISO, isValid } from "date-fns";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors,
} from "@dnd-kit/core";
import { useCalendarData } from "./useCalendarData";
import { useUndoStack } from "./useUndoStack";
import { useCalendarPreferences } from "./useCalendarPreferences";
import { useCalendarFilters } from "./useCalendarFilters";
import { useCalendarDrag } from "./useCalendarDrag";
import { useCalendarExport } from "./useCalendarExport";
import { useCalendarPanels } from "./useCalendarPanels";
import { useCalendarViewModel } from "./useCalendarViewModel";
import { useCalendarSelection } from "./useCalendarSelection";
import { useScenarioActions } from "./useScenarioActions";
import { useMonthDelete } from "./useMonthDelete";
import { DateActionMenu } from "./DateActionMenu";
import { CalendarEditModals } from "./CalendarEditModals";
import { ScheduleCard } from "./cards/ScheduleCard";
import { TodoCard } from "./cards/TodoCard";
import { HouseCoachCard } from "./cards/HouseCoachCard";
import { toggleTodoDone } from "@/services/todo.service";
import { useAuth } from "@/lib/auth-context";
import { getCalendarSelectAllClientIds, isAssignedToClient } from "@/domain/access/permissions";
import { useValidationClientScope } from "@/features/calendar/components/useValidationClientScope";
import { canEditScheduling, hasAnyRole, hasRole, isCenterViewer, isWorkerOnlyUser } from "@/domain/access/roles";
import { hasCenterWideTodosInMonth } from "@/domain/schedule/todoFilters";
import { buildTeamGroups } from "@/features/calendar/components/helpers/teamGroups";
import { ServiceLegend } from "./ServiceLegend";
import { WorkerLegend } from "./WorkerLegend";
import { DragHintBar } from "./DragHintBar";
import { GlossaryModal } from "@/features/calendar/help/GlossaryModal";
import toast from "react-hot-toast";
import type { Schedule, Todo, HouseCoachShift } from "@/types";
import { CalendarCommandBar } from "@/features/calendar/components/CalendarCommandBar";
import { CalendarFilterBar } from "@/features/calendar/components/CalendarFilterBar";
import { AssignedClientFilterBar } from "@/features/calendar/components/AssignedClientFilterBar";
import { CalendarViews } from "@/features/calendar/components/CalendarViews";
import { CalendarSummaryDock } from "@/features/calendar/components/CalendarSummaryDock";
import { CalendarBulkPanels } from "@/features/calendar/components/CalendarBulkPanels";
import { CalendarSelectionBar } from "@/features/calendar/components/CalendarSelectionBar";
import type { BulkMode } from "@/features/calendar/components/BulkSchedulePanel";
import { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";
import { useInitialScenario } from "@/features/calendar/components/useInitialScenario";
import { ScenarioBanner } from "@/features/calendar/components/ScenarioBanner";
import { CalendarScenarioPanels } from "@/features/calendar/components/CalendarScenarioPanels";
import { WorkerScheduleViewer } from "@/features/calendar/components/WorkerScheduleViewer";

// 권한이 없거나 시나리오 모드일 때 넘기는 no-op. 인라인 `() => {}`를 쓰면 매 렌더 새 함수가 되어
// CalendarCell의 React.memo 얕은 비교가 항상 실패한다(42개 셀 전체 리렌더).
const NOOP = () => {};

export function UnifiedCalendar({ initialClients = [], initialDate, initialScenarioId }: { initialClients?: string[]; initialDate?: string; initialScenarioId?: string }) {
  const { user } = useAuth();
  const [currentDate, setCurrentDate] = useState(() => {
    if (initialDate) {
      const parsed = parseISO(initialDate);
      if (isValid(parsed)) return parsed;
    }
    return new Date();
  });
  // 필터·레이어 상태(대상자/근무자/바우처 필터, 근무·할일·주거코치 레이어) — useCalendarFilters로 분리.
  const {
    layers, setLayers, filterWorkers, setFilterWorkers, filterClients, setFilterClients,
    filterServices, setFilterServices, clientFilterOpenSignal, setClientFilterOpenSignal, toggleClientFilter,
    mobileFilterOpen, setMobileFilterOpen,
  } = useCalendarFilters(initialClients);
  const [isCopyMode, setIsCopyMode] = useState(false); // 데스크톱 Ctrl/Meta 누름
  const [copyToggle, setCopyToggle] = useState(false);  // 터치용 "복사 모드" 토글
  const [showWorkerSchedule, setShowWorkerSchedule] = useState(false);
  // 드로어·모달 열림 상태 — useCalendarPanels로 분리(동작 불변).
  const {
    showPatternPanel, setShowPatternPanel,
    setShowMonthCopyPanel,
    showVoucherFillPanel, setShowVoucherFillPanel,
    showAutoRosterPanel, setShowAutoRosterPanel,
    bulkDrawers, closeBulkDrawer,
    setShowImportPanel,
    showScenarioPanel, setShowScenarioPanel,
    showComparePanel, setShowComparePanel,
    showGlossary, setShowGlossary,
    showApplyModal, setShowApplyModal,
    scheduleModal, setScheduleModal,
    todoModal, setTodoModal,
    coachModal, setCoachModal,
    actionMenu, setActionMenu,
  } = useCalendarPanels();
  // useScenarioActions에 넘길 닫기 동작 — 참조가 안정돼야 그쪽 useCallback이 매번 새로 만들어지지 않는다.
  const closeComparePanel = useCallback(() => setShowComparePanel(false), [setShowComparePanel]);
  const closeApplyModal = useCallback(() => setShowApplyModal(false), [setShowApplyModal]);
  const closeScenarioPanel = useCallback(() => setShowScenarioPanel(false), [setShowScenarioPanel]);

  // 마우스: 8px 이동 후 드래그 시작. 터치: 250ms 롱프레스 — 짧은 스와이프는 스크롤로 통과
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth() + 1;
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
  const selectedClientIds = filterClients;
  // 전체 조회 권한이 없는 순수 지원인력 (본인 근무만 표시)
  const isWorkerOnly = isWorkerOnlyUser(user);
  // 뷰 설정(뷰 모드·카드 색·범례·현황 패널·드래그 힌트) + localStorage 영속 — useCalendarPreferences로 분리.
  // 이월 히스토리 로드 여부(showSummaryPanel)를 결정하므로 데이터 구독보다 먼저 호출한다.
  const {
    view, changeView, colorBy, toggleColorBy, showLegend, toggleLegend,
    showSummaryPanel, setSummaryPanelOpen, dragHintDismissed, dismissDragHint,
  } = useCalendarPreferences({ user, isWorkerOnly });
  // 데이터 구독 계층(월 데이터·디렉터리·공휴일·패턴·이월 히스토리)은 훅으로 분리
  const {
    schedules, todos, coachShifts, coachConfig, clients, workers, coaches, searchClients,
    holidays, holidaySet, activePatterns, schedulesLoaded, historicalSchedules, historicalLoadFailed,
  } = useCalendarData(
    user, year, month, selectedClientIds,
    // 이월 히스토리·주거코치 근무는 소비처(현황·바우처·패턴 적용 / 코치 레이어)가 열렸을 때만 읽는다.
    showSummaryPanel || showVoucherFillPanel || showAutoRosterPanel || showPatternPanel, layers.coach,
  );
  const canWrite = canEditScheduling(user);
  // 저장 전 검증 조회에 쓰는 대상자 스코프 — 달력 필터가 아니라 rules 읽기 범위를 따른다.
  const validationScope = useValidationClientScope(user, clients);
  const canViewCenterWideTodos = hasAnyRole(user, ["admin", "staff"]); // 주거코치는 할일을 보지 않는다
  // 세션 실행취소 스택(수정 되돌리기) — 로직은 useUndoStack로 분리(동작 불변).
  const { undoCount, undoing, pushUndo, handleUndo } = useUndoStack({
    user,
    canWrite: !!canWrite,
    isAnyModalOpen: scheduleModal.isOpen || todoModal.isOpen || coachModal.isOpen,
  });
  const canWriteSelectedClient = !!canWrite && (
    hasRole(user, "admin")
    || (selectedClientIds.length > 0 && selectedClientIds.every((id) => isAssignedToClient(user, id, clients)))
  );
  // 주거코치 근무표는 관리자 전용이다. 사회복지사·지원인력은 달력에서 조회만 가능하다.
  const canEditCoach = canWriteSelectedClient && hasRole(user, "admin");
  // 본인이 담당(assignedStaffIds)하는 대상자 — 사회복지사가 검색 없이 이름 버튼으로 바로 고르기 위한 목록
  const myClients = useMemo(
    () => (user ? clients.filter((c) => c.assignedStaffIds?.includes(user.uid)) : []),
    [clients, user],
  );
  // 팀 단위 열람 — 로드된 대상자에서 팀별로 묶는다(사회복지사는 본인 팀, 관리자는 전체 팀).
  const teamGroups = useMemo(() => buildTeamGroups(clients), [clients]);
  const selectAllClientIds = useMemo(
    () => getCalendarSelectAllClientIds(user, clients),
    [clients, user],
  );
  const isStaffSelectAll = hasRole(user, "staff") && !hasRole(user, "admin");
  // 담당 대상자가 있고 전체 조회 UI가 있는 사용자(주로 사회복지사)에게만 노출
  const showMyClientsButtons = !isWorkerOnly && myClients.length > 0;
  // 데스크톱 Ctrl-드래그 또는 "복사 모드" 토글 → 드래그 시 복사
  const copyMode = isCopyMode || copyToggle;

  // 시나리오(복사본) 세션 — 실제 schedules를 건드리지 않고 편집/비교/적용.
  const scenario = useScenarioEditor({
    user,
    year, month, canWrite: !!canWrite, clients, workers, holidaySet,
  });
  const scenarioActive = scenario.isActive;
  useInitialScenario(initialScenarioId, scenario.scenarios, scenario.openScenario);
  // 시나리오 모드면 달력·현황·편집이 스냅샷을 바라본다(원본 schedules는 비교용으로 유지).
  const effectiveSchedules = scenarioActive ? (scenario.workingSnapshot as Schedule[]) : schedules;

  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(true); };
    const up = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);


  // 달력이 그리는 값 전부(그리드·권한 필터·화면 필터·버킷·범례·인쇄 머리글·색) —
  // useCalendarViewModel로 분리(동작 불변).
  const {
    gridDates, monthlySchedules,
    filteredSchedules, filteredCoachShifts,
    schedulesByDate, todosByDate, coachShiftsByDate,
    adjustedScheduleIds, scheduleNameMode, printTimeOnly, todoColorByClient,
    legendServices, visibleTodos, todoClientColorMap,
    allWorkers, filterableWorkers, printTitleName, printWorkerSummary,
    workerColorMap, workerColorsForCards, visibleWorkerLegend, authFilteredTodos,
    namedSchedules, namedTodos,
  } = useCalendarViewModel({
    user, clients, workers, coaches, todos, coachShifts, effectiveSchedules, activePatterns,
    holidaySet, currentDate, year, month, monthPrefix, selectedClientIds, filterWorkers,
    filterServices, isWorkerOnly, canViewCenterWideTodos, colorBy,
  });

  // 드래그(근무/할일/주거코치 이동·복사) — useCalendarDrag로 분리(동작 불변).
  const { activeDrag, handleDragStart, handleDragEnd } = useCalendarDrag({
    user, canWriteSelectedClient, canEditCoach, copyMode, holidaySet, clients, year,
    editorApi: scenarioActive ? scenario.editorApi : undefined,
    scenarioActive,
  });

  // 월 뷰 다중 선택(shift+클릭 · 범위 선택 토글) — 상태·단축키는 useCalendarSelection이 맡는다.
  const [bulkMode, setBulkMode] = useState<BulkMode | null>(null);
  const canSelectDates = canWriteSelectedClient && view === "month" && !scenarioActive;
  const openBulkCreate = useCallback(() => setBulkMode("create"), []);
  const {
    selectionMode, toggleSelectionMode, selectedDates, selectedDateSet,
    selectedScheduleIds, selectedScheduleIdSet, hasSelection, pickDate, pickSchedule, clearSelection,
  } = useCalendarSelection({
    year,
    month,
    enabled: canSelectDates,
    isAnyModalOpen: scheduleModal.isOpen || todoModal.isOpen || coachModal.isOpen || bulkMode !== null,
    onBulkShortcut: openBulkCreate,
  });
  // 일괄 수정 대상 — 근무를 직접 골랐으면 **그것만**, 날짜만 골랐으면 그 날짜의 근무 전부.
  // (하루 3건 중 1건만 인력을 바꾸는 것이 실제 작업이라 카드 선택이 날짜 선택을 이긴다.)
  const bulkEditTargets = useMemo(
    () => (selectedScheduleIds.length > 0
      ? filteredSchedules.filter((s) => selectedScheduleIdSet.has(s.id))
      : filteredSchedules.filter((s) => selectedDateSet.has(s.date) && !s.isPublicHolidaySession)),
    [filteredSchedules, selectedDateSet, selectedScheduleIds.length, selectedScheduleIdSet],
  );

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

  // 툴바 "+ 근무 추가" 버튼 / 모바일 FAB 공통 핸들러
  const handleAddSchedule = () => {
    if (!canWriteSelectedClient) { promptClientSelection(); return; }
    openCreateSchedule(defaultCreateDate());
  };

  // 대상자를 정확히 1명만 선택한 상태면 추가 모달에 그 대상자를 미리 채운다
  // (여러 명 선택 시엔 어느 대상자인지 모호하므로 비운다)
  const presetClientId = selectedClientIds.length === 1 ? selectedClientIds[0] : undefined;
  const openCreateSchedule = (date: string) =>
    setScheduleModal({ isOpen: true, mode: "create", date, data: null, presetClientId });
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

  // 범위 선택을 못 쓰는 이유는 셋뿐이다 — 무반응 대신 무엇을 먼저 해야 하는지 말해준다.
  const blockSelection = () => {
    if (scenarioActive) { blockInScenario(); return; }
    if (view !== "month") { toast("범위 선택은 월 달력에서만 쓸 수 있어요.", { icon: "ℹ️" }); return; }
    promptClientSelection();
  };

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


  const prevMonth = () => setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  const nextMonth = () => setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  const goToday = () => setCurrentDate(new Date());

  // 이달 삭제(+되돌리기) — useMonthDelete로 분리(동작 불변).
  const { handleMonthDelete } = useMonthDelete({
    user, canWriteSelectedClient, year, month,
    monthlySchedules, todos: namedTodos, clients, allWorkers,
    selectedClientIds, filterClients, filterWorkers, filterServices,
  });

  // 내보내기(CSV·인쇄) — useCalendarExport로 분리(동작 불변).
  const { handleCsvExport, handlePrintExport } = useCalendarExport({
    filteredSchedules, filteredCoachShifts, coachLayerOn: layers.coach,
    monthPrefix, year, month, printTimeOnly, printTitleName, holidaySet, holidays,
  });

  // 시나리오 만들기·나가기·실제 반영 — useScenarioActions로 분리(동작 불변).
  const {
    applyingScenario, promoteScope, scenarioSourceSchedules,
    handleExitScenario, handleCreateScenario, handleScenarioPromote,
  } = useScenarioActions({
    scenario, user, clients, schedules, schedulesLoaded, monthPrefix, selectedClientIds,
    closeComparePanel, closeApplyModal, closeScenarioPanel,
  });

  const scenarioWindowUrl = useCallback((id: string, clientIds: string[]) => {
    const url = new URL("/calendar", window.location.origin);
    url.searchParams.set("date", format(currentDate, "yyyy-MM-dd"));
    url.searchParams.set("scenario", id);
    if (clientIds.length > 0) url.searchParams.set("clients", [...new Set(clientIds)].join(","));
    return url.toString();
  }, [currentDate]);

  const openSavedScenarioWindow = useCallback((id: string) => {
    const saved = scenario.scenarios.find((item) => item.id === id);
    if (!saved) { toast.error("시나리오를 찾을 수 없습니다."); return; }
    const clientIds = [
      ...(saved.scopeClientIds ?? []),
      ...saved.snapshot.map((item) => item.clientId),
      ...(saved.baseline?.map((item) => item.clientId) ?? []),
    ];
    const popup = window.open(scenarioWindowUrl(id, clientIds), "_blank", "popup,width=1200,height=850");
    if (!popup) { toast.error("새 창이 차단되었습니다. 브라우저에서 팝업을 허용해주세요."); return; }
    popup.opener = null;
    closeScenarioPanel();
  }, [scenario.scenarios, scenarioWindowUrl, closeScenarioPanel]);

  const createScenarioWindow = useCallback(async (name: string) => {
    // 저장 API가 끝난 뒤 창을 열면 브라우저가 팝업으로 차단할 수 있다.
    const popup = window.open("about:blank", "_blank", "popup,width=1200,height=850");
    if (popup) {
      popup.opener = null;
      popup.document.title = "시나리오 준비 중";
      popup.document.body.textContent = "시나리오를 만드는 중입니다…";
    }
    const id = await handleCreateScenario(name);
    if (!id) { popup?.close(); return; }
    if (!popup) {
      toast.error("시나리오는 저장됐지만 새 창이 차단되었습니다. 목록에서 ‘열기’를 눌러주세요.");
      return;
    }
    popup.location.href = scenarioWindowUrl(id, selectedClientIds);
  }, [handleCreateScenario, scenarioWindowUrl, selectedClientIds]);

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
    {/* 넓은 화면(xl+)에서 현황 패널이 달력 오른쪽에 도킹되도록 가로 flex로 감싼다 */}
    <div className="flex h-full min-h-0 min-w-0 overflow-hidden bg-background">
    <div className={`calendar-root flex flex-col h-full flex-1 min-w-0 bg-background${printTimeOnly ? " print-time-only" : ""}`}>
      <CalendarCommandBar
        year={year}
        month={month}
        view={view}
        isWorkerOnly={isWorkerOnly}
        canWrite={canWrite}
        canWriteSelectedClient={canWriteSelectedClient}
        undoCount={scenarioActive ? 0 : undoCount}
        undoing={undoing}
        copyModeActive={copyToggle}
        selectionModeActive={selectionMode}
        summaryOpen={showSummaryPanel}
        onPreviousMonth={prevMonth}
        onNextMonth={nextMonth}
        onToday={goToday}
        onViewChange={changeView}
        onAddSchedule={handleAddSchedule}
        onUndo={handleUndo}
        onOpenPattern={() => (scenarioActive ? blockInScenario() : setShowPatternPanel(true))}
        onOpenMonthCopy={() => {
          if (scenarioActive) { blockInScenario(); return; }
          if (selectedClientIds.length === 0) {
      toast.error("대상자를 선택해주세요.");
            return;
          }
          setShowMonthCopyPanel(true);
        }}
        onOpenVoucherFill={() => (scenarioActive ? blockInScenario() : setShowVoucherFillPanel(true))}
        onOpenAutoRoster={() => (scenarioActive ? blockInScenario() : setShowAutoRosterPanel(true))}
        onOpenImport={() => (scenarioActive ? blockInScenario() : setShowImportPanel(true))}
        onOpenScenario={() => setShowScenarioPanel(true)}
        onToggleCopyMode={() => setCopyToggle((enabled) => !enabled)}
        onToggleSelectionMode={() => (canSelectDates ? toggleSelectionMode() : blockSelection())}
        onPrint={handlePrintExport}
        onExportCsv={handleCsvExport}
        onDeleteMonth={() => (scenarioActive ? blockInScenario() : handleMonthDelete())}
        onToggleSummary={() => setSummaryPanelOpen(!showSummaryPanel)}
      />

      <CalendarFilterBar
        clients={clients}
        teams={teamGroups}
        workers={filterableWorkers}
        selectedClientIds={filterClients}
        selectedWorkerIds={filterWorkers}
        selectedServices={filterServices}
        layers={layers}
        clientFilterOpenSignal={clientFilterOpenSignal}
        mobileOpen={mobileFilterOpen}
        onMobileOpenChange={setMobileFilterOpen}
        clientSelectAllIds={selectAllClientIds}
        clientSelectAllLabel={isStaffSelectAll ? "담당 대상자 전체 선택" : "전체 대상자 선택"}
        isWorkerOnly={isWorkerOnly}
        canFilterWorkers={isCenterViewer(user)}
        onOpenWorkerSchedule={hasRole(user, "staff") ? () => setShowWorkerSchedule(true) : undefined}
        onSearchClients={searchClients}
        showLegend={showLegend}
        colorBy={colorBy}
        onClientChange={setFilterClients}
        onWorkerChange={setFilterWorkers}
        onServiceChange={setFilterServices}
        setLayers={setLayers}
        onToggleLegend={toggleLegend}
        onToggleColorBy={toggleColorBy}
        onOpenHelp={() => setShowGlossary(true)}
      />

      {showMyClientsButtons && (
        <AssignedClientFilterBar
          clients={myClients}
          selectedIds={filterClients}
          onToggle={toggleClientFilter}
          onClear={() => setFilterClients([])}
          mobileOpen={mobileFilterOpen}
        />
      )}
      {showLegend && colorBy === "service" && (
        <ServiceLegend
          services={legendServices}
          showTodo={layers.todo}
          todoColorByClient={todoColorByClient}
          showCoach={layers.coach && filteredCoachShifts.length > 0}
        />
      )}
      {showLegend && colorBy === "worker" && (
        <WorkerLegend workers={visibleWorkerLegend} workerColorMap={workerColorMap} />
      )}
      {view === "month" && canWriteSelectedClient && !dragHintDismissed && (
        <DragHintBar onDismiss={dismissDragHint} />
      )}

      {scenarioActive && (
        <ScenarioBanner
          name={scenario.activeName}
          year={year}
          month={month}
          status={scenario.status}
          canPromote={!!canWrite}
          onCompare={() => setShowComparePanel(true)}
          onPromote={() => setShowApplyModal(true)}
          onExit={handleExitScenario}
        />
      )}

      {hasSelection && (
        <CalendarSelectionBar
          selectedDates={selectedDates}
          selectedScheduleCount={selectedScheduleIds.length}
          editableCount={bulkEditTargets.length}
          selectionMode={selectionMode}
          onBulkCreate={openBulkCreate}
          onBulkEdit={() => setBulkMode("edit")}
          onClear={clearSelection}
        />
      )}

      <CalendarViews
        view={view}
        year={year}
        month={month}
        monthPrefix={monthPrefix}
        currentDate={currentDate}
        gridDates={gridDates}
        isLoading={!schedulesLoaded}
        schedules={filteredSchedules}
        todos={visibleTodos}
        coachShifts={filteredCoachShifts}
        schedulesByDate={schedulesByDate}
        todosByDate={todosByDate}
        coachShiftsByDate={coachShiftsByDate}
        holidaySet={holidaySet}
        layers={layers}
        isWorkerOnly={isWorkerOnly}
        scheduleNameMode={scheduleNameMode}
        workerColors={workerColorsForCards}
        adjustedScheduleIds={adjustedScheduleIds}
        todoColorByClient={todoColorByClient}
        todoClientColorMap={todoClientColorMap}
        canWriteSelectedClient={canWriteSelectedClient}
        coachReadOnly={!canEditCoach}
        printTitleName={printTitleName}
        printWorkerSummary={printWorkerSummary}
        showClientPicker={filterClients.length === 0 && !isWorkerOnly && !hasCenterWideTodosInMonth(authFilteredTodos, monthPrefix)}
        hasClients={selectAllClientIds.length > 0}
        showAllClientsLabel={isStaffSelectAll ? "담당 대상자 전체 표시" : "전체 대상자 표시"}
        onPromptClientFilter={() => setClientFilterOpenSignal((signal) => signal + 1)}
        onShowAllClients={() => setFilterClients(selectAllClientIds)}
        selectedDates={selectedDateSet}
        selectedScheduleIds={selectedScheduleIdSet}
        onDateClick={handleDateClick}
        onScheduleClick={openEditSchedule}
        onTodoClick={scenarioActive ? blockInScenario : openEditTodo}
        onTodoToggle={scenarioActive ? NOOP : handleTodoToggle}
        onCoachShiftClick={scenarioActive ? blockInScenario : (canEditCoach ? openEditCoach : NOOP)}
      />

      {/* 도움말·용어 안내 — 전 역할 접근 */}
      <GlossaryModal isOpen={showGlossary} onClose={() => setShowGlossary(false)} />
      {showWorkerSchedule && hasRole(user, "staff") && (
        <WorkerScheduleViewer workers={workers} year={year} month={month} onClose={() => setShowWorkerSchedule(false)} />
      )}

      {/* Date action menu */}
      {actionMenu && canWriteSelectedClient && (
        <div className="no-print"><DateActionMenu
          date={actionMenu.date}
          x={actionMenu.x}
          y={actionMenu.y}
          allowCoach={canEditCoach}
          onSelect={handleActionSelect}
          onClose={() => setActionMenu(null)}
        /></div>
      )}

      {canWriteSelectedClient && (
        <CalendarEditModals
          scheduleModal={scheduleModal}
          todoModal={todoModal}
          coachModal={coachModal}
          clients={clients}
          workers={workers}
          coaches={coaches}
          coachConfig={coachConfig}
          holidaySet={holidaySet}
          monthlySchedules={monthlySchedules}
          editorApi={scenarioActive ? scenario.editorApi : undefined}
          canEditCoach={canEditCoach}
          onCloseSchedule={() => setScheduleModal((s) => ({ ...s, isOpen: false }))}
          onCloseTodo={() => setTodoModal((s) => ({ ...s, isOpen: false }))}
          onCloseCoach={() => setCoachModal((s) => ({ ...s, isOpen: false }))}
          onScheduleEdited={scenarioActive ? undefined : (before) => pushUndo({ kind: "schedule", before })}
          onTodoEdited={(before) => pushUndo({ kind: "todo", before })}
        />
      )}

      <DragOverlay dropAnimation={null}>
        {activeDrag && (
          <div className="relative opacity-90 pointer-events-none">
            {activeDrag.type === "schedule" && (
              <ScheduleCard schedule={activeDrag.item as Schedule} onClick={() => {}} nameMode={scheduleNameMode} workerColors={workerColorsForCards} />
            )}
            {activeDrag.type === "todo" && (
              <TodoCard todo={activeDrag.item as Todo} onClick={() => {}} onToggle={() => {}} colorByClient={todoColorByClient} clientColorMap={todoClientColorMap} />
            )}
            {activeDrag.type === "coach" && (
              <HouseCoachCard shift={activeDrag.item as HouseCoachShift} onClick={() => {}} />
            )}
            {copyMode && (
              <span className="absolute -top-1 -right-1 bg-green-500 text-white text-xs font-bold rounded-full px-1 leading-4">
                복사
              </span>
            )}
          </div>
        )}
      </DragOverlay>
    </div>
      <CalendarSummaryDock
        open={showSummaryPanel}
        schedules={namedSchedules}
        clients={clients}
        year={year}
        month={month}
        historicalSchedules={historicalSchedules}
        historicalLoadFailed={historicalLoadFailed}
        holidays={holidays}
        workers={workers}
        onClose={() => setSummaryPanelOpen(false)}
      />
    </div>{/* /가로 flex (달력 + 도킹 현황) */}
      <CalendarBulkPanels
        userUid={user?.uid}
        user={user}
        validationScope={validationScope}
        canWrite={canWrite}
        canWriteSelectedClient={canWriteSelectedClient}
        year={year}
        month={month}
        drawers={bulkDrawers}
        onCloseDrawer={closeBulkDrawer}
        bulkMode={bulkMode}
        selectedDates={selectedDates}
        bulkEditTargets={bulkEditTargets}
        presetClientId={presetClientId}
        importClients={hasRole(user, "admin") ? clients : clients.filter((client) => client.assignedStaffIds?.includes(user?.uid ?? ""))}
        clients={clients}
        workers={workers}
        holidaySet={holidaySet}
        holidays={holidays}
        selectedClientIds={selectedClientIds}
        selectedWorkerIds={filterWorkers}
        selectedServices={filterServices}
        schedules={schedules}
        historicalSchedules={historicalSchedules}
        historicalLoadFailed={historicalLoadFailed}
        patterns={activePatterns}
        onCloseBulk={() => { setBulkMode(null); clearSelection(); }}
      />

      <CalendarScenarioPanels
        year={year}
        month={month}
        monthPrefix={monthPrefix}
        scenarioActive={scenarioActive}
        showScenarioPanel={showScenarioPanel}
        showComparePanel={showComparePanel}
        showApplyModal={showApplyModal}
        scenarios={scenario.scenarios}
        activeId={scenario.activeId}
        activeName={scenario.activeName}
        sourceCount={scenarioSourceSchedules.length}
        canCreate={selectedClientIds.length > 0 && schedulesLoaded}
        clients={clients}
        original={schedules}
        snapshot={scenario.workingSnapshot}
        addedCount={promoteScope.diff.added.length}
        removedCount={promoteScope.diff.removed.length}
        keptCount={promoteScope.diff.keptCount}
        scopeLabel={`대상자 ${promoteScope.clientIds.size}명`}
        applying={applyingScenario}
        promoteBlockedReason={promoteScope.promoteBlockedReason}
        onCreate={createScenarioWindow}
        onOpen={openSavedScenarioWindow}
        onExit={handleExitScenario}
        onRename={scenario.renameScenario}
        onRemove={scenario.removeScenario}
        onCloseScenarioPanel={closeScenarioPanel}
        onCloseComparePanel={closeComparePanel}
        onCloseApplyModal={closeApplyModal}
        onPromote={handleScenarioPromote}
      />
    </DndContext>
  );
}
