"use client";

import { addDays, format, parseISO, startOfDay } from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";
import { findNextShift } from "@/domain/schedule/nextShift";
import { getAssignedClients, getDefaultClientScope } from "@/domain/access/permissions";
import { canEditScheduling, isWorkerOnlyUser } from "@/domain/access/roles";
import { useAuth } from "@/lib/auth-context";
import { subscribeSchedulesByDateRangeForUser } from "@/services/schedule.service";
import { subscribeDashboardClientsForUser } from "@/services/settings.service";
import { subscribeTodosByDateRangeForUser } from "@/services/todo.service";
import type { Client, Schedule, Todo } from "@/types";

export function useDashboardOverview() {
  const { user, isAdmin } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [todosLoaded, setTodosLoaded] = useState(false);
  const today = useMemo(() => new Date(), []);
  const todayStr = format(today, "yyyy-MM-dd");
  const weekEndStr = format(addDays(today, 7), "yyyy-MM-dd");

  useEffect(() => {
    setClientsLoaded(false);
    return subscribeDashboardClientsForUser(user, (nextClients) => {
      setClients(nextClients);
      setClientsLoaded(true);
    });
  }, [user]);

  const clientScope = useMemo(
    () => user ? getDefaultClientScope(user, clients) : [],
    [clients, user],
  );

  useEffect(() => {
    setSchedulesLoaded(false);
    setTodosLoaded(false);
    const unsubscribeSchedules = subscribeSchedulesByDateRangeForUser(
      todayStr,
      weekEndStr,
      user,
      clientScope,
      (nextSchedules) => {
        setSchedules(nextSchedules);
        setSchedulesLoaded(true);
      },
    );
    const unsubscribeTodos = subscribeTodosByDateRangeForUser(
      todayStr,
      todayStr,
      user,
      clientScope,
      (nextTodos) => {
        setTodos(nextTodos);
        setTodosLoaded(true);
      },
    );
    return () => {
      unsubscribeSchedules();
      unsubscribeTodos();
    };
  }, [clientScope, todayStr, user, weekEndStr]);

  const assignedClients = useMemo(() => getAssignedClients(user, clients), [clients, user]);
  const todaySchedules = useMemo(
    () => schedules
      .filter((schedule) => schedule.date === todayStr)
      .filter((schedule) => assignedClients.some((client) => client.id === schedule.clientId))
      .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [assignedClients, schedules, todayStr],
  );
  const todayTodos = useMemo(
    () => todos
      .filter((todo) => todo.date === todayStr)
      .filter((todo) => !todo.clientId || assignedClients.some((client) => client.id === todo.clientId)),
    [assignedClients, todos, todayStr],
  );
  const weekSchedules = useMemo(() => {
    const weekEnd = addDays(today, 7);
    return schedules.filter((schedule) => {
      const date = parseISO(schedule.date);
      return date >= startOfDay(today)
        && date <= weekEnd
        && assignedClients.some((client) => client.id === schedule.clientId);
    });
  }, [assignedClients, schedules, today]);
  const clientStats = useMemo(() => {
    const stats: Record<string, { todayHours: number; upcomingCount: number }> = {};
    assignedClients.forEach((client) => {
      stats[client.id] = { todayHours: 0, upcomingCount: 0 };
    });
    todaySchedules.forEach((schedule) => {
      if (stats[schedule.clientId]) {
        stats[schedule.clientId].todayHours += schedule.hours + (schedule.bonusHours ?? 0);
      }
    });
    weekSchedules.forEach((schedule) => {
      if (stats[schedule.clientId]) stats[schedule.clientId].upcomingCount += 1;
    });
    return stats;
  }, [assignedClients, todaySchedules, weekSchedules]);

  const isWorkerOnly = isWorkerOnlyUser(user);
  const nextShift = useMemo(
    () => isWorkerOnly
      ? findNextShift(weekSchedules, todayStr, format(new Date(), "HH:mm"))
      : undefined,
    [isWorkerOnly, todayStr, weekSchedules],
  );
  const handleTodoToggle = useCallback(async (id: string, isDone: boolean) => {
    const { toggleTodoDone } = await import("@/services/todo.service");
    await toggleTodoDone(id, isDone);
  }, []);

  return {
    user,
    isAdmin,
    today,
    clients,
    assignedClients,
    todaySchedules,
    todayTodos,
    weekSchedules,
    clientStats,
    totalTodayHours: todaySchedules.reduce(
      (total, schedule) => total + schedule.hours + (schedule.bonusHours ?? 0),
      0,
    ),
    incompleteTodos: todayTodos.filter((todo) => !todo.isDone).length,
    canWrite: canEditScheduling(user),
    isWorkerOnly,
    nextShift,
    handleTodoToggle,
    isLoading: !(clientsLoaded && schedulesLoaded && todosLoaded),
  };
}

