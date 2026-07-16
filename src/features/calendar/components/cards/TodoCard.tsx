// src/components/calendar/cards/TodoCard.tsx
import { memo } from "react";
import type { Todo } from "@/types";

// accent는 체크박스 색(accentColor)에만 쓰인다. 리뉴얼(2026-07-13): 서비스 팔레트와 lockstep으로
// 채도 ~10~15% 낮춤(bg/border/text는 이미 연한 Tailwind 클래스라 유지).
const CLIENT_COLORS = [
  { bg: "bg-blue-50",   border: "border-blue-200/60",   text: "text-blue-600",   accent: "#4A7FD1" },
  { bg: "bg-emerald-50",border: "border-emerald-200/60",text: "text-emerald-600",accent: "#1F9E79" },
  { bg: "bg-violet-50", border: "border-violet-200/60", text: "text-violet-600", accent: "#8968D6" },
  { bg: "bg-pink-50",   border: "border-pink-200/60",   text: "text-pink-600",   accent: "#DB5C9A" },
  { bg: "bg-teal-50",   border: "border-teal-200/60",   text: "text-teal-600",   accent: "#2AA99B" },
  { bg: "bg-orange-50", border: "border-orange-200/60", text: "text-orange-600", accent: "#E07B3A" },
  { bg: "bg-indigo-50", border: "border-indigo-200/60", text: "text-indigo-600", accent: "#6A6CD6" },
  { bg: "bg-rose-50",   border: "border-rose-200/60",   text: "text-rose-600",   accent: "#DB5266" },
];

function clientColor(clientId: string | null) {
  if (!clientId) return { bg: "bg-amber-50", border: "border-amber-200/60", text: "text-amber-600", accent: "#DE9526" };
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) hash = (hash * 31 + clientId.charCodeAt(i)) >>> 0;
  return CLIENT_COLORS[hash % CLIENT_COLORS.length];
}

interface Props {
  todo: Todo;
  onClick: (t: Todo) => void;
  onToggle: (id: string, isDone: boolean) => void;
  readOnly?: boolean;
  // 대상자 1명만 선택된 화면처럼 구분이 불필요할 때 false — 공통(호박색)으로 표시
  colorByClient?: boolean;
}

export const TodoCard = memo(function TodoCard({ todo, onClick, onToggle, readOnly = false, colorByClient = true }: Props) {
  const c = clientColor(colorByClient ? todo.clientId : null);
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
