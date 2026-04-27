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
  type: "schedule" | "todo" | "coach";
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
      className="schedule-card"
      style={{ opacity: isDragging ? 0.3 : 1, touchAction: "none" }}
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

  const totalItems = schedules.filter(s => !s.isPublicHolidaySession).length + todos.length + coachShifts.length;

  return (
    <div
      ref={setNodeRef}
      onClick={(e) => onDateClick(date, e.clientX, e.clientY)}
      className={`
        calendar-cell min-h-32 p-1.5 flex flex-col gap-1 cursor-pointer
        ${isOver ? "!bg-primary/15 ring-2 ring-inset ring-primary/40" : ""}
        ${!isCurrentMonth ? "is-other-month" : ""}
        ${isToday ? "is-today" : ""}
      `}
    >
      {/* Date header */}
      <div className="flex items-center justify-between mb-0.5">
        <span
          className={`
            w-7 h-7 flex items-center justify-center text-sm rounded-full font-semibold
            transition-colors duration-150
            ${isToday 
              ? "bg-primary text-primary-foreground shadow-sm" 
              : isSunOrHoliday 
                ? "text-red-500" 
                : isSat 
                  ? "text-blue-500" 
                  : "text-foreground"
            }
            ${!isCurrentMonth ? "opacity-40" : ""}
          `}
        >
          {dayNumber}
        </span>
        {totalItems > 3 && (
          <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">
            +{totalItems - 3}
          </span>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 flex flex-col gap-1 overflow-hidden custom-scrollbar">
        {layers.schedule &&
          schedules
            .filter((s) => !s.isPublicHolidaySession)
            .slice(0, 3)
            .map((s) => (
              <DraggableCard key={s.id} dragId={`schedule-${s.id}`} type="schedule" item={s} sourceDate={date}>
                <ScheduleCard schedule={s} onClick={onScheduleClick} />
              </DraggableCard>
            ))}

        {layers.todo &&
          todos.slice(0, Math.max(0, 3 - schedules.filter(s => !s.isPublicHolidaySession).length)).map((t) => (
            <DraggableCard key={t.id} dragId={`todo-${t.id}`} type="todo" item={t} sourceDate={date}>
              <TodoCard todo={t} onClick={onTodoClick} onToggle={onTodoToggle} />
            </DraggableCard>
          ))}

        {layers.coach &&
          coachShifts.slice(0, 1).map((s) => (
            <DraggableCard key={s.id} dragId={`coach-${s.id}`} type="coach" item={s} sourceDate={date}>
              <HouseCoachCard shift={s} onClick={onCoachShiftClick} />
            </DraggableCard>
          ))}
      </div>
    </div>
  );
}
