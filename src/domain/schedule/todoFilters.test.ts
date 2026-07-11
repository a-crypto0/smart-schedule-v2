import { describe, expect, it } from "vitest";
import { filterTodosForCalendarDate, filterTodosForClientSelection } from "@/domain/schedule/todoFilters";
import type { Todo } from "@/types";

const todoBase = {
  id: "todo-1",
  date: "2026-06-05",
  clientId: "client-1",
  clientName: "Client 1",
  content: "client task",
  isDone: false,
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-06-05T00:00:00.000Z",
  updatedAt: "2026-06-05T00:00:00.000Z",
} satisfies Todo;

describe("todo calendar filters", () => {
  it("includes center-wide todos alongside selected client todos", () => {
    const todos: Todo[] = [
      todoBase,
      { ...todoBase, id: "common", clientId: null, clientName: "", content: "center-wide" },
      { ...todoBase, id: "other-client", clientId: "client-2", content: "other" },
      { ...todoBase, id: "other-date", date: "2026-06-06", clientId: null, content: "tomorrow" },
    ];

    const result = filterTodosForCalendarDate(todos, "2026-06-05", ["client-1"], true);

    expect(result.map((todo) => todo.id)).toEqual(["common", "todo-1"]);
  });

  it("shows center-wide todos even when no client is selected", () => {
    const todos: Todo[] = [
      todoBase,
      { ...todoBase, id: "common", clientId: null, clientName: "", content: "center-wide" },
    ];

    const result = filterTodosForCalendarDate(todos, "2026-06-05", [], true);

    expect(result.map((todo) => todo.id)).toEqual(["common"]);
  });

  it("filters visible todos once before date bucketing", () => {
    const todos: Todo[] = [
      todoBase,
      { ...todoBase, id: "common", clientId: null, clientName: "", content: "center-wide" },
      { ...todoBase, id: "other-client", clientId: "client-2", content: "other" },
    ];

    const result = filterTodosForClientSelection(todos, ["client-1"], true);

    expect(result.map((todo) => todo.id)).toEqual(["todo-1", "common"]);
    expect(filterTodosForClientSelection(todos, [], true).map((todo) => todo.id)).toEqual(["common"]);
    expect(filterTodosForClientSelection(todos, ["client-1"], false).map((todo) => todo.id)).toEqual(["todo-1"]);
  });
});
