// src/components/calendar/UnifiedCalendar.tsx
"use client";
import { useEffect, useState, useMemo, useCallback } from "react";
import { format, startOfMonth, startOfWeek, addDays, isSameMonth, isToday as dateFnsIsToday } from "date-fns";
import { CalendarCell } from "./CalendarCell";
import { DateActionMenu } from "./DateActionMenu";
import { ScheduleModal } from "@/components/modals/ScheduleModal";
import { TodoModal } from "@/components/modals/TodoModal";
import { HouseCoachModal } from "@/components/modals/HouseCoachModal";
import { Button } from "@/components/ui/Button";
import { subscribeSchedulesByMonth } from "@/services/schedule.service";
import { subscribeTodosByMonth, toggleTodoDone } from "@/services/todo.service";
import { subscribeHouseCoachShiftsByMonth } from "@/services/house-coach.service";
import { subscribeClients, subscribeWorkers } from "@/services/settings.service";
import toast from "react-hot-toast";
import type {
  Schedule, Todo, HouseCoachShift, Client, Worker,
  CalendarLayers, ScheduleModalState, TodoModalState, HouseCoachModalState,
} from "@/types";

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

const EMPTY_SCHEDULES: Schedule[] = [];

export function UnifiedCalendar() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [coachShifts, setCoachShifts] = useState<HouseCoachShift[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [layers, setLayers] = useState<CalendarLayers>({ schedule: true, todo: true, houseCoach: true });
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
  const [filterClient, setFilterClient] = useState<string>("");

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth() + 1;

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
    ];
    return () => unsubs.forEach((u) => u());
  }, [year, month]);

  // Build 6-week grid
  const gridDates = useMemo<Date[]>(() => {
    const dates: Date[] = [];
    const monthStart = startOfMonth(currentDate);
    const calStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    for (let i = 0; i < 42; i++) dates.push(addDays(calStart, i));
    return dates;
  }, [currentDate]);

  // Filtered data
  const filteredSchedules = useMemo(
    () => schedules
      .filter((s) => !filterWorker || s.workerId === filterWorker)
      .filter((s) => !filterClient || s.clientId === filterClient),
    [schedules, filterWorker, filterClient]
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
    (dateStr: string) =>
      todos.filter((t) => t.date === dateStr).filter((t) => !filterClient || t.clientId === filterClient),
    [todos, filterClient]
  );
  const getCoachShiftsForDate = useCallback(
    (dateStr: string) =>
      filteredCoachShifts.filter((s) => s.date === dateStr).sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredCoachShifts]
  );

  const allWorkers = useMemo(() => [...workers, ...coaches], [workers, coaches]);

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

  return (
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
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <select value={filterClient} onChange={(e) => setFilterClient(e.target.value)} className="border rounded px-2 py-1 text-xs">
            <option value="">전체 대상자</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={filterWorker} onChange={(e) => setFilterWorker(e.target.value)} className="border rounded px-2 py-1 text-xs">
            <option value="">전체 인력</option>
            {allWorkers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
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
      <div className="grid grid-cols-7 flex-1 border-l border-t overflow-auto">
        {gridDates.map((d) => {
          const dateStr = format(d, "yyyy-MM-dd");
          return (
            <CalendarCell
              key={dateStr}
              date={dateStr}
              dayNumber={d.getDate()}
              isCurrentMonth={isSameMonth(d, currentDate)}
              isToday={dateFnsIsToday(d)}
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
    </div>
  );
}
