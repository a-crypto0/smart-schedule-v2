// src/components/calendar/UnifiedCalendar.tsx
"use client";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { format, startOfMonth, startOfWeek, addDays, isSameMonth, isToday as dateFnsIsToday, endOfMonth, parseISO, isValid } from "date-fns";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors,
  type DragStartEvent, type DragEndEvent,
} from "@dnd-kit/core";
import { CalendarCell } from "./CalendarCell";
import { DateActionMenu } from "./DateActionMenu";
import { ScheduleModal } from "@/components/modals/ScheduleModal";
import { TodoModal } from "@/components/modals/TodoModal";
import { HouseCoachModal } from "@/components/modals/HouseCoachModal";
import { ScheduleCard } from "./cards/ScheduleCard";
import { TodoCard } from "./cards/TodoCard";
import { HouseCoachCard } from "./cards/HouseCoachCard";
import { Button } from "@/components/ui/Button";
import { subscribeSchedulesByMonthForUser, saveSchedule, fetchSchedulesByDateRangeForUser, fetchSchedulesForMutationDate, fetchSchedulesForYearValidation, deleteSchedulesBatch } from "@/services/schedule.service";
import { subscribeTodosByMonthForUser, toggleTodoDone, saveTodo, deleteTodosBatch } from "@/services/todo.service";
import { subscribeHouseCoachShiftsByMonth, saveHouseCoachShift } from "@/services/house-coach.service";
import { subscribeClientsForUser, subscribeWorkers } from "@/services/settings.service";
import { subscribeHolidaysByYear, buildHolidaySet } from "@/services/holiday.service";
import { subscribeActivePatterns } from "@/services/pattern.service";
import { PatternApplyPanel } from "./PatternApplyPanel";
import { SummaryPanel } from "./SummaryPanel";
import { useAuth } from "@/lib/auth-context";
import { getAssignedClients, getVisibleClientScope, historicalCacheKey, isAssignedToClient, isTimeOverlap } from "@/utils/permissions";
import { canEditScheduling, canReadAllClients, hasAnyRole, hasRole, isWorkerOnlyUser } from "@/utils/roles";
import { checkWorkerOverlap, checkClientOverlap } from "@/utils/overlap";
import { calcWork, getDailyLimitHours, isDailyLimitHard } from "@/utils/workCalculation";
import { calcCareCoachAnnualStats } from "@/utils/carryover";
import { bucketItemsByDate, getDateBucket } from "@/utils/calendarBuckets";
import { filterTodosForClientSelection, hasCenterWideTodosInMonth } from "@/utils/todoFilters";
import { getScheduleNameMode } from "@/utils/scheduleDisplay";
import { ServiceLegend } from "./ServiceLegend";
import { AgendaView } from "./AgendaView";
import { ClientSearchBox } from "@/components/ui/ClientSearchBox";
import { SERVICES } from "@/constants";
import toast from "react-hot-toast";
import type {
  Schedule, Todo, HouseCoachShift, Client, Worker, Holiday, Pattern,
  CalendarLayers, ScheduleModalState, TodoModalState, CoachModalState,
} from "@/types";

