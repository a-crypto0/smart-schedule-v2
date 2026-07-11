// src/components/calendar/UnifiedCalendar.tsx
"use client";
import { useEffect, useState, useMemo, useCallback } from "react";
import { format, startOfMonth, startOfWeek, addDays, isSameMonth, isToday as dateFnsIsToday, parseISO, isValid } from "date-fns";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors,
  type DragStartEvent, type DragEndEvent,
} from "@dnd-kit/core";
import { CalendarCell } from "./CalendarCell";
import { useCalendarData } from "./useCalendarData";
import { DateActionMenu } from "./DateActionMenu";
import { ScheduleModal } from "@/components/modals/ScheduleModal";
import { TodoModal } from "@/components/modals/TodoModal";
import { HouseCoachModal } from "@/components/modals/HouseCoachModal";
import { ScheduleCard } from "./cards/ScheduleCard";
import { TodoCard } from "./cards/TodoCard";
import { HouseCoachCard } from "./cards/HouseCoachCard";
import { Button } from "@/components/ui/Button";
import { saveSchedule, saveSchedulesBatch, fetchSchedulesForMutationDate, fetchSchedulesForYearValidation, deleteSchedulesBatch } from "@/services/schedule.service";
import { toggleTodoDone, saveTodo, saveTodosBatch, deleteTodosBatch } from "@/services/todo.service";
import { saveHouseCoachShift } from "@/services/house-coach.service";
import { PatternApplyPanel } from "./PatternApplyPanel";
import { MonthCopyPanel } from "./MonthCopyPanel";
import { VoucherAutoFillPanel } from "./VoucherAutoFillPanel";
import { ScheduleImportPanel } from "./ScheduleImportPanel";
import { SummaryPanel } from "./SummaryPanel";
import { useAuth } from "@/lib/auth-context";
import { isAssignedToClient, isTimeOverlap } from "@/domain/access/permissions";
import { canEditScheduling, canReadAllClients, hasRole, isWorkerOnlyUser } from "@/domain/access/roles";
import { checkWorkerOverlap, checkClientOverlap } from "@/domain/schedule/overlap";
import { buildAdjustmentChecker } from "@/domain/voucher/patternDeviation";
import { calcWork, getDailyLimitHours, isDailyLimitHard } from "@/domain/schedule/workCalculation";
import { calcCareCoachAnnualStats } from "@/domain/client/carryover";
import { bucketItemsByDate, getDateBucket } from "@/utils/calendarBuckets";
import { filterTodosForClientSelection, hasCenterWideTodosInMonth } from "@/domain/schedule/todoFilters";
import { getScheduleNameMode } from "@/utils/scheduleDisplay";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { buildWorkerColorMap, getWorkerColor } from "@/utils/workerColors";
import { ServiceLegend } from "./ServiceLegend";
import { GlossaryModal } from "@/components/help/GlossaryModal";
import { AgendaView } from "./AgendaView";
import { MatrixView } from "./MatrixView";
import { MultiSelectFilter } from "./MultiSelectFilter";
import { SERVICES } from "@/constants";
import toast from "react-hot-toast";
import type {
  Schedule, Todo, HouseCoachShift, ScheduleWriteInput,
  CalendarLayers, ScheduleModalState, TodoModalState, CoachModalState,
} from "@/types";

type ActiveDrag =
  | { type: "schedule"; item: Schedule }
  | { type: "todo"; item: Todo }
  | { type: "coach"; item: HouseCoachShift };

// 세션 실행취소 스택 항목 — 편집 "직전" 문서 전체를 보관한다(무손실 복원용).
type UndoEntry =
  | { kind: "schedule"; before: Schedule }
  | { kind: "todo"; before: Todo };

