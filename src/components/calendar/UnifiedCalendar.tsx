// src/components/calendar/UnifiedCalendar.tsx
"use client";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { format, startOfMonth, startOfWeek, addDays, isSameMonth, isToday as dateFnsIsToday, endOfMonth } from "date-fns";
import {
  DndContext, DragOverlay, PointerSensor, useSensor, useSensors,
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
import { subscribeSchedulesByMonth, saveSchedule, fetchSchedulesByDateRange, deleteSchedulesBatch } from "@/services/schedule.service";
import { subscribeTodosByMonth, toggleTodoDone, saveTodo, deleteTodosBatch } from "@/services/todo.service";
import { subscribeHouseCoachShiftsByMonth, saveHouseCoachShift } from "@/services/house-coach.service";
import { subscribeClients, subscribeWorkers } from "@/services/settings.service";
import { subscribeHolidays, buildHolidaySet } from "@/services/holiday.service";
import { subscribeActivePatterns } from "@/services/pattern.service";
import { PatternApplyPanel } from "./PatternApplyPanel";
import { SummaryPanel } from "./SummaryPanel";
import { useAuth } from "@/lib/auth-context";
import { canViewClient, isAssignedToClient, isWorkerSchedule, isTimeOverlap, isReadOnlyClient, getAssignedClients } from "@/utils/permissions";
import toast from "react-hot-toast";
import type {
  Schedule, Todo, HouseCoachShift, Client, Worker, Holiday, Pattern,
  CalendarLayers, ScheduleModalState, TodoModalState, HouseCoachModalState,
} from "@/types";

type ActiveDrag =
  | { type: "schedule"; item: Schedule }
  | { type: "todo"; item: Todo }
  | { type: "houseCoach"; item: HouseCoachShift };

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

const EMPTY_SCHEDULES: Schedule[] = [];

export function UnifiedCalendar({ initialClients = [] }: { initialClients?: string[] }) {
  const { user } = useAuth();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [coachShifts, setCoachShifts] = useState<HouseCoachShift[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [layers, setLayers] = useState<CalendarLayers>({ schedule: true, todo: true, houseCoach: true });
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [activePatterns, setActivePatterns] = useState<Pattern[]>([]);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [isCopyMode, setIsCopyMode] = useState(false);
  const [showPatternPanel, setShowPatternPanel] = useState(false);
  const [showSummaryPanel, setShowSummaryPanel] = useState(false);
  const [historicalSchedules, setHistoricalSchedules] = useState<Schedule[]>([]);
  const [historicalLoadedFor, setHistoricalLoadedFor] = useState<string>("");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );
  const [scheduleModal, setScheduleModal] = useState<ScheduleModalState>({
    isOpen: false, mode: "create", date: null, data: null,
  });
  const [todoModal, setTodoModal] = useState<TodoModalState>({
    isOpen: false, mode: "create", date: null, data: null,
  });
  const [coachModal, setCoachModal] = useState<HouseCoachModalState>({
    isOpen: false, mode: "create", date: null, data: null,
  });
  const [actionMenu, setActionMenu] = useState<{ date: string; x: number; y: number } | null>(null);
  const [filterWorker, setFilterWorker] = useState<string>("");
  const [filterClients, setFilterClients] = useState<string[]>(initialClients);
  const [filterClientDropdown, setFilterClientDropdown] = useState<string>("");
  const savedFilterClientsRef = useRef<string[]>([]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth() + 1;

  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(true); };
    const up = (e: KeyboardEvent) => { if (e.key === "Control" || e.key === "Meta") setIsCopyMode(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  useEffect(() => {
    const unsubs = [
      subscribeSchedulesByMonth(year, month, setSchedules),
      subscribeTodosByMonth(year, month, setTodos),
      subscribeHouseCoachShiftsByMonth(year, month, setCoachShifts),
      subscribeClients(setClients),
      subscribeWorkers((all) => {
        setWorkers(all.filter((w) => w.role === "worker"));
        setCoaches(all.filter((w) => w.role === "houseCoach"));
      }),
      subscribeHolidays(setHolidays),
      subscribeActivePatterns(setActivePatterns),
    ];
    return () => unsubs.forEach((u) => u());
  }, [year, month]);

  const holidaySet = useMemo(() => buildHolidaySet(holidays), [holidays]);

  // 이월 계산용 연초~전월 데이터 — 월 변경 시 일회성 로드 (세션 내 캐시)
  useEffect(() => {
    const key = `historical-${year}-${month}`;
    if (historicalLoadedFor === key) return;
    if (month === 1) {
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
    fetchSchedulesByDateRange(`${year}-01-01`, endDate).then((data) => {
      try { sessionStorage.setItem(key, JSON.stringify(data)); } catch { /* quota */ }
      setHistoricalSchedules(data);
      setHistoricalLoadedFor(key);
    });
  }, [year, month, historicalLoadedFor]);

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
    () => user?.role === "worker" ? schedules.filter((s) => s.workerId === user.uid) : [],
    [schedules, user?.uid, user?.role]
  );

  // 권한 기반 필터링된 일정
  const authFilteredSchedules = useMemo(() => {
    if (!user) return [];
    if (user.role === "houseCoach" || user.role === "admin" || user.role === "staff") {
      return schedules; // 모든 일정 조회 가능
    }
    if (user.role === "worker") {
      return schedules.filter((s) => s.workerId === user.uid); // 자신의 근무 일정만
    }
    return [];
  }, [schedules, user]);

  // 권한 기반 필터링된 할일
  const authFilteredTodos = useMemo(() => {
    if (!user) return [];
    if (user.role === "houseCoach" || user.role === "admin" || user.role === "staff") {
      return todos; // 모든 할일 조회 가능
    }
    if (user.role === "worker") {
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
      const selectedClients = filterClientDropdown ? [filterClientDropdown] : filterClients;
      if (selectedClients.length === 0) return [];
      return authFilteredSchedules
        .filter((s) => !filterWorker || s.workerId === filterWorker)
        .filter((s) => selectedClients.includes(s.clientId));
    },
    [authFilteredSchedules, filterWorker, filterClients, filterClientDropdown]
  );
  const filteredCoachShifts = useMemo(
    () => coachShifts.filter((s) => !filterWorker || s.coachId === filterWorker),
    [coachShifts, filterWorker]
  );

  const getSchedulesForDate = useCallback(
    (dateStr: string) =>
      filteredSchedules.filter((s) => s.date === dateStr).sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredSchedules]
  );
  const getTodosForDate = useCallback(
    (dateStr: string) => {
      const selectedClients = filterClientDropdown ? [filterClientDropdown] : filterClients;
      if (selectedClients.length === 0) return [];
      return authFilteredTodos
        .filter((t) => t.date === dateStr)
        .filter(
          (t) =>
            t.clientId != null && selectedClients.includes(t.clientId)
        );
    },
    [authFilteredTodos, filterClients, filterClientDropdown]
  );
  const getCoachShiftsForDate = useCallback(
    (dateStr: string) =>
      filteredCoachShifts.filter((s) => s.date === dateStr).sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredCoachShifts]
  );

  const allWorkers = useMemo(() => [...workers, ...coaches], [workers, coaches]);

  const assignedClients = useMemo(
    () => getAssignedClients(user, clients),
    [user, clients]
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const data = event.active.data.current as { type: "schedule" | "todo" | "houseCoach"; item: Schedule | Todo | HouseCoachShift };
    setActiveDrag({ type: data.type, item: data.item } as ActiveDrag);
  }, []);

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over || !user) return;

    const drag = active.data.current as { type: string; item: Schedule & Todo & HouseCoachShift; sourceDate: string };
    const targetDate = (over.data.current as { date: string }).date;
    if (drag.sourceDate === targetDate) return;

    const copy = isCopyMode;
    const { id, createdAt, updatedAt, ...rest } = drag.item;

    try {
      if (drag.type === "schedule") {
        await saveSchedule({ ...(rest as Omit<Schedule, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      } else if (drag.type === "todo") {
        await saveTodo({ ...(rest as Omit<Todo, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      } else if (drag.type === "houseCoach") {
        await saveHouseCoachShift({ ...(rest as Omit<HouseCoachShift, "id" | "createdAt" | "updatedAt">), date: targetDate, updatedBy: user.uid }, copy ? undefined : id);
      }
      toast.success(copy ? "복사됐습니다." : "이동됐습니다.");
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  }, [user, isCopyMode]);

  const handleDateClick = useCallback(
    (date: string, x: number, y: number) => setActionMenu({ date, x, y }),
    []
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

  const handleActionSelect = (type: "schedule" | "todo" | "houseCoach") => {
    if (!actionMenu) return;
    if (type === "schedule") openCreateSchedule(actionMenu.date);
    else if (type === "todo") openCreateTodo(actionMenu.date);
    else openCreateCoach(actionMenu.date);
  };

  const handleTodoToggle = async (id: string, isDone: boolean) => {
    try { await toggleTodoDone(id, isDone); }
    catch { toast.error("변경 중 오류가 발생했습니다."); }
  };

  const prevMonth = () => setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  const nextMonth = () => setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
  const goToday = () => setCurrentDate(new Date());

  const handleMonthDelete = async () => {
    const selectedClients = filterClientDropdown ? [filterClientDropdown] : filterClients;
    if (selectedClients.length === 0) {
      toast.error("대상자를 선택해주세요.");
      return;
    }
    const targetSchedules = schedules
      .filter((s) => selectedClients.includes(s.clientId))
      .filter((s) => !filterWorker || s.workerId === filterWorker);
    const targetTodos = filterWorker
      ? []
      : todos.filter(
          (t) =>
            t.clientId != null && selectedClients.includes(t.clientId)
        );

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

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-3 bg-white border-b flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={prevMonth}>‹</Button>
          <h2 className="text-base font-semibold w-32 text-center">
            {year}년 {month}월
          </h2>
          <Button variant="ghost" size="sm" onClick={nextMonth}>›</Button>
          <Button variant="secondary" size="sm" onClick={goToday}>오늘</Button>
          <Button variant="secondary" size="sm" onClick={() => setShowPatternPanel(true)}>패턴</Button>
          <Button variant="secondary" size="sm" onClick={() => setShowSummaryPanel(true)}>현황</Button>
          <Button variant="secondary" size="sm" onClick={handleMonthDelete} className="text-red-600 hover:text-red-700">이달 삭제</Button>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {user?.role !== "worker" && assignedClients.length > 0 && !filterClientDropdown && (
            <div className="flex items-center gap-1 flex-wrap">
              {assignedClients.map((c) => {
                const selected = filterClients.includes(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() =>
                      setFilterClients((prev) =>
                        selected ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                      )
                    }
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                      selected
                        ? "bg-blue-600 text-white border-blue-600"
                        : "bg-white text-gray-500 border-gray-200 hover:border-gray-400"
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}
          {(user?.role === "admin" || user?.role === "staff") && (
            <select value={filterClientDropdown} onChange={(e) => {
              const value = e.target.value;
              if (value) {
                savedFilterClientsRef.current = filterClients;
                setFilterClientDropdown(value);
                setFilterClients([]);
              } else {
                setFilterClientDropdown("");
                setFilterClients(savedFilterClientsRef.current);
              }
            }} className="border rounded px-2 py-1 text-xs">
              <option value="">전체 대상자</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          {(user?.role === "admin" || user?.role === "staff" || user?.role === "houseCoach") && (
            <select value={filterWorker} onChange={(e) => setFilterWorker(e.target.value)} className="border rounded px-2 py-1 text-xs">
              <option value="">전체 인력</option>
              {allWorkers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
          <label className="flex items-center gap-1 text-xs cursor-pointer">
            <input type="checkbox" checked={layers.schedule} onChange={(e) => setLayers((l) => ({ ...l, schedule: e.target.checked }))} className="accent-blue-600" />
            근무
          </label>
          <label className="flex items-center gap-1 text-xs cursor-pointer">
            <input type="checkbox" checked={layers.todo} onChange={(e) => setLayers((l) => ({ ...l, todo: e.target.checked }))} className="accent-amber-500" />
            일정
          </label>
          <label className="flex items-center gap-1 text-xs cursor-pointer">
            <input type="checkbox" checked={layers.houseCoach} onChange={(e) => setLayers((l) => ({ ...l, houseCoach: e.target.checked }))} className="accent-purple-600" />
            주거코치
          </label>
        </div>
      </div>

      {/* Day-of-week header */}
      <div className="grid grid-cols-7 bg-gray-50 border-b">
        {DAYS.map((d, i) => (
          <div
            key={d}
            className={`text-center text-xs font-medium py-2 ${i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-gray-500"}`}
          >
            {d}
          </div>
        ))}
      </div>

      {/* Calendar grid */}
      <div className="grid grid-cols-7 auto-rows-max flex-1 border-l border-t overflow-auto">
        {!filterClientDropdown && filterClients.length === 0 && user?.role !== "worker" && (
          <div className="col-span-7 flex flex-col items-center justify-center py-20 text-gray-400">
            <p className="text-sm">대상자를 선택하면 근무표가 표시됩니다.</p>
            <p className="text-xs mt-1">상단의 대상자 버튼이나 드롭다운을 이용하세요.</p>
          </div>
        )}
        {gridDates.map((d) => {
          const dateStr = format(d, "yyyy-MM-dd");
          return (
            <CalendarCell
              key={dateStr}
              date={dateStr}
              dayNumber={d.getDate()}
              isCurrentMonth={isSameMonth(d, currentDate)}
              isToday={dateFnsIsToday(d)}
              isHoliday={holidaySet.has(dateStr)}
              schedules={getSchedulesForDate(dateStr)}
              todos={getTodosForDate(dateStr)}
              coachShifts={getCoachShiftsForDate(dateStr)}
              layers={layers}
              onDateClick={handleDateClick}
              onScheduleClick={openEditSchedule}
              onTodoClick={openEditTodo}
              onTodoToggle={handleTodoToggle}
              onCoachShiftClick={openEditCoach}
            />
          );
        })}
      </div>

      {/* Date action menu */}
      {actionMenu && (
        <DateActionMenu
          date={actionMenu.date}
          x={actionMenu.x}
          y={actionMenu.y}
          onSelect={handleActionSelect}
          onClose={() => setActionMenu(null)}
        />
      )}

      <ScheduleModal
        state={scheduleModal}
        clients={clients}
        workers={workers}
        existingSchedules={scheduleModal.date ? getSchedulesForDate(scheduleModal.date) : EMPTY_SCHEDULES}
        holidays={holidaySet}
        historicalSchedules={historicalSchedules}
        allMonthSchedules={schedules}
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

      <DragOverlay dropAnimation={null}>
        {activeDrag && (
          <div className="relative opacity-90 pointer-events-none">
            {activeDrag.type === "schedule" && (
              <ScheduleCard schedule={activeDrag.item as Schedule} onClick={() => {}} />
            )}
            {activeDrag.type === "todo" && (
              <TodoCard todo={activeDrag.item as Todo} onClick={() => {}} onToggle={() => {}} />
            )}
            {activeDrag.type === "houseCoach" && (
              <HouseCoachCard shift={activeDrag.item as HouseCoachShift} onClick={() => {}} />
            )}
            {isCopyMode && (
              <span className="absolute -top-1 -right-1 bg-green-500 text-white text-[10px] font-bold rounded-full px-1 leading-4">
                복사
              </span>
            )}
          </div>
        )}
      </DragOverlay>
    </div>
      {showSummaryPanel && (
        <>
          <div className="fixed inset-0 bg-black/20 z-30" onClick={() => setShowSummaryPanel(false)} />
          <SummaryPanel
            schedules={schedules}
            clients={clients}
            year={year}
            month={month}
            historicalSchedules={historicalSchedules}
            onClose={() => setShowSummaryPanel(false)}
          />
        </>
      )}
      {showPatternPanel && user && (
        <>
          <div className="fixed inset-0 bg-black/20 z-30" onClick={() => setShowPatternPanel(false)} />
          <PatternApplyPanel
            patterns={activePatterns}
            holidaySet={holidaySet}
            year={year}
            month={month}
            existingSchedules={schedules}
            userUid={user.uid}
            onClose={() => setShowPatternPanel(false)}
            selectedClientIds={filterClientDropdown ? [filterClientDropdown] : filterClients}
          />
        </>
      )}
    </DndContext>
  );
}
