// src/domain/schedule/todoFilters.ts
import type { Todo } from "@/types";

export function filterTodosForClientSelection(
  todos: Todo[],
  selectedClientIds: string[],
  includeCenterWideTodos: boolean,
): Todo[] {
  return todos.filter((todo) => {
    if (todo.clientId === null) return includeCenterWideTodos;
    return selectedClientIds.includes(todo.clientId);
  });
}

export function hasCenterWideTodosInMonth(todos: Todo[], monthPrefix: string): boolean {
  return todos.some((todo) => todo.clientId === null && todo.date.startsWith(monthPrefix));
}