const MAX_UNDO = 50; // 세션 스택 상한(메모리 보호)

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function UnifiedCalendar({ initialClients = [], initialDate }: { initialClients?: string[]; initialDate?: string }) {
  const { user } = useAuth();
  const [currentDate, setCurrentDate] = useState(() => {
    if (initialDate) {
      const parsed = parseISO(initialDate);
      if (isValid(parsed)) return parsed;
    }
    return new Date();
  });
  // 기본은 근무·할일만. 주거코치는 필요할 때 툴바에서 켜서 본다.
  const [layers, setLayers] = useState<CalendarLayers>({ schedule: true, todo: true, coach: false });
  const [showLegend, setShowLegend] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [colorBy, setColorBy] = useState<"service" | "worker">("service"); // 카드 색 기준
  const [view, setView] = useState<"month" | "agenda" | "matrix">("month");
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [isCopyMode, setIsCopyMode] = useState(false); // 데스크톱 Ctrl/Meta 누름
  const [copyToggle, setCopyToggle] = useState(false);  // 터치용 "복사 모드" 토글
  const [dragHintDismissed, setDragHintDismissed] = useState(true);
  const [showPatternPanel, setShowPatternPanel] = useState(false);
  const [showMonthCopyPanel, setShowMonthCopyPanel] = useState(false);
  const [showVoucherFillPanel, setShowVoucherFillPanel] = useState(false);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [showSummaryPanel, setShowSummaryPanel] = useState(false);
  const [summaryPanelInitialized, setSummaryPanelInitialized] = useState(false);
  // 빈 달력 CTA/근무 추가 버튼에서 대상자 필터 드롭다운을 열기 위한 신호(증가할 때마다 열림)
  const [clientFilterOpenSignal, setClientFilterOpenSignal] = useState(0);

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
  const [filterWorkers, setFilterWorkers] = useState<string[]>([]);
  const [filterClients, setFilterClients] = useState<string[]>(initialClients);
  // 세션 실행취소 스택 — 이번 세션에 수정한 근무/할일의 편집 직전 스냅샷을 순서대로 쌓는다.
  // 여러 단계 되돌리기 지원(새로고침하면 사라짐). 되돌리기 동작 자체는 스택에 쌓지 않는다.
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [undoing, setUndoing] = useState(false);
  const pushUndo = useCallback((entry: UndoEntry) => {
    setUndoStack((s) => [...s, entry].slice(-MAX_UNDO));
  }, []);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth() + 1;
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
  const selectedClientIds = filterClients;
  // 데이터 구독 계층(월 데이터·디렉터리·공휴일·패턴·이월 히스토리)은 훅으로 분리
  const {
    schedules, todos, coachShifts, coachConfig, clients, workers, coaches,
    holidays, holidaySet, activePatterns, schedulesLoaded, historicalSchedules,
  } = useCalendarData(user, year, month, selectedClientIds);
  const canWrite = canEditScheduling(user);
  const canViewCenterWideTodos = canReadAllClients(user);
  // 전체 조회 권한이 없는 순수 지원인력 (본인 근무만 표시)
  const isWorkerOnly = isWorkerOnlyUser(user);
  const canWriteSelectedClient = !!canWrite && (
    hasRole(user, "admin")
    || (selectedClientIds.length > 0 && selectedClientIds.every((id) => isAssignedToClient(user, id, clients)))
  );
  // 본인이 담당(assignedStaffIds)하는 대상자 — 사회복지사가 검색 없이 이름 버튼으로 바로 고르기 위한 목록
  const myClients = useMemo(
    () => (user ? clients.filter((c) => c.assignedStaffIds?.includes(user.uid)) : []),
    [clients, user],
  );
  // 담당 대상자가 있고 전체 조회 UI가 있는 사용자(주로 사회복지사)에게만 노출
  const showMyClientsButtons = !isWorkerOnly && myClients.length > 0;
  // 대상자 이름 버튼 토글 — 눌린 대상자만 필터에 넣거나 뺀다(다중 선택 유지)
  const toggleClientFilter = (id: string) => {
    setFilterClients((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  // 데스크톱 Ctrl-드래그 또는 "복사 모드" 토글 → 드래그 시 복사
  const copyMode = isCopyMode || copyToggle;

  // 범례 표시 상태 복원 (hydration mismatch 방지를 위해 mount 후 적용)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarLegendOpen");
      setShowLegend(saved === null ? true : saved === "1");
    } catch {
      setShowLegend(true);
    }
  }, []);

  // 드래그 이동 힌트 노출 여부 복원 (mount 후 — hydration mismatch 방지)
  useEffect(() => {
    try {
      setDragHintDismissed(localStorage.getItem("calendarDragHintDismissed") === "1");
    } catch {
      setDragHintDismissed(false);
    }
  }, []);

  const dismissDragHint = () => {
    setDragHintDismissed(true);
    try { localStorage.setItem("calendarDragHintDismissed", "1"); } catch { /* storage 불가 환경 무시 */ }
  };

  const toggleLegend = () => {
    setShowLegend((v) => {
      const next = !v;
      try { localStorage.setItem("calendarLegendOpen", next ? "1" : "0"); } catch { /* storage 불가 환경 무시 */ }
      return next;
    });
  };

  // 카드 색 기준(서비스/지원인력) 복원 + 토글
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarColorBy");
      if (saved === "worker" || saved === "service") setColorBy(saved);
    } catch { /* storage 불가 환경 무시 */ }
  }, []);

  const toggleColorBy = () => {
    setColorBy((v) => {
      const next = v === "worker" ? "service" : "worker";
      try { localStorage.setItem("calendarColorBy", next); } catch { /* storage 불가 환경 무시 */ }
      return next;
    });
  };

  // 현황 패널 열림 복원 — 저장값 우선, 없으면 사회복지사(staff)는 기본 열림.
  // 달력을 편집하며 현황 변화를 바로 확인할 수 있도록 데스크톱(md+)은 오른쪽에 도킹된다.
  // md 미만(모바일)은 패널이 화면을 덮는 오버레이라 자동 열림을 하지 않는다.
  useEffect(() => {
    if (!user || summaryPanelInitialized) return;
    setSummaryPanelInitialized(true);
    if (!window.matchMedia("(min-width: 768px)").matches) return;
    try {
      const saved = localStorage.getItem("calendarSummaryOpen");
      if (saved !== null) {
        setShowSummaryPanel(saved === "1");
        return;
      }
    } catch { /* storage 불가 환경 무시 */ }
    if (hasRole(user, "staff")) setShowSummaryPanel(true);
  }, [user, summaryPanelInitialized]);

  const setSummaryPanelOpen = (open: boolean) => {
    setShowSummaryPanel(open);
    try { localStorage.setItem("calendarSummaryOpen", open ? "1" : "0"); } catch { /* storage 불가 환경 무시 */ }
  };

  // 뷰 모드 복원: 저장값 우선, 없으면 worker 또는 모바일 폭에서 목록 뷰 기본
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarViewMode");
      if (saved === "agenda" || saved === "month" || saved === "matrix") {
        setView(saved);
        return;
      }
    } catch { /* storage 불가 환경 무시 */ }
    if (isWorkerOnly || window.matchMedia("(max-width: 767px)").matches) {
      setView("agenda");
    }
  }, [isWorkerOnly]);

  const changeView = (next: "month" | "agenda" | "matrix") => {
    setView(next);
    try { localStorage.setItem("calendarViewMode", next); } catch { /* storage 불가 환경 무시 */ }
  };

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
    () => hasRole(user, "worker") ? schedules.filter((s) => s.workerId === user!.uid) : [],
    [schedules, user]
  );

  const monthlySchedules = useMemo(
    () => schedules.filter((schedule) => schedule.date.startsWith(monthPrefix)),
    [schedules, monthPrefix]
  );

  // 권한 기반 필터링된 일정
  const authFilteredSchedules = useMemo(() => {
    if (!user) return [];
    if (canReadAllClients(user)) {
      return schedules; // 모든 일정 조회 가능
    }
    if (hasRole(user, "worker")) {
      return schedules.filter((s) => s.workerId === user.uid); // 자신의 근무 일정만
    }
    return [];
  }, [schedules, user]);

  // 권한 기반 필터링된 할일
  const authFilteredTodos = useMemo(() => {
    if (!user) return [];
    if (canReadAllClients(user)) {
      return todos; // 모든 할일 조회 가능
    }
    if (hasRole(user, "worker")) {
      // 담당 대상자의 할일 중 근무시간과 겹치는 것만
      return todos.filter((t) => {
        const isAssigned = t.clientId && clients.some(
          (c) => c.id === t.clientId && c.assignedStaffIds?.includes(user.uid!)
        );
        if (!isAssigned) return false;
        return isTimeOverlap(workerSchedules, t.startTime, t.endTime);
      });
    }
    return [];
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
    () => bucketItemsByDate(filteredSchedules, (a, b) => a.startTime.localeCompare(b.startTime)),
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

  // 할일 카드 대상자별 색: 대상자 1명만 보는 화면에선 구분이 불필요해 공통(호박색)으로
  const todoColorByClient = selectedClientIds.length !== 1;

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

  const allWorkers = useMemo(() => [...workers, ...coaches], [workers, coaches]);

  // 지원인력별 색: 명단을 정렬해 색을 배정(같은 명단이면 항상 같은 색). 서비스 모드면 undefined.
  const workerColorMap = useMemo(() => buildWorkerColorMap(workers.map((w) => w.id)), [workers]);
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

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const data = event.active.data.current as { type: "schedule" | "todo" | "coach"; item: Schedule | Todo | HouseCoachShift };
    setActiveDrag({ type: data.type, item: data.item } as ActiveDrag);
  }, []);

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over || !user || !canWriteSelectedClient) return;

    const drag = active.data.current as { type: string; item: Schedule & Todo & HouseCoachShift; sourceDate: string };
    const targetDate = (over.data.current as { date: string }).date;
    if (drag.sourceDate === targetDate) return;

    const copy = copyMode;
    const { id, createdAt, updatedAt, ...rest } = drag.item;
    void createdAt;
    void updatedAt;

    try {
      if (drag.type === "schedule") {
        const item = drag.item as Schedule;
        const validationSchedules = await fetchSchedulesForMutationDate(targetDate);
        const targetDateSlots = validationSchedules.map((s) => ({
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
          isOvernightEnd: s.isOvernightEnd ?? false,
          workerId: s.workerId,
          clientId: s.clientId,
          service: s.service,
          id: s.id,
        }));

        const newSlot = {
          date: targetDate,
          startTime: item.startTime,
          endTime: item.endTime,
          isOvernightEnd: item.isOvernightEnd ?? false,
          workerId: item.workerId,
          clientId: item.clientId,
          service: item.service,
          id: copy ? undefined : id, // 이동 시 자기 자신 제외 (같은 날짜 복사본 방지)
        };

        const workerResult = checkWorkerOverlap(newSlot, targetDateSlots);
        if (workerResult.hasOverlap) { toast.error(workerResult.message); return; }

        const clientResult = checkClientOverlap(newSlot, targetDateSlots);
        if (clientResult.hasOverlap) { toast.error(clientResult.message); return; }

        const calc = calcWork({
          date: targetDate,
          startTime: item.startTime,
          endTime: item.endTime,
          service: item.service,
          isOvernightEnd: item.isOvernightEnd ?? false,
        }, holidaySet);
        const limitH = getDailyLimitHours(item.service);
        if (limitH !== undefined) {
          const todayHours = validationSchedules
            .filter((schedule) =>
              schedule.id !== (copy ? undefined : id) &&
              schedule.date === targetDate &&
              schedule.workerId === item.workerId &&
              schedule.service === item.service
            )
            .reduce((sum, schedule) => sum + (schedule.hours ?? 0), 0);
          if (todayHours + calc.effectiveHours > limitH) {
            const msg = `일일 ${limitH}시간을 초과합니다.`;
            if (isDailyLimitHard(item.service)) {
              toast.error(msg);
              return;
            }
            // 소프트 한도: 경고만 표시하고 저장은 진행 — hasWarning 플래그는 서버가 재산출한다.
            toast(msg, { icon: "⚠️" });
          }
        }
        if (copy && item.service === "돌봄코치") {
          const client = clients.find((entry) => entry.id === item.clientId);
          if (client) {
            const annualLimit = client.돌봄코치AnnualLimit ?? 240;
            const annualSchedules = await fetchSchedulesForYearValidation(year);
            const { remainingAnnual } = calcCareCoachAnnualStats(
              item.clientId,
              annualLimit,
              [],
              annualSchedules,
              year,
            );
            if (remainingAnnual - calc.effectiveHours < 0) {
              toast.error(`연간 한도 ${annualLimit}h를 초과합니다.`);
              return;
            }
          }
        }

        // 쓰기 계약(ScheduleWriteInput) 필드만 전송 — 시간·가산·작성자는 서버가 재산출한다.
        const scheduleData = rest as Omit<Schedule, "id" | "createdAt" | "updatedAt">;
        await saveSchedule({
          date: targetDate,
          clientId: scheduleData.clientId,
          service: scheduleData.service,
          workerId: scheduleData.workerId,
          startTime: scheduleData.startTime,
          endTime: scheduleData.endTime,
          note: scheduleData.note,
          ...(scheduleData.isOvernightEnd && { isOvernightEnd: true }),
        }, copy ? undefined : id);
      } else if (drag.type === "todo") {
        await saveTodo({ ...(rest as Omit<Todo, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      } else if (drag.type === "coach") {
        await saveHouseCoachShift({ ...(rest as Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      }
      toast.success(copy ? "복사됐습니다." : "이동됐습니다.");
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  }, [user, canWriteSelectedClient, copyMode, holidaySet, clients, year]);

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
    [canWriteSelectedClient, canWrite],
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

  const handleActionSelect = (type: "schedule" | "todo" | "coach") => {
    if (!actionMenu) return;
    if (type === "schedule") openCreateSchedule(actionMenu.date);
    else if (type === "todo") openCreateTodo(actionMenu.date);
    else openCreateCoach(actionMenu.date);
  };

  const handleTodoToggle = useCallback(async (id: string, isDone: boolean) => {
    if (!canWriteSelectedClient) return;
    try { await toggleTodoDone(id, isDone); }
    catch { toast.error("변경 중 오류가 발생했습니다."); }
  }, [canWriteSelectedClient]);

  // 실행취소 — 스택 맨 위(가장 최근 편집)의 직전 상태로 되돌린다. 서버가 겹침·한도를
  // 다시 검증하므로 stale 스냅샷이 지금 규칙에 어긋나면 실패 토스트로 알린다.
  const handleUndo = useCallback(async () => {
    if (undoing || !user) return;
    const entry = undoStack[undoStack.length - 1];
    if (!entry) return;
    setUndoing(true);
    setUndoStack((s) => s.slice(0, -1)); // 낙관적 pop — 실패 시 되돌린다
    try {
      if (entry.kind === "schedule") {
        const b = entry.before;
        await saveSchedule({
          date: b.date, clientId: b.clientId, service: b.service, workerId: b.workerId,
          startTime: b.startTime, endTime: b.endTime, note: b.note,
          ...(b.isOvernightEnd && { isOvernightEnd: true }),
        }, b.id);
        toast.success(`${b.clientName} · ${b.date} 근무를 이전 상태로 되돌렸습니다.`);
      } else {
        const b = entry.before;
        await saveTodo({
          date: b.date, clientId: b.clientId, clientName: b.clientName,
          content: b.content, isDone: b.isDone,
          ...(b.startTime && b.endTime && { startTime: b.startTime, endTime: b.endTime }),
          createdBy: b.createdBy, updatedBy: user.uid,
        }, b.id);
        toast.success("할 일을 이전 상태로 되돌렸습니다.");
      }
    } catch (error) {
      setUndoStack((s) => [...s, entry]); // 실패 → 스택 복구
      toast.error(scheduleErrorMessage(error, "되돌리기에 실패했습니다. 대상이 삭제됐거나 다른 근무와 겹칠 수 있습니다."));
    } finally {
      setUndoing(false);
    }
  }, [undoStack, undoing, user]);

  // Ctrl+Z(⌘Z) 실행취소 — 입력 중이거나 모달이 열려 있으면 무시(텍스트 편집 취소와 충돌 방지)
  useEffect(() => {
    if (!canWrite) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (e.key.toLowerCase() !== "z") return;
      if (scheduleModal.isOpen || todoModal.isOpen || coachModal.isOpen) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      void handleUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canWrite, handleUndo, scheduleModal.isOpen, todoModal.isOpen, coachModal.isOpen]);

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
      const { buildAndPrintCalendar } = await import("@/utils/calendar-print");
      await buildAndPrintCalendar(printWin, "calendar-printable", year, month);
      toast.success("인쇄 창이 열렸습니다.", { id: toastId });
    } catch (e) {
      console.error(e);
      toast.error("오류가 발생했습니다.", { id: toastId });
      printWin.close();
    }
  }, [year, month]);

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
    {/* md+에서 현황 패널이 달력 오른쪽에 도킹되도록 가로 flex로 감싼다 */}
    <div className="flex h-full min-h-0 bg-background">
    <div className="calendar-root flex flex-col h-full flex-1 min-w-0 bg-background">
      {/* Toolbar */}
      <div className="no-print flex items-center justify-between px-4 py-3 bg-card border-b border-border flex-wrap gap-3">
        {/* Left: Navigation */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-secondary rounded-lg p-0.5">
            <Button variant="ghost" size="icon" onClick={prevMonth} className="hover:bg-card">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
            <h2 className="text-base font-semibold w-28 text-center text-foreground">
              {year}년 {month}월
            </h2>
            <Button variant="ghost" size="icon" onClick={nextMonth} className="hover:bg-card">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={goToday}>오늘</Button>
          <div className="flex items-center bg-secondary rounded-lg p-0.5">
            <button
              onClick={() => changeView("month")}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                view === "month" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              월
            </button>
            <button
              onClick={() => changeView("agenda")}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                view === "agenda" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              목록
            </button>
            {!isWorkerOnly && (
              <button
                onClick={() => changeView("matrix")}
                title="행=사람, 열=날짜의 엑셀식 표로 봅니다"
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                  view === "matrix" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                표
              </button>
            )}
          </div>
          <div className="h-6 w-px bg-border mx-1" />
          {canWrite && (
            <Button variant="primary" size="sm" onClick={handleAddSchedule}>
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              근무 추가
            </Button>
          )}
          {canWrite && undoStack.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleUndo}
              disabled={undoing}
              title="이번 세션에 수정한 근무·할일을 한 단계씩 이전 상태로 되돌립니다 (Ctrl+Z)"
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a5 5 0 010 10h-3M3 10l4-4M3 10l4 4" />
              </svg>
              실행 취소 ({undoStack.length})
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button variant="secondary" size="sm" onClick={() => setShowPatternPanel(true)}>
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
              </svg>
              패턴
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button
              variant="secondary"
              size="sm"
              title="지난달 근무를 같은 주차·요일로 이번 달에 복사합니다"
              onClick={() => {
                if (selectedClientIds.length === 0) {
                  toast.error("대상자를 먼저 선택해주세요.");
                  return;
                }
                setShowMonthCopyPanel(true);
              }}
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              지난달 복사
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button
              variant="secondary"
              size="sm"
              title="현재 근무표를 바우처(활동지원 시간·장기요양 금액)와 대조해 부족·잔여를 계산하고, 과거 조정 이력대로 근무 추가/축소를 제안합니다"
              onClick={() => setShowVoucherFillPanel(true)}
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m-6 4h6m-6 4h4M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z" />
              </svg>
              바우처 제안
            </Button>
          )}
          {view === "month" && canWrite && (
            <Button
              variant="secondary"
              size="sm"
              title="엑셀에서 만든 근무표 CSV를 한 번에 등록합니다"
              onClick={() => setShowImportPanel(true)}
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 16V4m0 0L8 8m4-4l4 4M4 20h16" />
              </svg>
              가져오기
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSummaryPanelOpen(!showSummaryPanel)}
            aria-pressed={showSummaryPanel}
            title="대상자별 바우처·한도 현황을 오른쪽에 표시합니다"
            className={showSummaryPanel ? "text-primary" : ""}
          >
            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            현황
          </Button>
          {view === "month" && (
            <Button variant="secondary" size="sm" onClick={handlePrintExport}>
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              인쇄
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={handleCsvExport} title="현재 화면의 근무를 엑셀에서 열 수 있는 CSV 파일로 저장합니다">
            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16" />
            </svg>
            엑셀 저장
          </Button>
          {view === "month" && canWriteSelectedClient && (
            <Button
              variant={copyToggle ? "primary" : "secondary"}
              size="sm"
              onClick={() => setCopyToggle((v) => !v)}
              aria-pressed={copyToggle}
              title="켜고 근무 카드를 다른 날짜로 끌면 복사됩니다 (터치 지원)"
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
              </svg>
              복사 모드{copyToggle ? " 켜짐" : ""}
            </Button>
          )}
          {view === "month" && canWriteSelectedClient && (
            <Button variant="ghost" size="sm" onClick={handleMonthDelete} className="text-destructive hover:text-destructive hover:bg-destructive/10">
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              이달 삭제
            </Button>
          )}
        </div>

        {/* Right: Filters */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* 대상자 필터 — 검색해서 체크(다중 선택) */}
          {!isWorkerOnly && (
            <MultiSelectFilter
              label="대상자"
              items={clients}
              selectedIds={filterClients}
              onChange={setFilterClients}
              placeholder="대상자 검색"
              className="w-40"
              openSignal={clientFilterOpenSignal}
            />
          )}
          {/* 지원인력 필터 — 검색해서 체크(다중 선택) */}
          {canReadAllClients(user) && (
            <MultiSelectFilter
              label="지원인력"
              items={allWorkers}
              selectedIds={filterWorkers}
              onChange={setFilterWorkers}
              placeholder="지원인력 검색"
              className="w-40"
            />
          )}

          {/* Layer toggles */}
          <div className="flex items-center gap-2 pl-2 border-l border-border">
            <label className="flex items-center gap-1.5 text-xs cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
              <input type="checkbox" checked={layers.schedule} onChange={(e) => setLayers((l) => ({ ...l, schedule: e.target.checked }))} className="w-3.5 h-3.5 rounded accent-primary" />
              <span className="w-2 h-2 rounded-full bg-primary" />
              근무
            </label>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
              <input type="checkbox" checked={layers.todo} onChange={(e) => setLayers((l) => ({ ...l, todo: e.target.checked }))} className="w-3.5 h-3.5 rounded accent-amber-500" />
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              할 일
            </label>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
              <input type="checkbox" checked={layers.coach} onChange={(e) => setLayers((l) => ({ ...l, coach: e.target.checked }))} className="w-3.5 h-3.5 rounded accent-purple-600" />
              <span className="w-2 h-2 rounded-full bg-purple-500" />
              주거코치
            </label>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={toggleLegend}
            className={showLegend ? "text-primary" : "text-muted-foreground"}
          >
            범례
          </Button>
          {!isWorkerOnly && (
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleColorBy}
              aria-pressed={colorBy === "worker"}
              title="근무 카드를 지원인력별 색으로 표시"
              className={colorBy === "worker" ? "text-primary" : "text-muted-foreground"}
            >
              인력색
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowGlossary(true)}
            className="text-muted-foreground"
          >
            <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            도움말
          </Button>
        </div>
      </div>

      {/* 내 담당 대상자 이름 버튼 — 검색 없이 담당 대상자를 바로 켜고 끈다(다중 선택) */}
      {showMyClientsButtons && (
        <div className="no-print flex items-center gap-2 px-4 py-2 bg-primary/5 border-b border-border overflow-x-auto custom-scrollbar">
          <span className="shrink-0 flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <svg className="w-4 h-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4 4 4 0 004 4z" />
            </svg>
            내 담당
          </span>
          {myClients.map((c) => {
            const active = filterClients.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleClientFilter(c.id)}
                aria-pressed={active}
                className={`shrink-0 h-8 px-3 rounded-full border text-xs font-medium transition-colors ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted"
                }`}
              >
                {c.name}
              </button>
            );
          })}
          {myClients.some((c) => filterClients.includes(c.id)) && (
            <button
              type="button"
              onClick={() => setFilterClients([])}
              className="shrink-0 h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              전체 해제
            </button>
          )}
        </div>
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

      {/* 아젠다(목록) 뷰 — 인쇄/패턴/일괄작업은 월 뷰 전용 */}
      {view === "agenda" && (
        <div className="flex-1 overflow-auto bg-background custom-scrollbar">
          <AgendaView
            year={year}
            month={month}
            monthPrefix={monthPrefix}
            isLoading={!schedulesLoaded}
            schedules={filteredSchedules}
            todos={visibleTodos}
            coachShifts={filteredCoachShifts}
            holidaySet={holidaySet}
            layers={layers}
            isWorkerOnly={isWorkerOnly}
            nameMode={scheduleNameMode}
            workerColors={workerColorsForCards}
            adjustedScheduleIds={adjustedScheduleIds}
            readOnly={!canWriteSelectedClient}
            onScheduleClick={openEditSchedule}
            onTodoClick={openEditTodo}
            onTodoToggle={handleTodoToggle}
            onCoachShiftClick={openEditCoach}
          />
        </div>
      )}

      {/* 매트릭스(표) 뷰 — 행=사람, 열=날짜 (엑셀 근무표 배치) */}
      {view === "matrix" && (
        <div className="flex-1 overflow-auto bg-background custom-scrollbar">
          <MatrixView
            year={year}
            month={month}
            schedules={filteredSchedules.filter((s) => s.date.startsWith(monthPrefix))}
            holidaySet={holidaySet}
            readOnly={!canWriteSelectedClient}
            isLoading={!schedulesLoaded}
            workerColors={workerColorsForCards}
            adjustedScheduleIds={adjustedScheduleIds}
            onScheduleClick={openEditSchedule}
          />
        </div>
      )}

      {/* Printable area: scroll 컨테이너를 이 레벨로 올려서 calendar-grid가 자유롭게 확장 */}
      {view === "month" && (
      <div id="calendar-printable" className="flex-1 overflow-auto bg-background custom-scrollbar">

      {/* 인쇄 전용 제목 (화면에서는 숨김, data-pdf-show로 PDF 캡처 시 표시) */}
      <div className="hidden print:block text-center font-bold text-lg py-3 border-b" data-pdf-show="true">
        {year}년 {month}월 근무표
      </div>

      {/* Day-of-week header — sticky: 스크롤해도 요일명 고정 */}
      <div className="calendar-header-row grid grid-cols-7 bg-muted/50 border-b border-border sticky top-0 z-10">
        {DAYS.map((d, i) => (
          <div
            key={d}
            className={`text-center text-xs font-semibold py-2.5 ${i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-muted-foreground"}`}
          >
            {d}
          </div>
        ))}
      </div>

      {/* Calendar grid — 높이 제약 없음: 내용에 따라 자유롭게 확장 */}
      <div className="calendar-grid border-l border-border">
        {filterClients.length === 0 && !isWorkerOnly && !hasCenterWideTodosInMonth(authFilteredTodos, monthPrefix) && (
          <div className="col-span-7 flex flex-col items-center justify-center py-20 px-4 text-center text-muted-foreground">
            <svg className="w-16 h-16 mb-4 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <p className="text-base font-semibold text-foreground">먼저 대상자를 선택하세요</p>
            <p className="text-sm mt-1 mb-5 text-muted-foreground">대상자를 선택하면 근무표가 표시되고 근무를 추가할 수 있습니다.</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button variant="primary" size="lg" onClick={() => setClientFilterOpenSignal((n) => n + 1)}>
                <svg className="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
                </svg>
                대상자 선택하기
              </Button>
              {clients.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterClients(clients.map((c) => c.id))}
                  className="min-h-[48px] px-6 rounded-lg border border-input bg-background text-base font-medium text-foreground hover:bg-muted transition"
                >
                  전체 대상자 표시
                </button>
              )}
            </div>
          </div>
        )}
        {Array.from({ length: 6 }, (_, weekIdx) => gridDates.slice(weekIdx * 7, weekIdx * 7 + 7)).map((weekDates, weekIdx) => (
          <div key={weekIdx} className="calendar-week-row">
            {weekDates.map((d) => {
              const dateStr = format(d, "yyyy-MM-dd");
              return (
                <CalendarCell
                  key={dateStr}
                  date={dateStr}
                  dayNumber={d.getDate()}
                  isCurrentMonth={isSameMonth(d, currentDate)}
                  isToday={dateFnsIsToday(d)}
                  isHoliday={holidaySet.has(dateStr)}
                  schedules={getDateBucket(schedulesByDate, dateStr)}
                  todos={getDateBucket(todosByDate, dateStr)}
                  coachShifts={getDateBucket(coachShiftsByDate, dateStr)}
                  layers={layers}
                  scheduleNameMode={scheduleNameMode}
                  workerColors={workerColorsForCards}
                  adjustedScheduleIds={adjustedScheduleIds}
                  todoColorByClient={todoColorByClient}
                  readOnly={!canWriteSelectedClient || !isSameMonth(d, currentDate)}
                  onDateClick={handleDateClick}
                  onScheduleClick={openEditSchedule}
                  onTodoClick={openEditTodo}
                  onTodoToggle={handleTodoToggle}
                  onCoachShiftClick={openEditCoach}
                />
              );
            })}
          </div>
        ))}
      </div>
      </div>
      )}{/* /calendar-printable */}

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
            onClose={() => setScheduleModal((s) => ({ ...s, isOpen: false }))}
            onEdited={(before) => pushUndo({ kind: "schedule", before })}
          />
          <TodoModal
            state={todoModal}
            clients={clients}
            onClose={() => setTodoModal((s) => ({ ...s, isOpen: false }))}
            onEdited={(before) => pushUndo({ kind: "todo", before })}
          />
          <HouseCoachModal
            state={coachModal}
            coaches={coaches}
            config={coachConfig}
            onClose={() => setCoachModal((s) => ({ ...s, isOpen: false }))}
          />
        </>
      )}

      <DragOverlay dropAnimation={null}>
        {activeDrag && (
          <div className="relative opacity-90 pointer-events-none">
            {activeDrag.type === "schedule" && (
              <ScheduleCard schedule={activeDrag.item as Schedule} onClick={() => {}} nameMode={scheduleNameMode} workerColors={workerColorsForCards} />
            )}
            {activeDrag.type === "todo" && (
              <TodoCard todo={activeDrag.item as Todo} onClick={() => {}} onToggle={() => {}} colorByClient={todoColorByClient} />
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
      {showSummaryPanel && (
        <>
          {/* backdrop은 모바일 오버레이 전용 — md+는 도킹이라 달력 조작을 막지 않는다 */}
          <div className="no-print fixed inset-0 bg-black/20 z-30 md:hidden" onClick={() => setSummaryPanelOpen(false)} />
          <SummaryPanel
            /* 월말 익일 근무의 자정 분할 귀속을 위해 ±1일 포함 구독 전체를 전달 —
               월 귀속(시작일/이월분) 판정은 패널이 처리한다 */
            schedules={schedules}
            clients={clients}
            year={year}
            month={month}
            historicalSchedules={historicalSchedules}
            holidays={holidays}
            onClose={() => setSummaryPanelOpen(false)}
          />
        </>
      )}
    </div>{/* /가로 flex (달력 + 도킹 현황) */}
      {showImportPanel && user && canWrite && (
        <>
          <div className="no-print fixed inset-0 bg-black/20 z-30" onClick={() => setShowImportPanel(false)} />
          <ScheduleImportPanel
            /* staff는 담당 대상자만 등록 가능 — 미담당 이름은 파서가 "찾을 수 없음"으로 표시 */
            clients={hasRole(user, "admin") ? clients : clients.filter((c) => c.assignedStaffIds?.includes(user.uid))}
            workers={workers}
            holidaySet={holidaySet}
            userUid={user.uid}
            onClose={() => setShowImportPanel(false)}
          />
        </>
      )}

      {showMonthCopyPanel && user && canWriteSelectedClient && (
        <>
          <div className="no-print fixed inset-0 bg-black/20 z-30" onClick={() => setShowMonthCopyPanel(false)} />
          <MonthCopyPanel
            year={year}
            month={month}
            holidaySet={holidaySet}
            clients={clients}
            selectedClientIds={selectedClientIds}
            filterWorkers={filterWorkers}
            onClose={() => setShowMonthCopyPanel(false)}
          />
        </>
      )}

      {showVoucherFillPanel && user && canWriteSelectedClient && (
        <>
          <div className="no-print fixed inset-0 bg-black/20 z-30" onClick={() => setShowVoucherFillPanel(false)} />
          <VoucherAutoFillPanel
            year={year}
            month={month}
            holidaySet={holidaySet}
            holidays={holidays}
            clients={clients}
            selectedClientIds={selectedClientIds}
            currentSchedules={schedules}
            historicalSchedules={historicalSchedules}
            patterns={activePatterns}
            onClose={() => setShowVoucherFillPanel(false)}
          />
        </>
      )}

      {showPatternPanel && user && canWriteSelectedClient && (
        <>
          <div className="no-print fixed inset-0 bg-black/20 z-30" onClick={() => setShowPatternPanel(false)} />
          <PatternApplyPanel
            patterns={activePatterns}
            holidaySet={holidaySet}
            year={year}
            month={month}
            existingSchedules={schedules}
            clients={clients}
            userUid={user.uid}
            onClose={() => setShowPatternPanel(false)}
            selectedClientIds={selectedClientIds}
          />
        </>
      )}
    </DndContext>
  );
}
