"use client";
import { useDroppable, useDraggable } from "@dnd-kit/core";
import { ScheduleCard } from "./cards/ScheduleCard";
import { TodoCard } from "./cards/TodoCard";
import { HouseCoachCard } from "./cards/HouseCoachCard";
import type { Schedule, Todo, HouseCoachShift, CalendarLayers } from "@/types";

interface Props {
  date: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  isHoliday: boolean;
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

function DraggableCard({
  dragId,
  type,
  item,
  sourceDate,
  children,
}: {
  dragId: string;
  type: "schedule" | "todo" | "houseCoach";
  item: Schedule | Todo | HouseCoachShift;
  sourceDate: string;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId,
    data: { type, item, sourceDate },
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={(e) => e.stopPropagation()}
      style={{ opacity: isDragging ? 0 : 1, touchAction: "none" }}
    >
      {children}
    </div>
  );
}

export function CalendarCell({
  date, dayNumber, isCurrentMonth, isToday, isHoliday,
  schedules, todos, coachShifts, layers, onDateClick,
  onScheduleClick, onTodoClick, onTodoToggle, onCoachShiftClick,
}: Props) {
  const dayOfWeek = new Date(date + "T00:00:00").getDay();
  const { setNodeRef, isOver } = useDroppable({ id: `cell-${date}`, data: { date } });
  const isSunOrHoliday = dayOfWeek === 0 || isHoliday;
  const isSat = dayOfWeek === 6;

  return (
    <div
      ref={setNodeRef}
      onClick={(e) => onDateClick(date, e.clientX, e.clientY)}
      className={`min-h-32 max-h-40 border-b border-r p-1.5 flex flex-col cursor-pointer transition-colors ${
        isOver
          ? "bg-blue-100 ring-2 ring-inset ring-blue-400"
          : !isCurrentMonth
          ? "bg-gray-50 hover:bg-gray-100"
          : "bg-white hover:bg-blue-50/40"
      }`}
    >
      <span
        className={`self-start shrink-0 w-7 h-7 flex items-center justify-center text-sm rounded-full font-medium mb-1 ${
          isToday ? "bg-blue-600 text-white" : ""
        } ${isSunOrHoliday ? "text-red-500" : isSat ? "text-blue-500" : "text-gray-700"}`}
      >
        {dayNumber}
      </span>

      <div className="flex-1 overflow-y-auto flex flex-col gap-1">
        {layers.schedule &&
          schedules.map((s) => (
            <DraggableCard key={s.id} dragId={`schedule-${s.id}`} type="schedule" item={s} sourceDate={date}>
              <ScheduleCard schedule={s} onClick={onScheduleClick} />
            </DraggableCard>
          ))}

        {layers.todo &&
          todos.map((t) => (
            <DraggableCard key={t.id} dragId={`todo-${t.id}`} type="todo" item={t} sourceDate={date}>
              <TodoCard todo={t} onClick={onTodoClick} onToggle={onTodoToggle} />
            </DraggableCard>
          ))}

        {layers.houseCoach &&
          coachShifts.map((s) => (
            <DraggableCard key={s.id} dragId={`coach-${s.id}`} type="houseCoach" item={s} sourceDate={date}>
              <HouseCoachCard shift={s} onClick={onCoachShiftClick} />
            </DraggableCard>
          ))}
      </div>
    </div>
  );
}
