// src/features/calendar/components/UnifiedCalendar.tsx
// 근무표 화면 — 상태·데이터·권한·동작 훅을 엮고 상단 명령줄·필터·안내·달력 본문·창 묶음을 배치한다.
// 무엇을 그리는가는 useCalendarViewModel, 누가 무엇을 할 수 있는가는 useCalendarPermissions,
// 누르면 무엇이 열리는가는 useCalendarActions, 떠 있는 창은 CalendarOverlays·CalendarBulkPanels·
// CalendarScenarioPanels가 맡는다(A5-051). 구독은 useCalendarData 한 곳 — 여기서 새로 걸지 않는다.
"use client";
import { useMemo, useState } from "react";
import { DndContext, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { useAuth } from "@/lib/auth-context";
import { isWorkerOnlyUser } from "@/domain/access/roles";
import { hasCenterWideTodosInMonth } from "@/domain/schedule/todoFilters";
import type { Schedule } from "@/types";
import type { CalendarLaunchAction } from "@/features/calendar/calendarLaunch";
import { useCalendarData } from "./useCalendarData";
import { useUndoStack } from "./useUndoStack";
import { useCalendarPreferences } from "./useCalendarPreferences";
import { useCalendarFilters } from "./useCalendarFilters";
import { useCalendarDrag } from "./useCalendarDrag";
import { useCalendarExport } from "./useCalendarExport";
import { useCalendarPanels } from "./useCalendarPanels";
import { useCalendarViewModel } from "./useCalendarViewModel";
import { useCalendarSelection } from "./useCalendarSelection";
import { useScenarioWindows } from "./useScenarioWindows";
import { useMonthDelete } from "./useMonthDelete";
import { ServiceLegend } from "./ServiceLegend";
import { WorkerLegend } from "./WorkerLegend";
import { DragHintBar } from "./DragHintBar";
import { useCalendarMonth } from "@/features/calendar/components/useCalendarMonth";
import { useCalendarPermissions } from "@/features/calendar/components/useCalendarPermissions";
import { useCalendarActions } from "@/features/calendar/components/useCalendarActions";
import { useValidationClientScope } from "@/features/calendar/components/useValidationClientScope";
import { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";
import { useInitialScenario } from "@/features/calendar/components/useInitialScenario";
import { useCopyModifierKey } from "@/features/calendar/components/useCopyModifierKey";
import { CalendarCommandBar } from "@/features/calendar/components/CalendarCommandBar";
import { CalendarFilterBar } from "@/features/calendar/components/CalendarFilterBar";
import { AssignedClientFilterBar } from "@/features/calendar/components/AssignedClientFilterBar";
import { CalendarViews } from "@/features/calendar/components/CalendarViews";
import { CalendarOverlays } from "@/features/calendar/components/CalendarOverlays";
import { CalendarSummaryDock } from "@/features/calendar/components/CalendarSummaryDock";
import { CalendarBulkPanels } from "@/features/calendar/components/CalendarBulkPanels";
import { CalendarSelectionBar } from "@/features/calendar/components/CalendarSelectionBar";
import { ScenarioBanner } from "@/features/calendar/components/ScenarioBanner";
import { CalendarScenarioPanels } from "@/features/calendar/components/CalendarScenarioPanels";
import { EmptyMonthBanner } from "@/features/calendar/components/EmptyMonthBanner";

// 마우스: 8px 이동 후 드래그 시작. 터치: 250ms 롱프레스 — 짧은 스와이프는 스크롤로 통과.
// ⚠️ 설정은 모듈 상수다(U04 · B4-009). 렌더마다 새 객체를 넘기면 useSensor memo가 풀려 DndContext 문맥이 바뀌고, 근무표가
// 다시 그려질 때마다(토글·창 열기·데이터 갱신) 모든 칸·카드가 함께 다시 그려졌다 — 근무 60건 달력에서 화면 상태 1회 변경에 카드 60·칸 42.
const MOUSE_SENSOR_OPTIONS = { activationConstraint: { distance: 8 } };
const TOUCH_SENSOR_OPTIONS = { activationConstraint: { delay: 250, tolerance: 8 } };

export function UnifiedCalendar({ initialClients = [], initialDate, initialScenarioId, launchAction }: { initialClients?: string[]; initialDate?: string; initialScenarioId?: string; launchAction?: CalendarLaunchAction }) {
  const { user } = useAuth();
  const { currentDate, year, month, monthPrefix, prevMonth, nextMonth, goToday } = useCalendarMonth(initialDate);
  // 필터·레이어 상태(대상자/근무자/서비스 필터, 근무·할일·주거코치 레이어).
  const {
    layers, setLayers, filterWorkers, setFilterWorkers, filterClients, setFilterClients,
    filterServices, setFilterServices, clientFilterOpenSignal, setClientFilterOpenSignal, toggleClientFilter,
    mobileFilterOpen, setMobileFilterOpen,
  } = useCalendarFilters(initialClients);
  const isCopyMode = useCopyModifierKey(); // 데스크톱 Ctrl/Meta 누름
  const [copyToggle, setCopyToggle] = useState(false);  // 터치용 "복사 모드" 토글
  // 드로어·모달 열림 상태(일괄 작성/수정·다른 팀 근무표 포함).
  const panels = useCalendarPanels();
  const { bulkMode, setBulkMode } = panels;

  const sensors = useSensors(useSensor(MouseSensor, MOUSE_SENSOR_OPTIONS), useSensor(TouchSensor, TOUCH_SENSOR_OPTIONS));
  const selectedClientIds = filterClients;
  // 전체 조회 권한이 없는 순수 지원인력 (본인 근무만 표시)
  const isWorkerOnly = isWorkerOnlyUser(user);
  // 뷰 설정(뷰 모드·카드 색·범례·현황 패널·드래그 힌트) + localStorage 영속.
  // 이월 히스토리 로드 여부(showSummaryPanel)를 결정하므로 데이터 구독보다 먼저 호출한다.
  const {
    view, changeView, colorBy, toggleColorBy, showLegend, toggleLegend,
    showSummaryPanel, setSummaryPanelOpen, dragHintDismissed, dismissDragHint,
  } = useCalendarPreferences({ user, isWorkerOnly });
  // 데이터 구독 계층(월 데이터·디렉터리·공휴일·패턴·이월 히스토리)
  const data = useCalendarData(
    user, year, month, selectedClientIds,
    // 이월 히스토리·주거코치 근무는 소비처(현황·바우처·패턴 적용 / 코치 레이어)가 열렸을 때만 읽는다.
    showSummaryPanel || panels.showVoucherFillPanel || panels.showAutoRosterPanel || panels.showPatternPanel, layers.coach,
  );
  const { schedules, clients, workers, holidaySet, holidays, schedulesLoaded } = data;
  // 누가 무엇을 쓰고 열 수 있는가 — 고른 대상자의 담당 여부까지.
  const permissions = useCalendarPermissions({ user, clients, selectedClientIds, isWorkerOnly });
  const { canWrite, canWriteSelectedClient, canEditCoach, selectAllClientIds, isStaffSelectAll } = permissions;
  // 저장 전 검증 조회에 쓰는 대상자 스코프 — 달력 필터가 아니라 rules 읽기 범위를 따른다.
  const validationScope = useValidationClientScope(user, clients);
  // 세션 실행취소 스택(근무 창·할 일 창의 수정, 끌기 이동·복사 — 설계 D9-02)
  const { undoCount, undoing, pushUndo, handleUndo } = useUndoStack({
    user, canWrite: !!canWrite, isAnyModalOpen: panels.isEditModalOpen,
  });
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

  // 달력이 그리는 값 전부(그리드·권한 필터·화면 필터·버킷·범례·인쇄 머리글·색).
  const vm = useCalendarViewModel({
    user, clients, workers, coaches: data.coaches, todos: data.todos, coachShifts: data.coachShifts, effectiveSchedules,
    activePatterns: data.activePatterns, holidaySet, currentDate, year, month, monthPrefix, selectedClientIds, filterWorkers,
    filterServices, isWorkerOnly, canViewCenterWideTodos: permissions.canViewCenterWideTodos, colorBy,
  });
  const { filteredSchedules, filteredCoachShifts } = vm;

  // 드래그(근무/할일/주거코치 이동·복사). 근무는 근무 창과 같은 판정을 쓴다.
  const { activeDrag, handleDragStart, handleDragEnd } = useCalendarDrag({
    user, canWriteSelectedClient, canEditCoach, copyMode, holidaySet, clients, workers,
    editorApi: scenarioActive ? scenario.editorApi : undefined,
    scenarioActive, onUndoable: scenarioActive ? undefined : pushUndo,
  });

  // 월 뷰 다중 선택(shift+클릭 · 범위 선택 토글) — 상태·단축키는 useCalendarSelection이 맡는다.
  const canSelectDates = canWriteSelectedClient && view === "month" && !scenarioActive;
  const selection = useCalendarSelection({
    year,
    month,
    enabled: canSelectDates,
    isAnyModalOpen: panels.isEditModalOpen || bulkMode !== null,
    onBulkShortcut: panels.openBulkCreate,
  });
  const { selectedDates, selectedDateSet, selectedScheduleIds, selectedScheduleIdSet, clearSelection } = selection;
  // 일괄 수정 대상 — 근무를 직접 골랐으면 **그것만**, 날짜만 골랐으면 그 날짜의 근무 전부.
  // (하루 3건 중 1건만 인력을 바꾸는 것이 실제 작업이라 카드 선택이 날짜 선택을 이긴다.)
  const bulkEditTargets = useMemo(
    () => (selectedScheduleIds.length > 0
      ? filteredSchedules.filter((s) => selectedScheduleIdSet.has(s.id))
      : filteredSchedules.filter((s) => selectedDateSet.has(s.date) && !s.isPublicHolidaySession)),
    [filteredSchedules, selectedDateSet, selectedScheduleIds.length, selectedScheduleIdSet],
  );

  // 누르면 일어나는 일 — 창 열기·안내·시나리오 차단·범위 선택·이달 채우기·주소 바로 가기(?open=).
  const actions = useCalendarActions({
    launchAction, userReady: !!user, year, month, currentDate, view, selectedClientIds, scenarioActive, canSelectDates,
    permissions, panels, selection, setClientFilterOpenSignal, onOpenSummary: () => setSummaryPanelOpen(true),
  });

  // 이달 삭제(+되돌리기) — 화면에 보이는 근무만.
  const { handleMonthDelete } = useMonthDelete({
    user, canWriteSelectedClient, year, month,
    monthlySchedules: vm.monthlySchedules, todos: vm.namedTodos, clients, allWorkers: vm.allWorkers,
    selectedClientIds, filterClients, filterWorkers, filterServices,
  });

  // 내보내기(CSV·인쇄) — 화면에 보이는 목록(filteredSchedules) 그대로.
  const { handleCsvExport, handlePrintExport } = useCalendarExport({
    filteredSchedules, filteredCoachShifts, coachLayerOn: layers.coach,
    monthPrefix, year, month, printTimeOnly: vm.printTimeOnly, printTitleName: vm.printTitleName, holidaySet, holidays,
  });

  const scenarioWindows = useScenarioWindows({
    scenario, user, clients, workers, schedules, schedulesLoaded, monthPrefix, selectedClientIds,
    closeComparePanel: panels.closeComparePanel, closeApplyModal: panels.closeApplyModal,
    closeScenarioPanel: panels.closeScenarioPanel, currentDate,
  });

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
    {/* 넓은 화면(xl+)에서 현황 패널이 달력 오른쪽에 도킹되도록 가로 flex로 감싼다 */}
    <div className="flex h-full min-h-0 min-w-0 overflow-hidden bg-background">
    <div className={`calendar-root flex flex-col h-full flex-1 min-w-0 bg-background${vm.printTimeOnly ? " print-time-only" : ""}`}>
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
        selectionModeActive={selection.selectionMode}
        summaryOpen={showSummaryPanel}
        onPreviousMonth={prevMonth}
        onNextMonth={nextMonth}
        onToday={goToday}
        onViewChange={changeView}
        onAddSchedule={actions.addSchedule}
        onUndo={handleUndo}
        fillActions={actions.fillActions}
        onOpenScenario={() => panels.setShowScenarioPanel(true)}
        onToggleCopyMode={() => setCopyToggle((enabled) => !enabled)}
        onToggleSelectionMode={actions.toggleSelection}
        onPrint={handlePrintExport}
        onExportCsv={handleCsvExport}
        onDeleteMonth={() => (scenarioActive ? actions.blockInScenario() : handleMonthDelete())}
        onToggleSummary={() => setSummaryPanelOpen(!showSummaryPanel)}
      />

      <CalendarFilterBar
        clients={clients}
        teams={permissions.teamGroups}
        workers={vm.filterableWorkers}
        selectedClientIds={filterClients}
        selectedWorkerIds={filterWorkers}
        selectedServices={filterServices}
        layers={layers}
        clientFilterOpenSignal={clientFilterOpenSignal}
        mobileOpen={mobileFilterOpen}
        onMobileOpenChange={setMobileFilterOpen}
        clientSelectAllIds={selectAllClientIds}
        clientSelectAllLabel={isStaffSelectAll ? "담당 대상자 전체 선택" : "전체 대상자 선택"}
        {...permissions.filterBarAccess}
        canFilterWorkers={permissions.canFilterWorkers}
        onOpenWorkerSchedule={permissions.canOpenWorkerSchedule ? () => panels.setShowWorkerSchedule(true) : undefined}
        onSearchClients={data.searchClients}
        showLegend={showLegend}
        colorBy={colorBy}
        onClientChange={setFilterClients}
        onWorkerChange={setFilterWorkers}
        onServiceChange={setFilterServices}
        setLayers={setLayers}
        onToggleLegend={toggleLegend}
        onToggleColorBy={toggleColorBy}
        onOpenHelp={() => panels.setShowGlossary(true)}
      />

      {permissions.showMyClientsButtons && (
        <AssignedClientFilterBar
          clients={permissions.myClients}
          selectedIds={filterClients}
          onToggle={toggleClientFilter}
          onClear={() => setFilterClients([])}
          mobileOpen={mobileFilterOpen}
        />
      )}
      {showLegend && colorBy === "service" && (
        <ServiceLegend
          services={vm.legendServices}
          showTodo={layers.todo}
          todoColorByClient={vm.todoColorByClient}
          showCoach={layers.coach && filteredCoachShifts.length > 0}
        />
      )}
      {showLegend && colorBy === "worker" && (
        <WorkerLegend workers={vm.visibleWorkerLegend} workerColorMap={vm.workerColorMap} />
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
          onCompare={() => panels.setShowComparePanel(true)}
          onPromote={() => panels.setShowApplyModal(true)}
          onExit={scenarioWindows.handleExitScenario}
        />
      )}

      {selection.hasSelection && (
        <CalendarSelectionBar
          selectedDates={selectedDates}
          selectedScheduleCount={selectedScheduleIds.length}
          editableCount={bulkEditTargets.length}
          selectionMode={selection.selectionMode}
          onBulkCreate={panels.openBulkCreate}
          onBulkEdit={() => setBulkMode("edit")}
          onClear={clearSelection}
        />
      )}

      <EmptyMonthBanner enabled={view === "month" && canWriteSelectedClient && schedulesLoaded && !scenarioActive}
        clients={clients} selectedClientIds={selectedClientIds} schedules={schedules}
        monthPrefix={monthPrefix} month={month} actions={actions.fillActions} onNarrowClients={setFilterClients} />
      <CalendarViews
        view={view}
        year={year}
        month={month}
        monthPrefix={monthPrefix}
        currentDate={currentDate}
        model={vm}
        isLoading={!schedulesLoaded}
        holidaySet={holidaySet}
        layers={layers}
        isWorkerOnly={isWorkerOnly}
        canWriteSelectedClient={canWriteSelectedClient}
        coachReadOnly={!canEditCoach}
        showClientPicker={filterClients.length === 0 && !isWorkerOnly && !hasCenterWideTodosInMonth(vm.authFilteredTodos, monthPrefix)}
        hasClients={selectAllClientIds.length > 0}
        showAllClientsLabel={isStaffSelectAll ? "담당 대상자 전체 표시" : "전체 대상자 표시"}
        onPromptClientFilter={() => setClientFilterOpenSignal((signal) => signal + 1)}
        onShowAllClients={() => setFilterClients(selectAllClientIds)}
        selectedDates={selectedDateSet}
        selectedScheduleIds={selectedScheduleIdSet}
        handlers={actions.viewHandlers}
      />

      <CalendarOverlays
        year={year}
        month={month}
        panels={panels}
        permissions={permissions}
        data={data}
        model={vm}
        editorApi={scenarioActive ? scenario.editorApi : undefined}
        onDateAction={actions.selectDateAction}
        onScheduleEdited={scenarioActive ? undefined : (before, written) => pushUndo({ kind: "schedule", before, written })}
        onTodoEdited={(before, written) => pushUndo({ kind: "todo", before, written })}
        activeDrag={activeDrag}
        copyMode={copyMode}
      />
    </div>
      <CalendarSummaryDock
        open={showSummaryPanel}
        schedules={vm.namedSchedules}
        clients={clients}
        year={year}
        month={month}
        historicalSchedules={data.historicalSchedules}
        historicalLoadFailed={data.historicalLoadFailed} historicalUnavailable={data.historicalUnavailable} historicalLoading={data.historicalLoading}
        holidays={holidays}
        workers={workers}
        onClose={() => setSummaryPanelOpen(false)}
      />
    </div>{/* /가로 flex (달력 + 도킹 현황) */}
      <CalendarBulkPanels
        user={user}
        validationScope={validationScope}
        canWrite={canWrite}
        canWriteSelectedClient={canWriteSelectedClient}
        year={year}
        month={month}
        data={data}
        importClients={permissions.importClients}
        filters={{ clientIds: selectedClientIds, workerIds: filterWorkers, services: filterServices }}
        drawers={panels.bulkDrawers}
        onCloseDrawer={panels.closeBulkDrawer}
        onOpenAutoRoster={() => { panels.setShowVoucherFillPanel(false); panels.setShowAutoRosterPanel(true); }}
        bulk={{ mode: bulkMode, selectedDates, editTargets: bulkEditTargets, presetClientId: actions.presetClientId, onClose: () => { setBulkMode(null); clearSelection(); } }}
      />

      <CalendarScenarioPanels
        year={year}
        month={month}
        monthPrefix={monthPrefix}
        panels={panels}
        scenario={scenario}
        windows={scenarioWindows}
        canCreate={selectedClientIds.length > 0 && schedulesLoaded}
        clients={clients}
        original={schedules}
      />
    </DndContext>
  );
}
