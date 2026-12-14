// src/features/dashboard/useDashboardOverview.ts
﻿"use client";

import { addDays, format, parseISO, startOfDay } from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";
import { findNextShift } from "@/domain/schedule/nextShift";
import { clientScopeKey, getAssignedClients, getDefaultClientScope } from "@/domain/access/permissions";
import { buildClientNameMap, withCurrentClientNames } from "@/domain/client/clientName";
import { buildPersonNameMap, withCurrentCoachNames, withCurrentWorkerNames } from "@/domain/shared/personName";
import { canEditScheduling, hasRole, isCoachOnlyUser, isWorkerOnlyUser, readsAsWorkerOnly } from "@/domain/access/roles";
import { useAuth } from "@/lib/auth-context";
import { fetchHouseCoachShiftsForCoaches } from "@/services/house-coach.service";
import { subscribeSchedulesByDateRangeForUser } from "@/services/schedule.service";
import { subscribeDashboardClientsForUser } from "@/services/client.service";
import { subscribeWorkers } from "@/services/worker-directory.service";
import { subscribeTodosByDateRangeForUser, toggleTodoDone } from "@/services/todo.service";
import type { AppUser, Client, HouseCoachShift, Schedule, Todo, Worker } from "@/types";
import { useVoucherBalances, type ClientVoucherBalances } from "./useVoucherBalances";

/**
 * 오늘 화면에 보일 내 주거코치 근무 — 오늘 시작한 것 + 어제 시작해 오늘 끝나는 근무(익일 종료).
 * 밤 근무(예: 20:00~익일 09:00) 중인 아침에 '오늘 근무 없음'으로 읽히지 않게 한다.
 */
