// src/features/calendar/components/cards/TodoCard.tsx
import { memo } from "react";
import type { Todo } from "@/types";

// accent는 체크박스 색(accentColor)에만 쓰인다. 리뉴얼(2026-07-13): 서비스 팔레트와 lockstep으로
// 채도 ~10~15% 낮춤(bg/border/text는 이미 연한 Tailwind 클래스라 유지).
export const CLIENT_COLORS = [
  { bg: "bg-blue-50",   border: "border-blue-200/60",   text: "text-blue-600",   accent: "#4A7FD1" },
  { bg: "bg-emerald-50",border: "border-emerald-200/60",text: "text-emerald-600",accent: "#1F9E79" },
  { bg: "bg-violet-50", border: "border-violet-200/60", text: "text-violet-600", accent: "#8968D6" },
  { bg: "bg-pink-50",   border: "border-pink-200/60",   text: "text-pink-600",   accent: "#DB5C9A" },
  { bg: "bg-teal-50",   border: "border-teal-200/60",   text: "text-teal-600",   accent: "#2AA99B" },
  { bg: "bg-orange-50", border: "border-orange-200/60", text: "text-orange-600", accent: "#E07B3A" },
  { bg: "bg-indigo-50", border: "border-indigo-200/60", text: "text-indigo-600", accent: "#6A6CD6" },
  { bg: "bg-rose-50",   border: "border-rose-200/60",   text: "text-rose-600",   accent: "#DB5266" },
  { bg: "bg-sky-50",    border: "border-sky-200/60",    text: "text-sky-600",    accent: "#3E9AD6" },
  { bg: "bg-lime-50",   border: "border-lime-200/60",   text: "text-lime-600",   accent: "#7BA33C" },
  { bg: "bg-fuchsia-50",border: "border-fuchsia-200/60",text: "text-fuchsia-600",accent: "#BF4FC0" },
  { bg: "bg-cyan-50",   border: "border-cyan-200/60",   text: "text-cyan-600",   accent: "#2AA0B8" },
];

const NO_CLIENT_COLOR = { bg: "bg-amber-50", border: "border-amber-200/60", text: "text-amber-600", accent: "#DE9526" };

/**
 * 현재 화면의 대상자 집합에 팔레트 색을 "순서대로" 배정한 맵을 만든다.
 * 정렬된 id 순으로 인덱스를 매겨, 팔레트 크기 이내에서는 색이 절대 겹치지 않는다(해시 충돌 없음).
 */
export function buildTodoClientColorMap(clientIds: (string | null | undefined)[]): Map<string, number> {
  const unique = [...new Set(clientIds.filter((id): id is string => !!id))].sort();
  const map = new Map<string, number>();
  unique.forEach((id, index) => map.set(id, index));
  return map;
}

// 색상 맵이 없을 때의 폴백 — id 해시(충돌 가능). 맵이 있으면 순서 배정으로 충돌이 없다.
function hashClientColor(clientId: string) {
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) hash = (hash * 31 + clientId.charCodeAt(i)) >>> 0;
  return CLIENT_COLORS[hash % CLIENT_COLORS.length];
}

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
  const c = !colorByClient || !todo.clientId
    ? NO_CLIENT_COLOR
    : clientColorMap?.has(todo.clientId)
      ? CLIENT_COLORS[clientColorMap.get(todo.clientId)! % CLIENT_COLORS.length]
      : hashClientColor(todo.clientId);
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
