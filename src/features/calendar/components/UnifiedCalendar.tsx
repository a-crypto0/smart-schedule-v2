// src/components/calendar/UnifiedCalendar.tsx
"use client";
import { useEffect, useState, useMemo, useCallback } from "react";
import { format, startOfMonth, startOfWeek, addDays, parseISO, isValid } from "date-fns";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors,
} from "@dnd-kit/core";
import { useCalendarData } from "./useCalendarData";
import { useUndoStack } from "./useUndoStack";
import { useCalendarPreferences } from "./useCalendarPreferences";
import { useCalendarFilters } from "./useCalendarFilters";
import { useCalendarDrag } from "./useCalendarDrag";
import { DateActionMenu } from "./DateActionMenu";
import { ScheduleModal } from "@/features/calendar/modals/ScheduleModal";
import { TodoModal } from "@/features/calendar/modals/TodoModal";
import { HouseCoachModal } from "@/features/coach/HouseCoachModal";
import { ScheduleCard } from "./cards/ScheduleCard";
import { TodoCard, buildTodoClientColorMap } from "./cards/TodoCard";
import { HouseCoachCard } from "./cards/HouseCoachCard";
import { saveSchedulesBatch, deleteSchedulesBatch } from "@/services/schedule.service";
import { toggleTodoDone, saveTodosBatch, deleteTodosBatch } from "@/services/todo.service";
import { useAuth } from "@/lib/auth-context";
import { getCalendarSelectAllClientIds, getValidationClientScope, getViewableClients, isAssignedToClient, isTimeOverlap } from "@/domain/access/permissions";
import { canEditScheduling, canReadAllClients, hasRole, isCenterViewer, isWorkerOnlyUser } from "@/domain/access/roles";
import { buildAdjustmentChecker } from "@/domain/voucher/patternDeviation";
import { bucketItemsByDate, bucketSchedulesByCalendarDate } from "@/features/calendar/components/helpers/calendarBuckets";
import { filterTodosForClientSelection, hasCenterWideTodosInMonth } from "@/domain/schedule/todoFilters";
import { aggregateWorkerSchedules } from "@/domain/schedule/summaryAggregation";
import { getScheduleNameMode } from "@/features/calendar/components/helpers/scheduleDisplay";
import { buildWorkerColorMap, getWorkerColor } from "@/features/calendar/components/helpers/workerColors";
import { ServiceLegend } from "./ServiceLegend";
import { GlossaryModal } from "@/features/calendar/help/GlossaryModal";
import { SERVICES } from "@/constants";
import toast from "react-hot-toast";
import type {
  Schedule, Todo, HouseCoachShift, ScheduleWriteInput,
  ScheduleModalState, TodoModalState, CoachModalState,
} from "@/types";
import { CalendarCommandBar } from "@/features/calendar/components/CalendarCommandBar";
import { CalendarFilterBar } from "@/features/calendar/components/CalendarFilterBar";
import { AssignedClientFilterBar } from "@/features/calendar/components/AssignedClientFilterBar";
import { TeamFilterBar } from "@/features/calendar/components/TeamFilterBar";
import { CalendarViews } from "@/features/calendar/components/CalendarViews";
import { CalendarSummaryDock } from "@/features/calendar/components/CalendarSummaryDock";
import { CalendarBulkPanels } from "@/features/calendar/components/CalendarBulkPanels";
import { useScenarioEditor } from "@/features/calendar/components/useScenarioEditor";
import { ScenarioBanner } from "@/features/calendar/components/ScenarioBanner";
import { ScenarioPanel } from "@/features/calendar/components/ScenarioPanel";
import { ScenarioComparePanel } from "@/features/calendar/components/ScenarioComparePanel";
import { ScenarioApplyModal } from "@/features/calendar/components/ScenarioApplyModal";
import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";

// 권한이 없거나 시나리오 모드일 때 넘기는 no-op. 인라인 `() => {}`를 쓰면 매 렌더 새 함수가 되어
// CalendarCell의 React.memo 얕은 비교가 항상 실패한다(42개 셀 전체 리렌더).
const NOOP = () => {};