export function pickTodayCoachShifts(shifts: HouseCoachShift[], todayStr: string): HouseCoachShift[] {
  return shifts
    .filter((shift) => shift.date === todayStr
      || (shift.date < todayStr && shift.isOvernightEnd && (shift.dayType ?? "work") === "work"))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

// 대상자 이름은 복사 저장돼 개명을 따라가지 않는다 — 현재 이름으로 바꾼다(규칙: domain/client/clientName.ts, 달력과 같다).
// 인력·주거코치 이름도 사본이다 — 디렉터리와 본인 이름이 현재 이름(설계 D3-04, 규칙: domain/shared/personName.ts).
// 개명이 없으면 원본 배열을 그대로 돌려주므로 뒤의 메모들이 헛돌지 않는다.
function useCurrentNames({ user, clients, workers, schedules, todos, coachShifts }: {
  user: AppUser | null; clients: Client[]; workers: Worker[]; schedules: Schedule[]; todos: Todo[]; coachShifts: HouseCoachShift[];
}) {
  const clientNameById = useMemo(() => buildClientNameMap(clients), [clients]);
  const personNameById = useMemo(
    () => buildPersonNameMap([...workers, user ? { id: user.uid, name: user.name } : null]),
    [workers, user],
  );
  const namedSchedules = useMemo(
    () => withCurrentWorkerNames(withCurrentClientNames(schedules, clientNameById), personNameById),
    [schedules, clientNameById, personNameById],
  );
  const namedTodos = useMemo(() => withCurrentClientNames(todos, clientNameById), [todos, clientNameById]);
  const namedCoachShifts = useMemo(() => withCurrentCoachNames(coachShifts, personNameById), [coachShifts, personNameById]);
  return { namedSchedules, namedTodos, namedCoachShifts };
}

/**
 * 오늘(+ 어제 시작한 밤 근무) 내 주거코치 근무를 **한 번** 읽는다 — `(coachId, date)` 인덱스, 읽기 = 그 근무 수(보통 0~2건).
 * 주거코치 역할이 있으면 겸직이어도 읽는다(설계 D9-03 — 겸직만 홈 1회에 +1쿼리). 역할이 없으면 읽지 않는다(그리지 않으므로).
 */
function useMyCoachShifts(uid: string | undefined, enabled: boolean, fromDate: string, toDate: string, onFail: () => void) {
  const [coachShifts, setCoachShifts] = useState<HouseCoachShift[]>([]);
  const [loaded, setLoaded] = useState(() => !enabled);
  useEffect(() => {
    if (!enabled || !uid) {
      setCoachShifts([]);
      setLoaded(true);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    fetchHouseCoachShiftsForCoaches([uid], fromDate, toDate)
      .then((rows) => { if (!cancelled) setCoachShifts(rows); })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("useDashboardOverview: 주거코치 근무 조회 실패", error);
        onFail();
      })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [enabled, uid, fromDate, toDate, onFail]);
  return { coachShifts, loaded };
}

/** 담당 대상자 카드의 숫자 — 오늘 시간(가산 포함)·이번 주 건수·오늘 기준 잔액(사회복지사 홈만, 설계 D6-11). */
function buildClientStats(
  clients: Client[],
  todaySchedules: Schedule[],
  weekSchedules: Schedule[],
  balances: Record<string, ClientVoucherBalances>,
): Record<string, ClientCardStats> {
  const stats: Record<string, ClientCardStats> = {};
  clients.forEach((client) => {
    stats[client.id] = { todayHours: 0, upcomingCount: 0, balances: balances[client.id] };
  });
  todaySchedules.forEach((schedule) => {
    if (stats[schedule.clientId]) stats[schedule.clientId].todayHours += schedule.hours + (schedule.bonusHours ?? 0);
  });
  weekSchedules.forEach((schedule) => {
    if (stats[schedule.clientId]) stats[schedule.clientId].upcomingCount += 1;
  });
  return stats;
}

export interface ClientCardStats {
  todayHours: number;
  upcomingCount: number;
  balances?: ClientVoucherBalances;
}

export function useDashboardOverview() {
  const { user, isAdmin } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [todosLoaded, setTodosLoaded] = useState(false);
  // 구독이 거부·실패했는지. 실패해도 로딩은 풀어야 한다 — 오류 콜백이 토스트만 띄우면 홈이
  // 스켈레톤에서 끝나지 않았다(A6-004, 주거코치+지원인력 겸직의 근무 구독 거부).
  const [loadFailed, setLoadFailed] = useState(false);
  // 주거코치 전용 계정은 대상자·근무·할일을 읽지 못한다 — 홈은 오늘 내 주거코치 근무만 그린다(A6-005).
  const isCoachOnly = isCoachOnlyUser(user);
  // 담당 지원인력 패널은 사회복지사(겸직 관리자 제외)에게만 노출 — 인력 디렉터리도 그때만 구독.
  const isStaffViewer = hasRole(user, "staff") && !hasRole(user, "admin");
  const today = useMemo(() => new Date(), []);
  const todayStr = format(today, "yyyy-MM-dd");
  const weekEndStr = format(addDays(today, 7), "yyyy-MM-dd");
  // 관리자 대시보드는 `todoBlock` + `scheduleBlock`만 그린다(DashboardView의 isAdmin 분기) —
  // 둘 다 **오늘** 기준이고, 주간 데이터를 쓰는 곳(대상자 카드의 upcomingCount·
  // 지원인력 통계·nextShift)은 관리자 화면에 없다. 그런데 조회는 스코프 없이 8일치였다
  // (관리자는 clientScope가 null이라 센터 전체 ≈1,600건). 그리는 범위로 좁힌다.
  const isAdminViewer = hasRole(user, "admin");
  const scheduleRangeEnd = isAdminViewer ? todayStr : weekEndStr;
  // 사회복지사 홈은 오늘 기준 잔액 때문에 1일부터 받는다 — 대상자-월 캐시라 같은 달이면 요청이 늘지 않는다(설계 D6-11).
  const scheduleRangeStart = isStaffViewer ? `${todayStr.slice(0, 8)}01` : todayStr;

  useEffect(() => {
    setClientsLoaded(false);
    return subscribeDashboardClientsForUser(user, (nextClients) => {
      setClients(nextClients);
      setClientsLoaded(true);
    }, () => {
      setLoadFailed(true);
      setClientsLoaded(true);
    });
  }, [user]);

  const showsCoachShifts = hasRole(user, "coach");
  const markLoadFailed = useCallback(() => setLoadFailed(true), []);
  const { coachShifts, loaded: coachShiftsLoaded } = useMyCoachShifts(
    user?.uid, showsCoachShifts, format(addDays(today, -1), "yyyy-MM-dd"), todayStr, markLoadFailed,
  );

  // 인력 디렉터리 — 사회복지사는 담당 지원인력 패널과 근무의 현재 이름, 관리자는 오늘 근무의 현재 이름(설계 D3-04 — 문서 1건, +1읽기).
  // 관리자 홈은 users 폴백을 켜지 않는다 — 디렉터리가 조각이면 이름은 사본으로 보인다(폴백은 인력 수만큼 읽는다).
  const subscribesDirectory = isStaffViewer || isAdminViewer;
  useEffect(() => {
    if (!subscribesDirectory) {
      setWorkers([]);
      return;
    }
    return subscribeWorkers(setWorkers);
  }, [subscribesDirectory]);

  // 스코프 배열은 매 렌더마다 새로 만들어진다. deps에 그대로 넣으면 clients 스냅샷 하나에도
  // 근무·할일 리스너가 재구독되어 결과 전량이 다시 과금되므로 내용 기반 키로 identity를 고정한다.
  const rawClientScope = user ? getDefaultClientScope(user, clients) : [];
  const scopeKey = clientScopeKey(rawClientScope);
  const clientScope = useMemo(
    () => rawClientScope,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 내용 기반 키로 배열 identity를 고정한다.
    [scopeKey],
  );

  useEffect(() => {
    setSchedulesLoaded(false);
    setTodosLoaded(false);
    const unsubscribeSchedules = subscribeSchedulesByDateRangeForUser(
      scheduleRangeStart,
      scheduleRangeEnd,
      user,
      clientScope,
      (nextSchedules) => {
        setSchedules(nextSchedules);
        setSchedulesLoaded(true);
      },
      () => {
        setLoadFailed(true);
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
      () => {
        setLoadFailed(true);
        setTodosLoaded(true);
      },
    );
    return () => {
      unsubscribeSchedules();
      unsubscribeTodos();
    };
  }, [clientScope, todayStr, user, scheduleRangeStart, scheduleRangeEnd]);

  const assignedClients = useMemo(() => getAssignedClients(user, clients), [clients, user]);

  const { namedSchedules, namedTodos, namedCoachShifts } = useCurrentNames({ user, clients, workers, schedules, todos, coachShifts });

  const todaySchedules = useMemo(
    () => namedSchedules
      .filter((schedule) => schedule.date === todayStr)
      .filter((schedule) => assignedClients.some((client) => client.id === schedule.clientId))
      .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [assignedClients, namedSchedules, todayStr],
  );
  const todayTodos = useMemo(
    () => namedTodos
      .filter((todo) => todo.date === todayStr)
      .filter((todo) => !todo.clientId || assignedClients.some((client) => client.id === todo.clientId)),
    [assignedClients, namedTodos, todayStr],
  );
  // ⚠️ 관리자는 조회 범위가 오늘까지라 이 값이 사실상 오늘분이다(관리자 화면이 주간 값을
  // 쓰지 않기 때문). 관리자 화면에 주간 지표를 새로 넣으려면 위 `scheduleRangeEnd`부터 되돌려야 한다.
  const weekSchedules = useMemo(() => {
    const weekEnd = addDays(today, 7);
    return namedSchedules.filter((schedule) => {
      const date = parseISO(schedule.date);
      return date >= startOfDay(today)
        && date <= weekEnd
        && assignedClients.some((client) => client.id === schedule.clientId);
    });
  }, [assignedClients, namedSchedules, today]);
  const voucherBalances = useVoucherBalances({ user, clients: assignedClients, schedules: namedSchedules, today: todayStr, enabled: isStaffViewer });
  const clientStats = useMemo(
    () => buildClientStats(assignedClients, todaySchedules, weekSchedules, voucherBalances),
    [assignedClients, todaySchedules, weekSchedules, voucherBalances],
  );

  // 담당 대상자에 연결된 지원인력(worker 역할) — assignedStaffIds ∩ worker 디렉터리. 중복 제거·이름순.
  const connectedWorkers = useMemo(() => {
    if (!isStaffViewer) return [];
    const assignedIds = new Set(assignedClients.flatMap((client) => client.assignedStaffIds ?? []));
    return workers
      .filter((worker) => hasRole(worker, "worker") && assignedIds.has(worker.id))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [assignedClients, workers, isStaffViewer]);

  const isWorkerOnly = isWorkerOnlyUser(user);
  // '다음 근무'는 지원인력 역할이 있고 관리자·사회복지사가 아니면(주거코치 겸직 포함 — 설계 D9-03). 근무가 본인 축으로만 읽히는
  // 사용자와 같은 술어라 weekSchedules가 곧 본인 근무다.
  const showsNextShift = readsAsWorkerOnly(user);
  const nextShift = useMemo(
    () => showsNextShift
      ? findNextShift(weekSchedules, todayStr, format(new Date(), "HH:mm"))
      : undefined,
    [showsNextShift, todayStr, weekSchedules],
  );
  const todayCoachShifts = useMemo(() => pickTodayCoachShifts(namedCoachShifts, todayStr), [namedCoachShifts, todayStr]);
  const handleTodoToggle = useCallback(async (id: string, isDone: boolean) => {
    await toggleTodoDone(id, isDone);
  }, []);

  return {
    isAdmin,
    today,
    clients,
    assignedClients,
    connectedWorkers,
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
    isStaffViewer,
    isCoachOnly,
    showsCoachShifts,
    showsNextShift,
    todayCoachShifts,
    nextShift,
    handleTodoToggle,
    loadFailed,
    /** 대상자 목록을 받았는지(실패도 받은 것으로 친다) — 담당 대상자로 만드는 바로 가기 주소가 이것을 기다린다. */
    clientsLoaded,
    isLoading: !(clientsLoaded && schedulesLoaded && todosLoaded && coachShiftsLoaded),
  };
}

