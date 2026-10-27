// src/features/calendar/components/CalendarCell.tsx
// 월 뷰의 날짜 셀 하나 — 날짜 머리글 + 근무/할일/주거코치 카드. 다중 선택 표시도 여기서 한다.
"use client";
import { memo } from "react";
import { useDroppable, useDraggable } from "@dnd-kit/core";
import { ScheduleCard } from "./cards/ScheduleCard";
import { TodoCard } from "./cards/TodoCard";
import { HouseCoachCard } from "./cards/HouseCoachCard";
import type { ScheduleNameMode } from "@/features/calendar/components/helpers/scheduleDisplay";
import type { WorkerColor } from "@/features/calendar/components/helpers/workerColors";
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
  scheduleNameMode?: ScheduleNameMode;
  workerColors?: Map<string, WorkerColor>;
  // 패턴을 벗어난 "조정된" 근무 id 집합 — 굵은 테두리 강조용.
  adjustedScheduleIds?: Set<string>;
  // 2인 동시 지원 표시가 있는데 짝이 없는 근무 id — 점선 `2인?`.
  lonePairScheduleIds?: Set<string>;
  todoColorByClient?: boolean;
  todoClientColorMap?: Map<string, number>;
  readOnly?: boolean;
  /** 주거코치 근무는 관리자만 편집 — true면 코치 카드의 클릭·드래그를 막는다. */
  coachReadOnly?: boolean;
  /** 일괄 작업을 위해 선택된 날짜인지 */
  isSelected?: boolean;
  /** 일괄 수정을 위해 선택된 근무 id — 하루에 여러 건이면 고른 것만 강조한다. */
  selectedScheduleIds?: Set<string>;
  onDateClick: (date: string, x: number, y: number, modifiers: { shiftKey: boolean }) => void;
  onScheduleClick: (s: Schedule, modifiers?: { shiftKey: boolean; metaKey: boolean }) => void;
  onTodoClick: (t: Todo) => void;
  onTodoToggle: (id: string, isDone: boolean) => void;
  onCoachShiftClick: (s: HouseCoachShift) => void;
  /** 주면 날짜 머리글에 "+" 버튼을 둔다 — 메뉴를 거치지 않고 바로 그 날 근무 추가 창을 연다(데스크톱). */
  onQuickAdd?: (date: string) => void;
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
      style={{ opacity: isDragging ? 0.3 : 1, touchAction: "manipulation" }}
    >
      {children}
    </div>
  );
}

