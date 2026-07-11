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

export function filterTodosForCalendarDate(
  todos: Todo[],
  date: string,
  selectedClientIds: string[],
  includeCenterWideTodos: boolean,
): Todo[] {
  return filterTodosForClientSelection(
    todos.filter((todo) => todo.date === date),
    selectedClientIds,
    includeCenterWideTodos,
  )
    .sort((a, b) => {
      const byStart = (a.startTime ?? "").localeCompare(b.startTime ?? "");
      if (byStart !== 0) return byStart;
      return a.content.localeCompare(b.content, "ko");
    });
}

export function hasCenterWideTodosInMonth(todos: Todo[], monthPrefix: string): boolean {
  return todos.some((todo) => todo.clientId === null && todo.date.startsWith(monthPrefix));
}
