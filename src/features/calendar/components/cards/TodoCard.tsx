// src/features/calendar/components/cards/TodoCard.tsx
import { memo } from "react";
import { resolveTodoColor } from "@/features/calendar/components/helpers/clientColors";
import type { Todo } from "@/types";

interface Props {
  todo: Todo;
  onClick: (t: Todo) => void;
  onToggle: (id: string, isDone: boolean) => void;
  readOnly?: boolean;
  // 대상자별 색 구분 여부(false면 공통 호박색). 기본 true.
  colorByClient?: boolean;
  // 대상자 id → 팔레트 인덱스 맵(순서 배정, 충돌 없음). 없으면 해시 폴백.
  clientColorMap?: Map<string, number>;
}

export const TodoCard = memo(function TodoCard({ todo, onClick, onToggle, readOnly = false, colorByClient = true, clientColorMap }: Props) {
  const c = resolveTodoColor(todo.clientId, colorByClient, clientColorMap);
  return (
    <div 
      className={`
        calendar-todo-card w-full min-w-0 max-w-full flex items-center gap-1 overflow-hidden rounded px-1.5 py-1
        ${c.bg} border ${c.border} 
        transition-all duration-150 hover:brightness-95
        ${todo.isDone ? "opacity-50" : ""}
      `}
    >
      {!readOnly && (
        <input
          type="checkbox"
          checked={todo.isDone}
          onChange={(e) => { e.stopPropagation(); onToggle(todo.id, e.target.checked); }}
          className="shrink-0 w-3 h-3 rounded cursor-pointer"
          style={{ accentColor: c.accent }}
        />
      )}
      <button
        onClick={readOnly ? undefined : () => onClick(todo)}
        disabled={readOnly}
        className={`calendar-todo-button min-w-0 flex-1 text-left text-xs leading-none ${todo.isDone ? "line-through text-muted-foreground" : "text-foreground"}`}
      >
        {todo.startTime && <span className={`calendar-todo-time ${c.text} mr-1 font-medium`}>{todo.startTime}</span>}
        <span className="calendar-todo-content">{todo.content}</span>
      </button>
    </div>
  );
});