export function UnifiedCalendar({ initialClients = [], initialDate }: { initialClients?: string[]; initialDate?: string }) {
  const { user } = useAuth();
  const [currentDate, setCurrentDate] = useState(() => {
    if (initialDate) {
      const parsed = parseISO(initialDate);
      if (isValid(parsed)) return parsed;
    }
    return new Date();
  });
  // 필터·레이어 상태(대상자/근무자 필터, 근무·할일·주거코치 레이어) — useCalendarFilters로 분리.
  const {
    layers, setLayers, filterWorkers, setFilterWorkers, filterClients, setFilterClients,
    clientFilterOpenSignal, setClientFilterOpenSignal, toggleClientFilter,
  } = useCalendarFilters(initialClients);
  const [showGlossary, setShowGlossary] = useState(false);
  const [isCopyMode, setIsCopyMode] = useState(false); // 데스크톱 Ctrl/Meta 누름
  const [copyToggle, setCopyToggle] = useState(false);  // 터치용 "복사 모드" 토글
  const [showPatternPanel, setShowPatternPanel] = useState(false);
  const [showMonthCopyPanel, setShowMonthCopyPanel] = useState(false);
  const [showVoucherFillPanel, setShowVoucherFillPanel] = useState(false);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [showScenarioPanel, setShowScenarioPanel] = useState(false);
  const [showComparePanel, setShowComparePanel] = useState(false);
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [applyingScenario, setApplyingScenario] = useState(false);

  // 마우스: 8px 이동 후 드래그 시작. 터치: 250ms 롱프레스 — 짧은 스와이프는 스크롤로 통과
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const [scheduleModal, setScheduleModal] = useState<ScheduleModalState>({
    isOpen: false, mode: "create", date: null, data: null,
  });
  const [todoModal, setTodoModal] = useState<TodoModalState>({
    isOpen: false, mode: "create", date: null, data: null,
  });
  const [coachModal, setCoachModal] = useState<CoachModalState>({
    isOpen: false, mode: "create", date: null, data: null,
  });
  const [actionMenu, setActionMenu] = useState<{ date: string; x: number; y: number } | null>(null);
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
    schedules, todos, coachShifts, coachConfig, clients, workers, coaches,
    holidays, holidaySet, activePatterns, schedulesLoaded, historicalSchedules,
  } = useCalendarData(
    user, year, month, selectedClientIds,
    // 이월 히스토리는 소비처(현황 패널·바우처 제안)가 열렸을 때만 읽는다.
    showSummaryPanel || showVoucherFillPanel,
  );
  const canWrite = canEditScheduling(user);
  // 저장 전 검증 조회에 쓰는 대상자 스코프 — 달력 필터가 아니라 rules 읽기 범위를 따른다.
  // (필터를 따르면 관리자가 대상자 1명만 볼 때 검증 근거가 그만큼 좁아진다.)
  const validationScope = useMemo(() => getValidationClientScope(user, clients), [user, clients]);
  const canViewCenterWideTodos = isCenterViewer(user);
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
  const teamGroups = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of clients) {
      if (!c.team) continue;
      const arr = map.get(c.team);
      if (arr) arr.push(c.id);
      else map.set(c.team, [c.id]);
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "ko"))
      .map(([name, clientIds]) => ({ name, clientIds }));
  }, [clients]);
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
    user: user ? { uid: user.uid } : null,
    year, month, canWrite: !!canWrite, clients, workers, holidaySet,
  });
  const scenarioActive = scenario.isActive;
  // 시나리오 모드면 달력·현황·편집이 스냅샷을 바라본다(원본 schedules는 비교용으로 유지).
  const effectiveSchedules = scenarioActive ? (scenario.workingSnapshot as Schedule[]) : schedules;

  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(true); };
    const up = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);


  // Build 6-week grid
  const gridDates = useMemo<Date[]>(() => {
    const dates: Date[] = [];
    const monthStart = startOfMonth(currentDate);
    const calStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    for (let i = 0; i < 42; i++) dates.push(addDays(calStart, i));
    return dates;
  }, [currentDate]);

  // Worker의 근무 일정
  const workerSchedules = useMemo(
    () => hasRole(user, "worker") ? effectiveSchedules.filter((s) => s.workerId === user!.uid) : [],
    [effectiveSchedules, user]
  );

  const monthlySchedules = useMemo(
    () => effectiveSchedules.filter((schedule) => schedule.date.startsWith(monthPrefix)),
    [effectiveSchedules, monthPrefix]
  );

  // 권한 기반 필터링된 일정 (시나리오 모드면 스냅샷 기준)
  const authFilteredSchedules = useMemo(() => {
    if (!user) return [];
    if (canReadAllClients(user)) {
      return effectiveSchedules; // admin/coach: 모든 일정 조회 가능
    }
    if (isWorkerOnlyUser(user)) {
      return effectiveSchedules.filter((s) => s.workerId === user.uid); // 순수 지원인력: 자신의 근무만
    }
    // 사회복지사(및 staff 겸직): 담당 ∪ 팀 대상자의 근무만
    const viewableIds = new Set(getViewableClients(user, clients).map((c) => c.id));
    return effectiveSchedules.filter((s) => viewableIds.has(s.clientId));
  }, [effectiveSchedules, user, clients]);

  // 권한 기반 필터링된 할일
  const authFilteredTodos = useMemo(() => {
    if (!user) return [];
    if (canReadAllClients(user)) {
      return todos; // admin/coach: 모든 할일 조회 가능
    }
    if (isWorkerOnlyUser(user)) {
      // 순수 지원인력: 담당 대상자의 할일 중 근무시간과 겹치는 것만
      return todos.filter((t) => {
        const isAssigned = t.clientId && clients.some(
          (c) => c.id === t.clientId && c.assignedStaffIds?.includes(user.uid!)
        );
        if (!isAssigned) return false;
        return isTimeOverlap(workerSchedules, t.startTime, t.endTime);
      });
    }
    // 사회복지사: 센터 공통(clientId 없음) + 담당 ∪ 팀 대상자 할일
    const viewableIds = new Set(getViewableClients(user, clients).map((c) => c.id));
    return todos.filter((t) => !t.clientId || viewableIds.has(t.clientId));
  }, [todos, user, clients, workerSchedules]);

  // Filtered data (기존 필터 + 권한 필터링)
  const filteredSchedules = useMemo(
    () => {
      // worker는 대상자 선택 UI가 없으므로 미선택 시 본인 일정 전체 표시
      // (구독이 이미 본인 일정만 수신 — staff/admin의 빈 선택 동작은 불변)
      if (selectedClientIds.length === 0) return isWorkerOnly ? authFilteredSchedules : [];
      return authFilteredSchedules
        .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.workerId))
        .filter((s) => selectedClientIds.includes(s.clientId));
    },
    [authFilteredSchedules, filterWorkers, selectedClientIds, isWorkerOnly]
  );
  // 달력에는 실제 근무(누가 몇시~몇시)만 표시 — 주휴/연차/교육 마커는 제외한다.
  const filteredCoachShifts = useMemo(
    () => coachShifts
      .filter((s) => (s.dayType ?? "work") === "work")
      .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.coachId)),
    [coachShifts, filterWorkers]
  );

  const schedulesByDate = useMemo(
    () => bucketSchedulesByCalendarDate(filteredSchedules, (a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredSchedules],
  );

  // 패턴을 벗어난 "조정된" 근무 id 집합 — 달력/아젠다/매트릭스에서 굵은 테두리로 강조.
  const adjustedScheduleIds = useMemo(() => {
    const isAdjusted = buildAdjustmentChecker(activePatterns, year, month, holidaySet);
    return new Set(filteredSchedules.filter(isAdjusted).map((s) => s.id));
  }, [filteredSchedules, activePatterns, year, month, holidaySet]);

  // 카드 이름 표시 모드: worker 본인 화면 → 대상자명, 대상자 1명 → 인력명, 복수/전체 → 둘 다
  const scheduleNameMode = useMemo(
    () => getScheduleNameMode(isWorkerOnly, selectedClientIds.length),
    [isWorkerOnly, selectedClientIds],
  );

  // 인쇄 시 "시간만 크게" 모드: **지원인력 1명을 선택해 인쇄할 때만** 이름을 숨기고 시간만 크게 낸다
  // (그 인력의 개인 근무표라 이름이 반복되어 무의미). 대상자를 선택해 인쇄하면 누가 오는지가 중요하므로
  // 이름(지원인력명)과 시간을 함께 표시한다 — 대상자가 1명이어도 숨기지 않는다.
  const printTimeOnly = filterWorkers.length === 1;

  // 할일 카드는 항상 담당 대상자별 색으로 구분한다(대상자 1명만 보는 화면에서도 유지).
  const todoColorByClient = true;

  // 범례: 이번 달 화면에 실제로 표시 중인 서비스만 (SERVICES 정의 순서 유지)
  const legendServices = useMemo(() => {
    const present = new Set(filteredSchedules.map((s) => s.service));
    return SERVICES.filter((s) => present.has(s));
  }, [filteredSchedules]);

  const visibleTodos = useMemo(
    () => {
      // worker 미선택 폴백: 본인 근무와 연동된 할일 전체 (filteredSchedules와 동일 규칙)
      if (isWorkerOnly && selectedClientIds.length === 0) return authFilteredTodos;
      return filterTodosForClientSelection(authFilteredTodos, selectedClientIds, canViewCenterWideTodos);
    },
    [authFilteredTodos, canViewCenterWideTodos, selectedClientIds, isWorkerOnly],
  );

  // 대상자 → 색 인덱스 맵을 순서대로 배정해 선택한 대상자끼리 색이 겹치지 않게 한다(해시 충돌 제거).
  // 선택이 있으면 선택 대상자 기준, 없으면(worker 등) 화면에 보이는 할일의 대상자 기준.
  const todoClientColorMap = useMemo(
    () => buildTodoClientColorMap(
      selectedClientIds.length > 0 ? selectedClientIds : visibleTodos.map((t) => t.clientId),
    ),
    [selectedClientIds, visibleTodos],
  );

  const todosByDate = useMemo(
    () => bucketItemsByDate(visibleTodos, (a, b) => {
      const byStart = (a.startTime ?? "").localeCompare(b.startTime ?? "");
      if (byStart !== 0) return byStart;
      return a.content.localeCompare(b.content, "ko");
    }),
    [visibleTodos],
  );

  const coachShiftsByDate = useMemo(
    () => bucketItemsByDate(filteredCoachShifts, (a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredCoachShifts],
  );

  const allWorkers = useMemo(
    () => [...workers, ...coaches].sort((a, b) => a.name.localeCompare(b.name, "ko")),
    [workers, coaches],
  );

  // 인쇄 제목 괄호에 붙일 이름 — **지원인력을 1명 선택했으면 지원인력명이 우선**이다
  // (그 인력의 개인 근무표이므로). 인력을 좁히지 않았고 대상자가 1명이면 대상자명.
  const printTitleName = useMemo(() => {
    if (filterWorkers.length === 1) {
      return allWorkers.find((w) => w.id === filterWorkers[0])?.name
        ?? filteredSchedules.find((s) => s.workerId === filterWorkers[0])?.workerName;
    }
    const clientIds = new Set(filteredSchedules.map((s) => s.clientId));
    if (clientIds.size === 1) {
      const onlyId = [...clientIds][0];
      return clients.find((c) => c.id === onlyId)?.name
        ?? filteredSchedules.find((s) => s.clientId === onlyId)?.clientName;
    }
    if (selectedClientIds.length === 1) {
      return clients.find((c) => c.id === selectedClientIds[0])?.name;
    }
    return undefined;
  }, [filteredSchedules, clients, selectedClientIds, filterWorkers, allWorkers]);

  // 인쇄 헤더 우측의 작은 현황 — "지원인력 본인 것만". 본인 화면(worker)이면 본인,
  // 사회복지사·관리자가 지원인력 1명만 필터했으면 그 인력의 이번 달 근무 요약을 낸다.
  const printWorkerSummary = useMemo(() => {
    const targetId = isWorkerOnly ? user?.uid : filterWorkers.length === 1 ? filterWorkers[0] : undefined;
    if (!targetId) return undefined;
    const workerName = allWorkers.find((w) => w.id === targetId)?.name
      ?? filteredSchedules.find((s) => s.workerId === targetId)?.workerName
      ?? "";
    // 급여 월 귀속과 동일하게 시작일(문서 date)이 이번 달인 근무만 집계한다.
    const summary = aggregateWorkerSchedules(
      filteredSchedules.filter((s) => s.date.startsWith(monthPrefix)),
      targetId,
    );
    if (summary.totalCount === 0) return undefined;
    return { workerName, summary };
  }, [isWorkerOnly, user?.uid, filterWorkers, allWorkers, filteredSchedules, monthPrefix]);

  // 지원인력별 색: 한 대상자의 담당 인력끼리는 서로 다른 색을 받도록 대상자 그룹 단위로 배정한다
  // (대상자 간에는 색이 겹칠 수 있음). 서비스 모드면 undefined.
  const workerColorMap = useMemo(() => {
    const workerIds = workers.map((w) => w.id);
    const workerIdSet = new Set(workerIds);
    const groups = clients.map((c) => (c.assignedStaffIds ?? []).filter((id) => workerIdSet.has(id)));
    return buildWorkerColorMap(workerIds, groups);
  }, [workers, clients]);
  const workerColorsForCards = colorBy === "worker" ? workerColorMap : undefined;
  // 인력색 범례: 현재 화면에 표시 중인 근무자만 (이름 가나다순)
  const visibleWorkerLegend = useMemo(() => {
    if (colorBy !== "worker") return [];
    const byId = new Map<string, string>();
    filteredSchedules.forEach((s) => { if (!byId.has(s.workerId)) byId.set(s.workerId, s.workerName); });
    return [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [colorBy, filteredSchedules]);

  // 드래그(근무/할일/주거코치 이동·복사) — useCalendarDrag로 분리(동작 불변).
  const { activeDrag, handleDragStart, handleDragEnd } = useCalendarDrag({
    user, canWriteSelectedClient, canEditCoach, copyMode, holidaySet, clients, year,
    editorApi: scenarioActive ? scenario.editorApi : undefined,
    scenarioActive,
  });

  const handleDateClick = useCallback(
    (date: string, x: number, y: number) => {
      if (canWriteSelectedClient) {
        setActionMenu({ date, x, y });
        return;
      }
      // 쓰기 권한은 있으나(관리/복지사) 담당 대상자를 아직 고르지 않은 경우:
      // 아무 반응이 없으면 "고장난 줄" 오해하므로 안내하고 대상자 필터를 연다.
      if (canWrite) {
        toast("먼저 위 ‘대상자’ 필터에서 담당 대상자를 선택하세요.", { icon: "ℹ️" });
        setClientFilterOpenSignal((n) => n + 1);
      }
    },
    [canWriteSelectedClient, canWrite, setClientFilterOpenSignal],
  );

  // 현재 보는 달에 오늘이 포함되면 오늘, 아니면 그 달 1일을 기본 날짜로.
  const defaultCreateDate = () =>
    year === new Date().getFullYear() && month === new Date().getMonth() + 1
      ? format(new Date(), "yyyy-MM-dd")
      : format(startOfMonth(currentDate), "yyyy-MM-dd");

  // 툴바 "+ 근무 추가" 버튼 / 모바일 FAB 공통 핸들러
  const handleAddSchedule = () => {
    if (!canWriteSelectedClient) {
      toast("먼저 위 ‘대상자’ 필터에서 담당 대상자를 선택하세요.", { icon: "ℹ️" });
      setClientFilterOpenSignal((n) => n + 1);
      return;
    }
    openCreateSchedule(defaultCreateDate());
  };

  // 대상자를 정확히 1명만 선택한 상태면 추가 모달에 그 대상자를 미리 채운다
  // (여러 명 선택 시엔 어느 대상자인지 모호하므로 비운다)
  const presetClientId = selectedClientIds.length === 1 ? selectedClientIds[0] : undefined;
  const openCreateSchedule = (date: string) =>
    setScheduleModal({ isOpen: true, mode: "create", date, data: null, presetClientId });
  // 셀에 내려가는 핸들러는 참조가 안정돼야 CalendarCell memo가 유효하다.
  const openEditSchedule = useCallback((s: Schedule) =>
    setScheduleModal({ isOpen: true, mode: "edit", date: s.date, data: s }), []);
  const openCreateTodo = (date: string) =>
    setTodoModal({ isOpen: true, mode: "create", date, data: null, presetClientId });
  const openEditTodo = useCallback((t: Todo) =>
    setTodoModal({ isOpen: true, mode: "edit", date: t.date, data: t }), []);
  const openCreateCoach = (date: string) =>
    setCoachModal({ isOpen: true, mode: "create", date, data: null });
  const openEditCoach = useCallback((s: HouseCoachShift) =>
    setCoachModal({ isOpen: true, mode: "edit", date: s.date, data: s }), []);

  // 시나리오 모드에서는 근무만 스냅샷으로 편집한다 — 할일/주거코치는 실제 데이터라 안내 후 막는다.
  const blockInScenario = useCallback(() => {
    toast("시나리오에서는 근무만 편집할 수 있어요. (할일·주거코치는 실제 데이터)", { icon: "ℹ️" });
  }, []);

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

  const handleMonthDelete = async () => {
    if (!canWriteSelectedClient) return;
    if (selectedClientIds.length === 0) {
      toast.error("대상자를 선택해주세요.");
      return;
    }
    const targetSchedules = monthlySchedules
      .filter((s) => selectedClientIds.includes(s.clientId))
      .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.workerId));
    const targetTodos = filterWorkers.length > 0
      ? []
      : todos.filter((t) => t.clientId != null && selectedClientIds.includes(t.clientId));

    const filterLabel =
      filterClients.length === 1
        ? `대상자 "${clients.find((c) => c.id === filterClients[0])?.name ?? filterClients[0]}"`
        : filterClients.length > 1
        ? `대상자 ${filterClients.length}명`
        : filterWorkers.length === 1
        ? `지원인력 "${allWorkers.find((w) => w.id === filterWorkers[0])?.name ?? filterWorkers[0]}"`
        : filterWorkers.length > 1
        ? `지원인력 ${filterWorkers.length}명`
        : "전체";

    const msg = `${year}년 ${month}월 [${filterLabel}] 데이터를 삭제합니다.\n근무 ${targetSchedules.length}건${targetTodos.length > 0 ? ` · 할 일 ${targetTodos.length}건` : ""}`;
    if (!window.confirm(msg)) return;

    // 되돌리기용 스냅샷 — 삭제 후 10초 안에 재등록할 수 있다(서버가 겹침·한도 재검증)
    const scheduleSnapshots: ScheduleWriteInput[] = targetSchedules.map((s) => ({
      date: s.date,
      clientId: s.clientId,
      service: s.service,
      workerId: s.workerId,
      startTime: s.startTime,
      endTime: s.endTime,
      note: s.note,
      ...(s.isOvernightEnd && { isOvernightEnd: true }),
    }));
    const todoSnapshots = targetTodos.map((t) => {
      const { id, createdAt, updatedAt, ...rest } = t;
      void id; void createdAt; void updatedAt;
      return { ...rest, updatedBy: user!.uid! };
    });

    try {
      await Promise.all([
        deleteSchedulesBatch(targetSchedules.map((s) => s.id)),
        deleteTodosBatch(targetTodos.map((t) => t.id)),
      ]);
      toast.success(
        (t) => (
          <span className="flex items-center gap-3">
            삭제 완료
            <button
              type="button"
              className="shrink-0 font-semibold text-primary underline underline-offset-2"
              onClick={async () => {
                toast.dismiss(t.id);
                try {
                  if (scheduleSnapshots.length > 0) await saveSchedulesBatch(scheduleSnapshots);
                  if (todoSnapshots.length > 0) await saveTodosBatch(todoSnapshots);
                  toast.success("삭제한 데이터를 복구했습니다.");
                } catch {
                  toast.error("복구 중 오류가 발생했습니다. 일부만 복구되었을 수 있으니 달력을 확인해주세요.");
                }
              }}
            >
              되돌리기
            </button>
          </span>
        ),
        { duration: 10000 },
      );
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

  // 근무표 CSV 내보내기 — 화면에 보이는(현재 월+필터) 근무를 엑셀용 CSV로 다운로드
  const handleCsvExport = useCallback(async () => {
    const monthSchedules = filteredSchedules.filter((s) => s.date.startsWith(monthPrefix));
    const monthCoachShifts = layers.coach
      ? filteredCoachShifts.filter((c) => c.date.startsWith(monthPrefix))
      : [];
    if (monthSchedules.length === 0 && monthCoachShifts.length === 0) {
      toast.error("내보낼 근무가 없습니다. 대상자 필터를 확인해주세요.");
      return;
    }
    const { buildScheduleCsv, getScheduleCsvFileName } = await import("@/domain/schedule/scheduleExport");
    const csv = buildScheduleCsv(monthSchedules, monthCoachShifts);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = getScheduleCsvFileName(year, month);
    link.click();
    URL.revokeObjectURL(link.href);
    toast.success("근무표 파일을 내려받았습니다. 엑셀에서 열 수 있습니다.");
  }, [filteredSchedules, filteredCoachShifts, layers.coach, monthPrefix, year, month]);

  const handlePrintExport = useCallback(async () => {
    // window.open must be called synchronously (before any await) to avoid popup blockers
    const printWin = window.open("", "_blank", "width=1280,height=900");
    if (!printWin) {
      toast.error("팝업이 차단되어 있습니다. 브라우저 주소창 옆 팝업 허용 버튼을 클릭해주세요.");
      return;
    }
    const toastId = toast.loading("인쇄 준비 중...");
    try {
      const { buildAndPrintCalendar } = await import("@/features/calendar/components/helpers/calendar-print");
      // 대상자가 1명뿐이면 인쇄 시 이름을 숨기고 시간만 크게 표시한다.
      await buildAndPrintCalendar(printWin, "calendar-printable", year, month, printTimeOnly);
      toast.success("인쇄 창이 열렸습니다.", { id: toastId });
    } catch (e) {
      console.error(e);
      toast.error("오류가 발생했습니다.", { id: toastId });
      printWin.close();
    }
  }, [year, month, printTimeOnly]);

  // 시나리오 복제 원본 — 항상 "실제(라이브) 근무표"에서 현재 화면 필터(권한·대상자·인력)로 뽑는다.
  // (effectiveSchedules가 아니라 raw schedules 사용 — 시나리오 편집 중 다른 시나리오를 만들어도 실제 근무를 복사)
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
      .filter((s) => selectedClientIds.includes(s.clientId));
  }, [schedules, user, clients, monthPrefix, filterWorkers, selectedClientIds]);

  const handleExitScenario = useCallback(() => {
    setShowComparePanel(false);
    setShowApplyModal(false);
    void scenario.exitScenario();
  }, [scenario]);

  const handleCreateScenario = useCallback(async (name: string) => {
    const id = await scenario.createScenario(name, scenarioSourceSchedules);
    if (id) {
      setShowScenarioPanel(false);
      toast.success(`시나리오 "${name}"을(를) 만들었습니다. 자유롭게 편집해 보세요.`);
    }
  }, [scenario, scenarioSourceSchedules]);

  // 적용(promote) 범위 — 시나리오 스냅샷의 대상자들, 이번 달. 실제 근무를 스냅샷으로 교체한다.
  const promoteScope = useMemo(() => {
    const snapMonth = scenario.workingSnapshot.filter((s) => s.date.startsWith(monthPrefix));
    const clientIds = new Set(snapMonth.map((s) => s.clientId));
    const liveTargets = schedules.filter((s) => s.date.startsWith(monthPrefix) && clientIds.has(s.clientId));
    const diff = buildScenarioDiff(liveTargets, snapMonth);
    return { snapMonth, clientIds, liveTargets, diff };
  }, [scenario.workingSnapshot, schedules, monthPrefix]);

  const handleScenarioPromote = useCallback(async () => {
    setApplyingScenario(true);
    const { snapMonth, liveTargets } = promoteScope;
    const toWriteInput = (s: Schedule): ScheduleWriteInput => ({
      date: s.date, clientId: s.clientId, service: s.service, workerId: s.workerId,
      startTime: s.startTime, endTime: s.endTime, note: s.note,
      ...(s.isOvernightEnd && { isOvernightEnd: true }),
    });
    const restoreSnapshots: ScheduleWriteInput[] = liveTargets.map(toWriteInput);
    try {
      if (liveTargets.length > 0) await deleteSchedulesBatch(liveTargets.map((s) => s.id));
      try {
        if (snapMonth.length > 0) await saveSchedulesBatch(snapMonth.map(toWriteInput));
      } catch (saveError) {
        // 저장 실패 시 삭제한 실제 근무를 복구 시도(비원자적 교체의 안전장치)
        if (restoreSnapshots.length > 0) {
          try { await saveSchedulesBatch(restoreSnapshots); } catch { /* 복구 실패는 아래 안내로 이어짐 */ }
        }
        throw saveError;
      }
      toast.success("시나리오를 실제 근무표에 반영했습니다.");
      setShowApplyModal(false);
      await scenario.exitScenario();
    } catch (error) {
      toast.error(scheduleErrorMessage(error, "반영 중 오류가 발생했습니다. 달력을 확인해주세요."));
    } finally {
      setApplyingScenario(false);
    }
  }, [promoteScope, scenario]);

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
        onOpenImport={() => (scenarioActive ? blockInScenario() : setShowImportPanel(true))}
        onOpenScenario={() => setShowScenarioPanel(true)}
        onToggleCopyMode={() => setCopyToggle((enabled) => !enabled)}
        onPrint={handlePrintExport}
        onExportCsv={handleCsvExport}
        onDeleteMonth={() => (scenarioActive ? blockInScenario() : handleMonthDelete())}
        onToggleSummary={() => setSummaryPanelOpen(!showSummaryPanel)}
      />

      <CalendarFilterBar
        clients={clients}
        workers={allWorkers}
        selectedClientIds={filterClients}
        selectedWorkerIds={filterWorkers}
        layers={layers}
        clientFilterOpenSignal={clientFilterOpenSignal}
        clientSelectAllIds={selectAllClientIds}
        clientSelectAllLabel={isStaffSelectAll ? "담당 대상자 전체 선택" : "전체 대상자 선택"}
        isWorkerOnly={isWorkerOnly}
        canFilterWorkers={isCenterViewer(user)}
        showLegend={showLegend}
        colorBy={colorBy}
        onClientChange={setFilterClients}
        onWorkerChange={setFilterWorkers}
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
        />
      )}
      {!isWorkerOnly && teamGroups.length > 0 && (
        <TeamFilterBar
          teams={teamGroups}
          selectedIds={filterClients}
          onSelectTeam={(ids) => setFilterClients(ids)}
          onClear={() => setFilterClients([])}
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
        <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 bg-muted/40 border-b border-border text-xs">
          <span className="font-medium text-muted-foreground">지원인력</span>
          {visibleWorkerLegend.length === 0 && (
            <span className="text-muted-foreground">표시할 근무가 없습니다</span>
          )}
          {visibleWorkerLegend.map((w) => (
            <span key={w.id} className="flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-sm shrink-0"
                style={{ backgroundColor: getWorkerColor(w.id, workerColorMap).solid }}
              />
              <span className="text-foreground">{w.name}</span>
            </span>
          ))}
        </div>
      )}

      {/* 드래그 이동 안내 — 1회성(닫으면 다시 안 뜸) */}
      {view === "month" && canWriteSelectedClient && !dragHintDismissed && (
        <div className="no-print flex items-center gap-2 px-4 py-2 bg-primary/5 border-b border-border text-xs text-muted-foreground">
          <svg className="w-4 h-4 shrink-0 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
          </svg>
          <span className="flex-1">근무 카드를 다른 날짜로 끌어 옮길 수 있어요. (휴대폰은 카드를 길게 누른 뒤 이동 · 복사하려면 위 ‘복사 모드’를 켜세요)</span>
          <button
            type="button"
            onClick={dismissDragHint}
            aria-label="안내 닫기"
            className="shrink-0 min-h-[32px] px-2 text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        </div>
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
        onDateClick={handleDateClick}
        onScheduleClick={openEditSchedule}
        onTodoClick={scenarioActive ? blockInScenario : openEditTodo}
        onTodoToggle={scenarioActive ? NOOP : handleTodoToggle}
        onCoachShiftClick={scenarioActive ? blockInScenario : (canEditCoach ? openEditCoach : NOOP)}
      />
      {/* 모바일 근무 추가 FAB — 하단 탭바(h-16) 위에 배치 */}
      {canWrite && (
        <button
          type="button"
          onClick={handleAddSchedule}
          aria-label="근무 추가"
          className="no-print md:hidden fixed right-4 bottom-20 z-40 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center active:scale-95 transition-transform"
        >
          <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </button>
      )}

      {/* 도움말·용어 안내 — 전 역할 접근 */}
      <GlossaryModal isOpen={showGlossary} onClose={() => setShowGlossary(false)} />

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
        <>
          <ScheduleModal
            state={scheduleModal}
            clients={clients}
            workers={workers}
            holidays={holidaySet}
            allMonthSchedules={monthlySchedules}
            editorApi={scenarioActive ? scenario.editorApi : undefined}
            onClose={() => setScheduleModal((s) => ({ ...s, isOpen: false }))}
            onEdited={scenarioActive ? undefined : (before) => pushUndo({ kind: "schedule", before })}
          />
          <TodoModal
            state={todoModal}
            clients={clients}
            onClose={() => setTodoModal((s) => ({ ...s, isOpen: false }))}
            onEdited={(before) => pushUndo({ kind: "todo", before })}
          />
          {canEditCoach && (
            <HouseCoachModal
              state={coachModal}
              coaches={coaches}
              config={coachConfig}
              onClose={() => setCoachModal((s) => ({ ...s, isOpen: false }))}
            />
          )}
        </>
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
        schedules={effectiveSchedules}
        clients={clients}
        year={year}
        month={month}
        historicalSchedules={historicalSchedules}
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
        showImport={showImportPanel}
        showMonthCopy={showMonthCopyPanel}
        showVoucherFill={showVoucherFillPanel}
        showPattern={showPatternPanel}
        importClients={hasRole(user, "admin") ? clients : clients.filter((client) => client.assignedStaffIds?.includes(user?.uid ?? ""))}
        clients={clients}
        workers={workers}
        holidaySet={holidaySet}
        holidays={holidays}
        selectedClientIds={selectedClientIds}
        selectedWorkerIds={filterWorkers}
        schedules={schedules}
        historicalSchedules={historicalSchedules}
        patterns={activePatterns}
        onCloseImport={() => setShowImportPanel(false)}
        onCloseMonthCopy={() => setShowMonthCopyPanel(false)}
        onCloseVoucherFill={() => setShowVoucherFillPanel(false)}
        onClosePattern={() => setShowPatternPanel(false)}
      />

      {/* 시나리오 관리 드로어 */}
      {showScenarioPanel && (
        <>
          <button type="button" className="no-print fixed inset-0 z-30 bg-black/20" aria-label="시나리오 패널 닫기" onClick={() => setShowScenarioPanel(false)} />
          <ScenarioPanel
            year={year}
            month={month}
            scenarios={scenario.scenarios}
            activeId={scenario.activeId}
            sourceCount={scenarioSourceSchedules.length}
            canCreate={selectedClientIds.length > 0}
            onCreate={handleCreateScenario}
            onOpen={(id) => { setShowComparePanel(false); setShowApplyModal(false); scenario.openScenario(id); setShowScenarioPanel(false); }}
            onExit={handleExitScenario}
            onRename={scenario.renameScenario}
            onRemove={scenario.removeScenario}
            onClose={() => setShowScenarioPanel(false)}
          />
        </>
      )}

      {/* 원본 ↔ 시나리오 비교 드로어 */}
      {showComparePanel && scenarioActive && (
        <>
          <button type="button" className="no-print fixed inset-0 z-30 bg-black/20" aria-label="비교 패널 닫기" onClick={() => setShowComparePanel(false)} />
          <ScenarioComparePanel
            year={year}
            month={month}
            monthPrefix={monthPrefix}
            original={schedules}
            snapshot={scenario.workingSnapshot}
            clients={clients}
            onClose={() => setShowComparePanel(false)}
          />
        </>
      )}

      {/* 실제 반영(promote) 확인 모달 */}
      {scenarioActive && (
        <ScenarioApplyModal
          isOpen={showApplyModal}
          name={scenario.activeName}
          year={year}
          month={month}
          addedCount={promoteScope.diff.added.length}
          removedCount={promoteScope.diff.removed.length}
          keptCount={promoteScope.diff.keptCount}
          scopeLabel={`대상자 ${promoteScope.clientIds.size}명`}
          applying={applyingScenario}
          onConfirm={handleScenarioPromote}
          onClose={() => setShowApplyModal(false)}
        />
      )}
    </DndContext>
  );
}