type ActiveDrag =
  | { type: "schedule"; item: Schedule }
  | { type: "todo"; item: Todo }
  | { type: "coach"; item: HouseCoachShift };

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
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [coachShifts, setCoachShifts] = useState<HouseCoachShift[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [layers, setLayers] = useState<CalendarLayers>({ schedule: true, todo: true, coach: true });
  const [showLegend, setShowLegend] = useState(false);
  // 대상자 칩이 많을 때 기본 축소(선택 + 일부만 노출)
  const [expandClients, setExpandClients] = useState(false);
  const [view, setView] = useState<"month" | "agenda">("month");
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [activePatterns, setActivePatterns] = useState<Pattern[]>([]);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [isCopyMode, setIsCopyMode] = useState(false);
  const [showPatternPanel, setShowPatternPanel] = useState(false);
  const [showSummaryPanel, setShowSummaryPanel] = useState(false);
  const [historicalSchedules, setHistoricalSchedules] = useState<Schedule[]>([]);
  const [historicalLoadedFor, setHistoricalLoadedFor] = useState<string>("");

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
  const [filterWorker, setFilterWorker] = useState<string>("");
  const [filterClients, setFilterClients] = useState<string[]>(initialClients);
  const [filterClientDropdown, setFilterClientDropdown] = useState<string>("");
  const savedFilterClientsRef = useRef<string[]>([]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth() + 1;
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;
  const selectedClientIds = useMemo(
    () => filterClientDropdown ? [filterClientDropdown] : filterClients,
    [filterClientDropdown, filterClients],
  );
  const visibleClientScope = useMemo(
    () => user ? getVisibleClientScope(user, clients, selectedClientIds) : [],
    [user, clients, selectedClientIds],
  );
  const canWrite = canEditScheduling(user);
  const canViewCenterWideTodos = canReadAllClients(user);
  // 전체 조회 권한이 없는 순수 지원인력 (본인 근무만 표시)
  const isWorkerOnly = isWorkerOnlyUser(user);
  const canWriteSelectedClient = !!canWrite && (
    hasRole(user, "admin")
    || (selectedClientIds.length > 0 && selectedClientIds.every((id) => isAssignedToClient(user, id, clients)))
  );

  // 범례 표시 상태 복원 (hydration mismatch 방지를 위해 mount 후 적용)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarLegendOpen");
      setShowLegend(saved === null ? true : saved === "1");
    } catch {
      setShowLegend(true);
    }
  }, []);

  const toggleLegend = () => {
    setShowLegend((v) => {
      const next = !v;
      try { localStorage.setItem("calendarLegendOpen", next ? "1" : "0"); } catch { /* storage 불가 환경 무시 */ }
      return next;
    });
  };

  // 뷰 모드 복원: 저장값 우선, 없으면 worker 또는 모바일 폭에서 목록 뷰 기본
  useEffect(() => {
    try {
      const saved = localStorage.getItem("calendarViewMode");
      if (saved === "agenda" || saved === "month") {
        setView(saved);
        return;
      }
    } catch { /* storage 불가 환경 무시 */ }
    if (isWorkerOnly || window.matchMedia("(max-width: 767px)").matches) {
      setView("agenda");
    }
  }, [isWorkerOnly]);

  const changeView = (next: "month" | "agenda") => {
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

  useEffect(() => {
    setSchedulesLoaded(false);
    const unsubs = [
      subscribeSchedulesByMonthForUser(year, month, user, visibleClientScope, (s) => {
        setSchedules(s);
        setSchedulesLoaded(true);
      }),
      subscribeTodosByMonthForUser(year, month, user, visibleClientScope, setTodos),
    ];
    if (canReadAllClients(user)) {
      unsubs.push(subscribeHouseCoachShiftsByMonth(year, month, setCoachShifts));
    } else {
      setCoachShifts([]);
    }
    return () => unsubs.forEach((u) => u());
  }, [year, month, user, visibleClientScope]);

  useEffect(() => {
    return subscribeClientsForUser(user, setClients);
  }, [user]);

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    if (canReadAllClients(user)) {
      unsubs.push(
        subscribeWorkers((all) => {
          setWorkers(all.filter((w) => hasRole(w, "worker")));
          setCoaches(all.filter((w) => hasRole(w, "coach")));
        }),
      );
    } else {
      setWorkers([]);
      setCoaches([]);
    }
    if (hasAnyRole(user, ["admin", "staff"])) {
      const assignedClientIds = hasRole(user, "admin")
        ? undefined
        : getAssignedClients(user, clients).map((client) => client.id);
      unsubs.push(subscribeActivePatterns(
        setActivePatterns,
        assignedClientIds ? { role: "staff", assignedClients: assignedClientIds } : undefined,
      ));
    } else {
      setActivePatterns([]);
    }
    return () => unsubs.forEach((u) => u());
  }, [user, clients]);

  useEffect(() => {
    return subscribeHolidaysByYear(year, setHolidays);
  }, [year]);

  const holidaySet = useMemo(() => buildHolidaySet(holidays), [holidays]);

  useEffect(() => {
    setHistoricalSchedules([]);
    setHistoricalLoadedFor("");
  }, [user?.uid, user?.role]);

  // 이월 계산용 연초~전월 데이터 — 월 변경 시 일회성 로드 (세션 내 캐시)
  useEffect(() => {
    if (!user) {
      setHistoricalSchedules([]);
      return;
    }
    // 이월 데이터 시작일: 기본 연초.
    // 단, 활동지원 이월 사이클이 전년도에 시작한 대상자가 있으면(이번달 < 시작월)
    // 그 시점까지 포함해 연도 경계 이월을 정확히 계산한다.
    let historyStart = `${year}-01-01`;
    for (const c of clients) {
      const sm = c.활동지원CarryoverStartMonth ?? 1;
      if (month < sm) {
        const candidate = `${year - 1}-${String(sm).padStart(2, "0")}-01`;
        if (candidate < historyStart) historyStart = candidate;
      }
    }
    const needsCrossYearHistory = historyStart < `${year}-01-01`;

    const key = historicalCacheKey(user, year, month, visibleClientScope)
      + (needsCrossYearHistory ? `-cy${historyStart}` : "");
    if (historicalLoadedFor === key) return;
    if (month === 1 && !needsCrossYearHistory) {
      setHistoricalSchedules([]);
      setHistoricalLoadedFor(key);
      return;
    }
    const cached = sessionStorage.getItem(key);
    if (cached) {
      try {
        setHistoricalSchedules(JSON.parse(cached) as Schedule[]);
        setHistoricalLoadedFor(key);
        return;
      } catch {
        sessionStorage.removeItem(key);
      }
    }
    const endMonth = month - 1;
    const endDate = format(endOfMonth(new Date(year, endMonth - 1)), "yyyy-MM-dd");
    fetchSchedulesByDateRangeForUser(historyStart, endDate, user, visibleClientScope)
      .then((data) => {
        try { sessionStorage.setItem(key, JSON.stringify(data)); } catch { /* quota */ }
        setHistoricalSchedules(data);
        setHistoricalLoadedFor(key);
      })
      .catch(() => {
        setHistoricalSchedules([]);
        setHistoricalLoadedFor(key);
      });
  }, [year, month, historicalLoadedFor, user, visibleClientScope, clients]);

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
        .filter((s) => !filterWorker || s.workerId === filterWorker)
        .filter((s) => selectedClientIds.includes(s.clientId));
    },
    [authFilteredSchedules, filterWorker, selectedClientIds, isWorkerOnly]
  );
  const filteredCoachShifts = useMemo(
    () => coachShifts.filter((s) => !filterWorker || s.coachId === filterWorker),
    [coachShifts, filterWorker]
  );

  const schedulesByDate = useMemo(
    () => bucketItemsByDate(filteredSchedules, (a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredSchedules],
  );

  // 카드 이름 표시 모드: worker 본인 화면 → 대상자명, 대상자 1명 → 인력명, 복수/전체 → 둘 다
  const scheduleNameMode = useMemo(
    () => getScheduleNameMode(isWorkerOnly, selectedClientIds.length),
    [isWorkerOnly, selectedClientIds],
  );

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

  const assignedClients = useMemo(
    () => getAssignedClients(user, clients),
    [user, clients]
  );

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

    const copy = isCopyMode;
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
        let hasWarning = false;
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
            hasWarning = true;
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

        const scheduleData = rest as Omit<Schedule, "id" | "createdAt" | "updatedAt">;
        const { bonusHours: _bonusHours, hasWarning: _hasWarning, ...baseSchedule } = scheduleData;
        void _bonusHours;
        void _hasWarning;
        await saveSchedule({
          ...baseSchedule,
          date: targetDate,
          hours: calc.effectiveHours,
          ...(calc.bonusHours > 0 && { bonusHours: calc.bonusHours }),
          ...(hasWarning && { hasWarning: true }),
          updatedBy: user.uid,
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
  }, [user, canWriteSelectedClient, isCopyMode, holidaySet, clients, year]);

  const handleDateClick = useCallback(
    (date: string, x: number, y: number) => {
      if (canWriteSelectedClient) setActionMenu({ date, x, y });
    },
    [canWriteSelectedClient],
  );

  const openCreateSchedule = (date: string) =>
    setScheduleModal({ isOpen: true, mode: "create", date, data: null });
  const openEditSchedule = (s: Schedule) =>
    setScheduleModal({ isOpen: true, mode: "edit", date: s.date, data: s });
  const openCreateTodo = (date: string) =>
    setTodoModal({ isOpen: true, mode: "create", date, data: null });
  const openEditTodo = (t: Todo) =>
    setTodoModal({ isOpen: true, mode: "edit", date: t.date, data: t });
  const openCreateCoach = (date: string) =>
    setCoachModal({ isOpen: true, mode: "create", date, data: null });
  const openEditCoach = (s: HouseCoachShift) =>
    setCoachModal({ isOpen: true, mode: "edit", date: s.date, data: s });

  const handleActionSelect = (type: "schedule" | "todo" | "coach") => {
    if (!actionMenu) return;
    if (type === "schedule") openCreateSchedule(actionMenu.date);
    else if (type === "todo") openCreateTodo(actionMenu.date);
    else openCreateCoach(actionMenu.date);
  };

  const handleTodoToggle = async (id: string, isDone: boolean) => {
    if (!canWriteSelectedClient) return;
    try { await toggleTodoDone(id, isDone); }
    catch { toast.error("변경 중 오류가 발생했습니다."); }
  };

  // 입주자명 검색/드롭다운 공용 선택 핸들러: 단일 대상자 필터로 전환, 빈 값이면 칩 선택 복원
  const selectClientFilter = useCallback((clientId: string) => {
    if (clientId) {
      savedFilterClientsRef.current = filterClients;
      setFilterClientDropdown(clientId);
      setFilterClients([]);
    } else {
      setFilterClientDropdown("");
      setFilterClients(savedFilterClientsRef.current);
    }
  }, [filterClients]);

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
      .filter((s) => !filterWorker || s.workerId === filterWorker);
    const targetTodos = filterWorker
      ? []
      : todos.filter((t) => t.clientId != null && selectedClientIds.includes(t.clientId));

    const filterLabel =
      filterClientDropdown
        ? `대상자 "${clients.find((c) => c.id === filterClientDropdown)?.name ?? filterClientDropdown}"`
        : filterClients.length === 1
        ? `대상자 "${clients.find((c) => c.id === filterClients[0])?.name ?? filterClients[0]}"`
        : filterClients.length > 1
        ? `대상자 ${filterClients.length}명`
        : filterWorker
        ? `지원인력 "${allWorkers.find((w) => w.id === filterWorker)?.name ?? filterWorker}"`
        : "전체";

    const msg = `${year}년 ${month}월 [${filterLabel}] 데이터를 삭제합니다.\n근무 ${targetSchedules.length}건${targetTodos.length > 0 ? ` · 일정 ${targetTodos.length}건` : ""}`;
    if (!window.confirm(msg)) return;

    try {
      await Promise.all([
        deleteSchedulesBatch(targetSchedules.map((s) => s.id)),
        deleteTodosBatch(targetTodos.map((t) => t.id)),
      ]);
      toast.success("삭제 완료");
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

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
    <div className="calendar-root flex flex-col h-full">
      {/* Toolbar */}
      <div className="no-print flex items-center justify-between px-4 py-3 bg-white/60 backdrop-blur-md border-b border-white/60 flex-wrap gap-3">
        {/* Left: Navigation */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-white/60 border border-white/60 rounded-xl p-0.5">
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
          <div className="flex items-center bg-white/60 border border-white/60 rounded-xl p-0.5">
            <button
              onClick={() => changeView("month")}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                view === "month" ? "bg-white text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              월
            </button>
            <button
              onClick={() => changeView("agenda")}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                view === "agenda" ? "bg-white text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              목록
            </button>
          </div>
          <div className="h-6 w-px bg-border mx-1" />
          {view === "month" && canWriteSelectedClient && (
            <Button variant="secondary" size="sm" onClick={() => setShowPatternPanel(true)}>
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
              </svg>
              패턴
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setShowSummaryPanel(true)}>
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
        <div className="flex items-center gap-3 flex-wrap">
          {/* Client chips */}
          {!isWorkerOnly && assignedClients.length > 0 && !filterClientDropdown && (() => {
            const COLLAPSE = 6;
            const selectedChips = assignedClients.filter((c) => filterClients.includes(c.id));
            const unselected = assignedClients.filter((c) => !filterClients.includes(c.id));
            const collapsed = !expandClients && unselected.length > COLLAPSE;
            const shownUnselected = collapsed ? unselected.slice(0, COLLAPSE) : unselected;
            const hiddenCount = unselected.length - shownUnselected.length;
            const renderChip = (c: Client) => {
              const selected = filterClients.includes(c.id);
              return (
                <button
                  key={c.id}
                  onClick={() =>
                    setFilterClients((prev) =>
                      selected ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                    )
                  }
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all duration-150 ${
                    selected
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-white/60 text-muted-foreground border-white/60 hover:border-primary/50 hover:text-foreground"
                  }`}
                >
                  {c.name}
                </button>
              );
            };
            return (
              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedChips.map(renderChip)}
                {shownUnselected.map(renderChip)}
                {unselected.length > COLLAPSE && (
                  <button
                    onClick={() => setExpandClients((v) => !v)}
                    className="px-3 py-1.5 rounded-full text-xs font-medium border border-white/60 bg-white/40 text-primary hover:bg-white/70 transition-colors"
                  >
                    {expandClients ? "접기" : `+${hiddenCount}명`}
                  </button>
                )}
                {filterClients.length > 0 && (
                  <button
                    onClick={() => setFilterClients([])}
                    className="px-2.5 py-1.5 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    초기화
                  </button>
                )}
              </div>
            );
          })()}

          {/* 입주자명 검색 (단일 대상자 필터) */}
          {canEditScheduling(user) && (
            <ClientSearchBox
              clients={clients}
              selectedId={filterClientDropdown}
              onSelect={selectClientFilter}
              placeholder="입주자명 검색"
              className="w-44"
            />
          )}
          {canReadAllClients(user) && (
            <select
              value={filterWorker}
              onChange={(e) => setFilterWorker(e.target.value)} 
              className="h-8 border border-white/60 rounded-lg px-2.5 text-xs bg-white/70 backdrop-blur-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="">전체 인력</option>
              {allWorkers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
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
              일정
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
        </div>
      </div>

      {showLegend && (
        <ServiceLegend
          services={legendServices}
          showTodo={layers.todo}
          showCoach={layers.coach && filteredCoachShifts.length > 0}
        />
      )}

      {/* 아젠다(목록) 뷰 — 인쇄/패턴/일괄작업은 월 뷰 전용 */}
      {view === "agenda" && (
        <div className="flex-1 overflow-auto bg-transparent custom-scrollbar">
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
            readOnly={!canWriteSelectedClient}
            onScheduleClick={openEditSchedule}
            onTodoClick={openEditTodo}
            onTodoToggle={handleTodoToggle}
            onCoachShiftClick={openEditCoach}
          />
        </div>
      )}

      {/* Printable area: scroll 컨테이너를 이 레벨로 올려서 calendar-grid가 자유롭게 확장 */}
      {view === "month" && (
      <div id="calendar-printable" className="flex-1 overflow-auto bg-transparent custom-scrollbar">

      {/* 인쇄 전용 제목 (화면에서는 숨김, data-pdf-show로 PDF 캡처 시 표시) */}
      <div className="hidden print:block text-center font-bold text-lg py-3 border-b" data-pdf-show="true">
        {year}년 {month}월 근무표
      </div>

      {/* Day-of-week header — sticky: 스크롤해도 요일명 고정 */}
      <div className="calendar-header-row grid grid-cols-7 bg-white/50 backdrop-blur-md border-b border-white/60 sticky top-0 z-10">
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
        {!filterClientDropdown && filterClients.length === 0 && !isWorkerOnly && !hasCenterWideTodosInMonth(authFilteredTodos, monthPrefix) && (
          <div className="col-span-7 flex flex-col items-center justify-center py-20 text-muted-foreground">
            <svg className="w-16 h-16 mb-4 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <p className="text-sm font-medium">대상자를 선택하면 근무표가 표시됩니다</p>
            <p className="text-xs mt-1 text-muted-foreground/70">상단의 대상자 버튼이나 드롭다운을 이용하세요</p>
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
          />
          <TodoModal
            state={todoModal}
            clients={clients}
            onClose={() => setTodoModal((s) => ({ ...s, isOpen: false }))}
          />
          <HouseCoachModal
            state={coachModal}
            coaches={coaches}
            onClose={() => setCoachModal((s) => ({ ...s, isOpen: false }))}
          />
        </>
      )}

      <DragOverlay dropAnimation={null}>
        {activeDrag && (
          <div className="relative opacity-90 pointer-events-none">
            {activeDrag.type === "schedule" && (
              <ScheduleCard schedule={activeDrag.item as Schedule} onClick={() => {}} nameMode={scheduleNameMode} />
            )}
            {activeDrag.type === "todo" && (
              <TodoCard todo={activeDrag.item as Todo} onClick={() => {}} onToggle={() => {}} />
            )}
            {activeDrag.type === "coach" && (
              <HouseCoachCard shift={activeDrag.item as HouseCoachShift} onClick={() => {}} />
            )}
            {isCopyMode && (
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
          <div className="no-print fixed inset-0 bg-black/20 z-30" onClick={() => setShowSummaryPanel(false)} />
          <SummaryPanel
            schedules={monthlySchedules}
            clients={clients}
            year={year}
            month={month}
            historicalSchedules={historicalSchedules}
            onClose={() => setShowSummaryPanel(false)}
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
