// src/components/calendar/useCalendarData.ts
// UnifiedCalendar의 데이터 구독 계층을 분리한 훅. 월 범위 근무/할일/주거코치,
// 대상자/인력/코치 디렉터리, 공휴일, 활성 패턴, 이월 계산용 과거 근무(세션 캐시)를
// 구독하고 파생값(visibleClientScope, holidaySet)까지 계산해 돌려준다.
// UnifiedCalendar에 있던 이펙트를 동작 그대로 옮긴 것으로, UI 상태는 다루지 않는다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { format, endOfMonth } from "date-fns";
import {
  subscribeSchedulesByMonthForUser,
  fetchSchedulesByDateRangeForUser,
} from "@/services/schedule.service";
import { subscribeTodosByMonthForUser } from "@/services/todo.service";
import { subscribeHouseCoachConfig, subscribeHouseCoachShiftsByMonth } from "@/services/house-coach.service";
import { subscribeClientsForUser, subscribeWorkers } from "@/services/settings.service";
import { subscribeHolidays, buildHolidaySet } from "@/services/holiday.service";
import { subscribeActivePatterns } from "@/services/pattern.service";
import { getAssignedClients, getVisibleClientScope, historicalCacheKey } from "@/domain/access/permissions";
import { canReadAllClients, hasAnyRole, hasRole } from "@/domain/access/roles";
import {
  readHistoricalScheduleCache,
  SCHEDULE_HISTORY_INVALIDATED_EVENT,
  writeHistoricalScheduleCache,
} from "@/utils/scheduleHistoryCache";
import type {
  AppUser, Client, Holiday, HouseCoachConfig, HouseCoachShift, Pattern, Schedule, Todo, Worker,
} from "@/types";

export function useCalendarData(
  user: AppUser | null,
  year: number,
  month: number,
  selectedClientIds: string[],
) {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [coachShifts, setCoachShifts] = useState<HouseCoachShift[]>([]);
  const [coachConfig, setCoachConfig] = useState<HouseCoachConfig | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [activePatterns, setActivePatterns] = useState<Pattern[]>([]);
  const [historicalSchedules, setHistoricalSchedules] = useState<Schedule[]>([]);
  const [historicalLoadedFor, setHistoricalLoadedFor] = useState<string>("");

  const visibleClientScope = useMemo(
    () => user ? getVisibleClientScope(user, clients, selectedClientIds) : [],
    [user, clients, selectedClientIds],
  );

  useEffect(() => {
    setSchedulesLoaded(false);
    const unsubs = [
      subscribeSchedulesByMonthForUser(year, month, user, visibleClientScope, (s) => {
        setSchedules(s);
        setSchedulesLoaded(true);
      }),
      subscribeTodosByMonthForUser(year, month, user, visibleClientScope, setTodos),
    ];
    if (canReadAllClients(user)) {
      unsubs.push(subscribeHouseCoachShiftsByMonth(year, month, setCoachShifts));
    } else {
      setCoachShifts([]);
    }
    return () => unsubs.forEach((u) => u());
  }, [year, month, user, visibleClientScope]);

  // 근무 코드 프리셋(모달 프리셋 선택용) — rules상 admin/staff/coach만 읽을 수 있다
  useEffect(() => {
    if (!canReadAllClients(user)) {
      setCoachConfig(null);
      return;
    }
    return subscribeHouseCoachConfig(setCoachConfig);
  }, [user]);

  useEffect(() => {
    return subscribeClientsForUser(user, setClients);
  }, [user]);

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    if (canReadAllClients(user)) {
      unsubs.push(
        subscribeWorkers((all) => {
          setWorkers(all.filter((w) => hasRole(w, "worker")));
          setCoaches(all.filter((w) => hasRole(w, "coach")));
        }),
      );
    } else {
      setWorkers([]);
      setCoaches([]);
    }
    if (hasAnyRole(user, ["admin", "staff"])) {
      const assignedClientIds = hasRole(user, "admin")
        ? undefined
        : getAssignedClients(user, clients).map((client) => client.id);
      unsubs.push(subscribeActivePatterns(
        setActivePatterns,
        assignedClientIds ? { role: "staff", assignedClients: assignedClientIds } : undefined,
      ));
    } else {
      setActivePatterns([]);
    }
    return () => unsubs.forEach((u) => u());
  }, [user, clients]);

  useEffect(() => {
    // 월말 익일 근무의 가산 귀속과 이월 계산에는 이전 연도 공휴일도 필요하다.
    // 공휴일 문서는 연간 수십 건 규모이므로 전체를 한 번 구독해 연 경계 누락을 막는다.
    return subscribeHolidays(setHolidays);
  }, []);

  const holidaySet = useMemo(() => buildHolidaySet(holidays), [holidays]);

  useEffect(() => {
    setHistoricalSchedules([]);
    setHistoricalLoadedFor("");
  }, [user?.uid, user?.role]);

  useEffect(() => {
    const invalidate = () => {
      setHistoricalSchedules([]);
      setHistoricalLoadedFor("");
    };
    window.addEventListener(SCHEDULE_HISTORY_INVALIDATED_EVENT, invalidate);
    return () => window.removeEventListener(SCHEDULE_HISTORY_INVALIDATED_EVENT, invalidate);
  }, []);

  // 이월 계산용 연초~전월 데이터 — 월 변경 시 일회성 로드 (세션 내 캐시)
  useEffect(() => {
    if (!user) {
      setHistoricalSchedules([]);
      return;
    }
    // 이월 데이터 시작일: 기본 연초.
    // 단, 활동지원 이월 사이클이 전년도에 시작한 대상자가 있으면(이번달 < 시작월)
    // 그 시점까지 포함해 연도 경계 이월을 정확히 계산한다.
    let historyStart = `${year}-01-01`;
    for (const c of clients) {
      const sm = c.활동지원CarryoverStartMonth ?? 1;
      if (month < sm) {
        const candidate = `${year - 1}-${String(sm).padStart(2, "0")}-01`;
        if (candidate < historyStart) historyStart = candidate;
      }
    }
    const needsCrossYearHistory = historyStart < `${year}-01-01`;

    const key = historicalCacheKey(user, year, month, visibleClientScope)
      + (needsCrossYearHistory ? `-cy${historyStart}` : "");
    if (historicalLoadedFor === key) return;
    if (month === 1 && !needsCrossYearHistory) {
      setHistoricalSchedules([]);
      setHistoricalLoadedFor(key);
      return;
    }
    const cached = readHistoricalScheduleCache(sessionStorage, key);
    if (cached) {
      setHistoricalSchedules(cached);
      setHistoricalLoadedFor(key);
      return;
    }
    const endMonth = month - 1;
    const endDate = format(endOfMonth(new Date(year, endMonth - 1)), "yyyy-MM-dd");
    fetchSchedulesByDateRangeForUser(historyStart, endDate, user, visibleClientScope)
      .then((data) => {
        try { writeHistoricalScheduleCache(sessionStorage, key, data); } catch { /* quota */ }
        setHistoricalSchedules(data);
        setHistoricalLoadedFor(key);
      })
      .catch(() => {
        setHistoricalSchedules([]);
        setHistoricalLoadedFor(key);
      });
  }, [year, month, historicalLoadedFor, user, visibleClientScope, clients]);

  return {
    schedules,
    todos,
    coachShifts,
    coachConfig,
    clients,
    workers,
    coaches,
    holidays,
    holidaySet,
    activePatterns,
    schedulesLoaded,
    historicalSchedules,
    visibleClientScope,
  };
}
