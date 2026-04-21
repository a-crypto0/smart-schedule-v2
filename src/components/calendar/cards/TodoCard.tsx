// src/components/calendar/cards/TodoCard.tsx
import type { Todo } from "@/types";

const CLIENT_COLORS = [
  { bg: "bg-blue-50",   border: "border-blue-200",   text: "text-blue-600",   accent: "#3B82F6" },
  { bg: "bg-green-50",  border: "border-green-200",  text: "text-green-600",  accent: "#10B981" },
  { bg: "bg-purple-50", border: "border-purple-200", text: "text-purple-600", accent: "#8B5CF6" },
  { bg: "bg-pink-50",   border: "border-pink-200",   text: "text-pink-600",   accent: "#EC4899" },
  { bg: "bg-teal-50",   border: "border-teal-200",   text: "text-teal-600",   accent: "#14B8A6" },
  { bg: "bg-orange-50", border: "border-orange-200", text: "text-orange-600", accent: "#F97316" },
  { bg: "bg-indigo-50", border: "border-indigo-200", text: "text-indigo-600", accent: "#6366F1" },
  { bg: "bg-rose-50",   border: "border-rose-200",   text: "text-rose-600",   accent: "#F43F5E" },
];

function clientColor(clientId: string | null) {
  if (!clientId) return { bg: "bg-amber-50", border: "border-amber-200", text: "text-amber-600", accent: "#F59E0B" };
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) hash = (hash * 31 + clientId.charCodeAt(i)) >>> 0;
  return CLIENT_COLORS[hash % CLIENT_COLORS.length];
}

interface Props {
  todo: Todo;
  onClick: (t: Todo) => void;
  onToggle: (id: string, isDone: boolean) => void;
}

export function TodoCard({ todo, onClick, onToggle }: Props) {
  const c = clientColor(todo.clientId);
  return (
    <div className={`w-full flex items-center gap-1 rounded px-1.5 py-0.5 ${c.bg} border ${c.border} text-xs hover:opacity-80`}>
      <input
        type="checkbox"
        checked={todo.isDone}
        onChange={(e) => { e.stopPropagation(); onToggle(todo.id, e.target.checked); }}
        className="shrink-0"
        style={{ accentColor: c.accent }}
      />
      <button
        onClick={() => onClick(todo)}
        className={`flex-1 text-left truncate ${todo.isDone ? "line-through text-gray-400" : "text-gray-700"}`}
      >
        {todo.clientName ? `[${todo.clientName}] ` : ""}
        {todo.startTime && <span className={`${c.text} mr-1`}>{todo.startTime}</span>}
        {todo.content}
      </button>
    </div>
  );
}