// 달력 42셀이 드래그/토글 등 상위 상태 변화마다 통째로 리렌더되지 않도록 memo.
// 버킷 배열(getDateBucket)과 셀 핸들러(useCallback)가 참조 안정이라 얕은 비교가 유효하다.
export const CalendarCell = memo(function CalendarCell({
  date, dayNumber, isCurrentMonth, isToday, isHoliday,
  schedules, todos, coachShifts, layers, scheduleNameMode = "worker", workerColors,
  adjustedScheduleIds, lonePairScheduleIds, todoColorByClient = true, todoClientColorMap, onDateClick,
  onScheduleClick, onTodoClick, onTodoToggle, onCoachShiftClick, readOnly = false,
  coachReadOnly = false, isSelected = false, selectedScheduleIds, onQuickAdd,
}: Props) {
  const dayOfWeek = new Date(date + "T00:00:00").getDay();
  const { setNodeRef, isOver } = useDroppable({ id: `cell-${date}`, data: { date }, disabled: readOnly });
  const isSunOrHoliday = dayOfWeek === 0 || isHoliday;
  const isSat = dayOfWeek === 6;

  const visibleSchedules = schedules.filter((s) => !s.isPublicHolidaySession);

  return (
    <div
      ref={setNodeRef}
      // 이번 달 셀은 항상 클릭을 상위로 전달한다. 쓰기 권한/대상자 선택 여부는
      // 상위 handleDateClick이 판단해 메뉴를 열거나 안내를 띄운다(무반응 dead-click 방지).
      // 지난/다음 달 셀만 비활성.
      onClick={isCurrentMonth ? (e) => onDateClick(date, e.clientX, e.clientY, { shiftKey: e.shiftKey }) : undefined}
      aria-selected={isCurrentMonth ? isSelected : undefined}
      className={`
        calendar-cell group p-1 flex flex-col cursor-pointer
        ${isOver ? "!bg-primary/15 ring-2 ring-inset ring-primary/40" : ""}
        ${isSelected ? "!bg-accent ring-2 ring-inset ring-primary" : ""}
        ${!isCurrentMonth ? "is-other-month" : ""}
        ${isToday ? "is-today" : ""}
      `}
    >
      {/* Date header */}
      <div className="flex items-center justify-between shrink-0 mb-0.5">
        <span
          className={`
            w-6 h-6 flex items-center justify-center text-xs rounded-full font-semibold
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
        {/* 마우스를 올리면(또는 키보드로 오면) 보인다. 칸을 누르면 지금처럼 근무·할 일·주거코치
            메뉴가 뜨고, 이 버튼은 그중 가장 많이 쓰는 근무 추가로 곧장 간다. 접근성 이름에
            "근무 추가"를 그대로 쓰지 않는 것은 툴바의 같은 이름 버튼과 구분하기 위해서다. */}
        {onQuickAdd && isCurrentMonth && !readOnly && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onQuickAdd(date); }}
            aria-label={`${Number(date.slice(5, 7))}월 ${dayNumber}일에 근무 넣기`}
            title="이 날 근무 추가"
            className="no-print hidden h-6 items-center rounded-md border border-primary/40 bg-card px-1.5 text-xs font-bold text-primary opacity-0 transition-opacity hover:bg-primary hover:text-primary-foreground focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 md:inline-flex"
          >
            +
          </button>
        )}
      </div>

      {/* Content - auto height. 지난/다음 달 셀은 날짜만 흐리게 표시하고
          해당 월이 아닌 내용(근무/할일/주거코치)은 렌더하지 않는다. */}
      {isCurrentMonth && (
      <div className="flex flex-col gap-0.5">
        {layers.schedule &&
          visibleSchedules.map((s) => {
            const isOvernightContinuation = s.date !== date;
            return (
              readOnly || isOvernightContinuation
                ? (
                  <ScheduleCard
                    key={s.id}
                    schedule={s}
                    onClick={onScheduleClick}
                    nameMode={scheduleNameMode}
                    workerColors={workerColors}
                    isAdjusted={!isOvernightContinuation && adjustedScheduleIds?.has(s.id)}
                    pairAlone={lonePairScheduleIds?.has(s.id) ?? false}
                    isOvernightContinuation={isOvernightContinuation}
                    readOnly
                  />
                )
                : (
                  <DraggableCard key={s.id} dragId={`schedule-${s.id}`} type="schedule" item={s} sourceDate={date}>
                    <ScheduleCard schedule={s} onClick={onScheduleClick} nameMode={scheduleNameMode} workerColors={workerColors} isAdjusted={adjustedScheduleIds?.has(s.id)} pairAlone={lonePairScheduleIds?.has(s.id) ?? false} isSelected={selectedScheduleIds?.has(s.id) ?? false} />
                  </DraggableCard>
                )
            );
          })}

        {layers.todo &&
          todos.map((t) => (
            readOnly
              ? <TodoCard key={t.id} todo={t} onClick={onTodoClick} onToggle={onTodoToggle} colorByClient={todoColorByClient} clientColorMap={todoClientColorMap} readOnly />
              : (
                <DraggableCard key={t.id} dragId={`todo-${t.id}`} type="todo" item={t} sourceDate={date}>
                  <TodoCard todo={t} onClick={onTodoClick} onToggle={onTodoToggle} colorByClient={todoColorByClient} clientColorMap={todoClientColorMap} />
                </DraggableCard>
              )
          ))}

        {layers.coach &&
          coachShifts.map((s) => (
            readOnly || coachReadOnly
              ? <HouseCoachCard key={s.id} shift={s} onClick={onCoachShiftClick} readOnly />
              : (
                <DraggableCard key={s.id} dragId={`coach-${s.id}`} type="coach" item={s} sourceDate={date}>
                  <HouseCoachCard shift={s} onClick={onCoachShiftClick} />
                </DraggableCard>
              )
          ))}
      </div>
      )}
    </div>
  );
});
