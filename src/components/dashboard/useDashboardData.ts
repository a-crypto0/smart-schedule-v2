// src/components/dashboard/useDashboardData.ts
// DashboardView의 데이터 구독 계층(대상자·이번 주 근무·오늘 할일)을 분리한 훅.
// UnifiedCalendar의 useCalendarData와 같은 패턴 — subscribe/useState/loaded-flag
// 보일러플레이트를 컴포넌트 밖으로 옮긴 동작 불변 이동이다. UI 상태는 다루지 않는다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { format, addDays } from "date-fns";
import { subscribeDashboardClientsForUser } from "@/services/settings.service";
import { subscribeSchedulesByDateRangeForUser } from "@/services/schedule.service";
import { subscribeTodosByDateRangeForUser } from "@/services/todo.service";
import { getDefaultClientScope } from "@/utils/permissions";
import type { AppUser, Client, Schedule, Todo } from "@/types";

export interface DashboardData {
  clients: Client[];
  schedules: Schedule[];
  todos: Todo[];
  /** 첫 스냅샷(대상자·근무·할일 전부)이 도착하기 전이면 true — 스켈레톤 표시용. */
  isLoading: boolean;
  today: Date;
  todayStr: string;
  weekEndStr: string;
}

export function useDashboardData(user: AppUser | null): DashboardData {
  const [clients, setClients] = useState<Client[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  // 초기 구독 완료 플래그 — 첫 스냅샷 전에는 스켈레톤 표시
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [todosLoaded, setTodosLoaded] = useState(false);

  const today = useMemo(() => new Date(), []);
  const todayStr = format(today, "yyyy-MM-dd");
  const weekEndStr = format(addDays(today, 7), "yyyy-MM-dd");

  useEffect(() => {
    setClientsLoaded(false);
    return subscribeDashboardClientsForUser(user, (c) => {
      setClients(c);
      setClientsLoaded(true);
    });
  }, [user]);

  const clientScope = useMemo(
    () => user ? getDefaultClientScope(user, clients) : [],
    [user, clients],
  );

  useEffect(() => {
    setSchedulesLoaded(false);
    setTodosLoaded(false);
    const unsubs = [
      subscribeSchedulesByDateRangeForUser(todayStr, weekEndStr, user, clientScope, (s) => {
        setSchedules(s);
        setSchedulesLoaded(true);
      }),
      subscribeTodosByDateRangeForUser(todayStr, todayStr, user, clientScope, (t) => {
        setTodos(t);
        setTodosLoaded(true);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [todayStr, weekEndStr, user, clientScope]);

  const isLoading = !(clientsLoaded && schedulesLoaded && todosLoaded);

  return { clients, schedules, todos, isLoading, today, todayStr, weekEndStr };
}
