// src/components/calendar/cards/TodoCard.tsx
import type { Todo } from "@/types";

interface Props {
  todo: Todo;
  onClick: (t: Todo) => void;
  onToggle: (id: string, isDone: boolean) => void;
}

export function TodoCard({ todo, onClick, onToggle }: Props) {
  return (
    <div className="w-full flex items-center gap-1 rounded px-1.5 py-0.5 bg-amber-50 border border-amber-200 text-xs hover:bg-amber-100">
      <input
        type="checkbox"
        checked={todo.isDone}
        onChange={(e) => { e.stopPropagation(); onToggle(todo.id, e.target.checked); }}
        className="shrink-0 accent-amber-500"
      />
      <button
        onClick={() => onClick(todo)}
        className={`flex-1 text-left truncate ${todo.isDone ? "line-through text-gray-400" : "text-gray-700"}`}
      >
        {todo.clientName ? `[${todo.clientName}] ` : ""}
        {todo.startTime && <span className="text-amber-600 mr-1">{todo.startTime}</span>}
        {todo.content}
      </button>
    </div>
  );
}
