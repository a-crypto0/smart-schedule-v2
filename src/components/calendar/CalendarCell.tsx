// src/components/calendar/CalendarCell.tsx
import { ScheduleCard } from "./cards/ScheduleCard";
import { TodoCard } from "./cards/TodoCard";
import { HouseCoachCard } from "./cards/HouseCoachCard";
import type { Schedule, Todo, HouseCoachShift, CalendarLayers } from "@/types";

interface Props {
  date: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  schedules: Schedule[];
  todos: Todo[];
  coachShifts: HouseCoachShift[];
  layers: CalendarLayers;
  onDateClick: (date: string, x: number, y: number) => void;
  onScheduleClick: (s: Schedule) => void;
  onTodoClick: (t: Todo) => void;
  onTodoToggle: (id: string, isDone: boolean) => void;
  onCoachShiftClick: (s: HouseCoachShift) => void;
}

export function CalendarCell({
  date, dayNumber, isCurrentMonth, isToday,
  schedules, todos, coachShifts, layers, onDateClick,
  onScheduleClick, onTodoClick, onTodoToggle, onCoachShiftClick,
}: Props) {
  const dayOfWeek = new Date(date + "T00:00:00").getDay();

  return (
    <div
      className={`min-h-24 border-b border-r p-1 flex flex-col gap-0.5 ${
        !isCurrentMonth ? "bg-gray-50" : "bg-white"
      }`}
    >
      <button
        onClick={(e) => onDateClick(date, e.clientX, e.clientY)}
        className={`self-start w-6 h-6 flex items-center justify-center text-xs rounded-full font-medium mb-0.5 hover:bg-gray-100 ${
          isToday ? "bg-blue-600 text-white hover:bg-blue-700" : ""
        } ${dayOfWeek === 0 ? "text-red-500" : dayOfWeek === 6 ? "text-blue-500" : "text-gray-700"}`}
      >
        {dayNumber}
      </button>

      {layers.schedule &&
        schedules.map((s) => (
          <ScheduleCard key={s.id} schedule={s} onClick={onScheduleClick} />
        ))}

      {layers.todo &&
        todos.map((t) => (
          <TodoCard key={t.id} todo={t} onClick={onTodoClick} onToggle={onTodoToggle} />
        ))}

      {layers.houseCoach &&
        coachShifts.map((s) => (
          <HouseCoachCard key={s.id} shift={s} onClick={onCoachShiftClick} />
        ))}
    </div>
  );
}
