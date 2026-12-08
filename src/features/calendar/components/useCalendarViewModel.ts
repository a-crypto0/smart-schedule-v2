// src/features/calendar/components/useCalendarViewModel.ts
// 달력이 그리는 값 전부 — 6주 그리드, 권한 필터, 화면 필터, 날짜별 버킷, 범례, 인쇄 머리글, 색.
//
// UnifiedCalendar 본문에 파생 `useMemo`가 20개 가까이 늘어서 있어, 컴포넌트를 읽어도
// "무엇을 그리는가"와 "무엇을 실행하는가"가 구분되지 않았다. 입력(데이터·권한·필터·설정)을
// 받아 그릴 값만 돌려주는 계층으로 분리했다(동작 불변 — 순서·의존 배열 그대로).
//
// 입력이 많은 것은 감추지 않는다: 달력 화면이 실제로 이만큼에 의존한다는 뜻이다.
"use client";
import { useMemo } from "react";
import { startOfMonth, startOfWeek, addDays } from "date-fns";
import { filterSchedulesForUser, getViewableClients, isClientAssignedTo, isTimeOverlap } from "@/domain/access/permissions";
import { canReadAllClients, hasRole, isWorkerOnlyUser } from "@/domain/access/roles";
import { buildAdjustmentChecker } from "@/domain/voucher/patternDeviation";
import { findLonePairSupportIds } from "@/domain/schedule/pairSupport";
import { matchesCalendarFilter, matchesWorkerAndServiceFilter } from "@/domain/schedule/calendarFilter";
import { buildClientNameMap, withCurrentClientNames } from "@/domain/client/clientName";
import { buildPersonNameMap, withCurrentCoachNames, withCurrentWorkerNames } from "@/domain/shared/personName";
import { bucketItemsByDate, bucketSchedulesByCalendarDate } from "@/features/calendar/components/helpers/calendarBuckets";
import { filterTodosForClientSelection } from "@/domain/schedule/todoFilters";
import { aggregateWorkerSchedules } from "@/domain/schedule/summaryAggregation";
import { getScheduleNameMode } from "@/features/calendar/components/helpers/scheduleDisplay";
import { buildWorkerColorMap } from "@/features/calendar/components/helpers/workerColors";
import { buildWorkerFilterOptions } from "@/features/calendar/components/helpers/workerFilterOptions";
import { buildTodoClientColorMap } from "./helpers/clientColors";
import type { AppUser, Client, HouseCoachShift, Pattern, Schedule, Todo, Worker } from "@/types";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";

interface Options {
  user: AppUser | null;
  clients: Client[];
  workers: Worker[];
  coaches: Worker[];
  todos: Todo[];
  coachShifts: HouseCoachShift[];
  /** 시나리오 모드면 스냅샷, 아니면 실제 근무 */
  effectiveSchedules: Schedule[];
  activePatterns: Pattern[];
  holidaySet: Set<string>;
  currentDate: Date;
  year: number;
  month: number;
  monthPrefix: string;
  selectedClientIds: string[];
  filterWorkers: string[];
  /** 서비스 필터. 비어 있으면 전체 */
  filterServices: string[];
  isWorkerOnly: boolean;
  canViewCenterWideTodos: boolean;
  colorBy: "service" | "worker";
}

// 대상자 이름은 근무·할일 문서에 **복사 저장**돼 개명을 따라가지 않는다 — 규칙: domain/client/clientName.ts.
// 하위 컴포넌트(ScheduleCard·AgendaView·MatrixView·CalendarCell)는 일부러 `clients`를 받지 않으므로,
// **모든 근무 데이터가 지나는 이 한 곳에서** 현재 이름으로 갈아끼우면 카드·아젠다·매트릭스·요약·
// 인쇄·CSV·지난달 복사가 전부 따라온다.
// ⚠️ 개명이 없으면 `withCurrentClientNames`가 원본 배열을 그대로 돌려준다 — 뷰 모델의 메모들이
// 이 배열을 의존 배열로 쓰기 때문에, 새 배열을 만들면 평상시에도 달력 전체가 다시 그려지고
// 검증 조회 effect까지 다시 돈다(읽기 예산에 그대로 얹힌다).
// 인력·주거코치 이름도 사본이다 — 같은 자리에서 현재 이름으로(설계 D3-04, 규칙: domain/shared/personName.ts). 현재 이름은
// 이미 구독하는 디렉터리와 로그인한 본인 이름이다(읽기 0 — 디렉터리를 못 읽는 지원인력도 본인 근무는 현재 이름).
function useCurrentNames({
  user, clients, workers, coaches, effectiveSchedules: rawEffectiveSchedules, coachShifts: rawCoachShifts, todos: rawTodos,
}: Pick<Options, "user" | "clients" | "workers" | "coaches" | "effectiveSchedules" | "coachShifts" | "todos">) {
  const clientNameById = useMemo(() => buildClientNameMap(clients), [clients]);
  const personNameById = useMemo(
    () => buildPersonNameMap([...workers, ...coaches, user ? { id: user.uid, name: user.name } : null]),
    [workers, coaches, user],
  );
  const effectiveSchedules = useMemo(
    () => withCurrentWorkerNames(withCurrentClientNames(rawEffectiveSchedules, clientNameById), personNameById),
    [rawEffectiveSchedules, clientNameById, personNameById],
  );
  const coachShifts = useMemo(
    () => withCurrentCoachNames(rawCoachShifts, personNameById),
    [rawCoachShifts, personNameById],
  );
  const todos = useMemo(
    () => withCurrentClientNames(rawTodos, clientNameById),
    [rawTodos, clientNameById],
  );
  return { effectiveSchedules, coachShifts, todos };
}

export function useCalendarViewModel({
  user, clients, workers, coaches, todos: rawTodos, coachShifts: rawCoachShifts,
  effectiveSchedules: rawEffectiveSchedules, activePatterns,
  holidaySet, currentDate, year, month, monthPrefix, selectedClientIds, filterWorkers,
  filterServices, isWorkerOnly, canViewCenterWideTodos, colorBy,
}: Options) {
  const { effectiveSchedules, coachShifts, todos } = useCurrentNames({
    user, clients, workers, coaches, effectiveSchedules: rawEffectiveSchedules, coachShifts: rawCoachShifts, todos: rawTodos,
  });

  const gridDates = useMemo<Date[]>(() => {
    const dates: Date[] = [];
    const monthStart = startOfMonth(currentDate);
    const calStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    for (let i = 0; i < 42; i++) dates.push(addDays(calStart, i));
    return dates;
  }, [currentDate]);

  const workerSchedules = useMemo(
    () => hasRole(user, "worker") ? effectiveSchedules.filter((s) => s.workerId === user!.uid) : [],
    [effectiveSchedules, user]
  );

  const monthlySchedules = useMemo(
    () => effectiveSchedules.filter((schedule) => schedule.date.startsWith(monthPrefix)),
    [effectiveSchedules, monthPrefix]
  );

  // 권한 기반 필터링된 일정 (시나리오 모드면 스냅샷 기준)
  // admin 전체 / 순수 지원인력은 본인 근무 / 그 밖은 열람 가능한(담당 ∪ 팀) 대상자 — 시나리오 복제 원본과 같은 함수.
  const authFilteredSchedules = useMemo(
    () => filterSchedulesForUser(user, effectiveSchedules, clients),
    [effectiveSchedules, user, clients],
  );

  const authFilteredTodos = useMemo(() => {
    if (!user) return [];
    if (canReadAllClients(user)) {
      return todos; // admin: 모든 할일 조회 가능
    }
    if (isWorkerOnlyUser(user)) {
      // 순수 지원인력: 담당 대상자의 할일 중 근무시간과 겹치는 것만
      return todos.filter((t) => {
        const isAssigned = t.clientId && clients.some(
          (c) => c.id === t.clientId && isClientAssignedTo(c, user.uid)
        );
        if (!isAssigned) return false;
        return isTimeOverlap(workerSchedules, t.startTime, t.endTime);
      });
    }
    // 사회복지사: 센터 공통(clientId 없음) + 담당 ∪ 팀 대상자 할일
    const viewableIds = new Set(getViewableClients(user, clients).map((c) => c.id));
    return todos.filter((t) => !t.clientId || viewableIds.has(t.clientId));
  }, [todos, user, clients, workerSchedules]);

  const filteredSchedules = useMemo(
    () => {
      // worker는 대상자 선택 UI가 없으므로 미선택 시 본인 일정 전체 표시
      // (구독이 이미 본인 일정만 수신 — staff/admin의 빈 선택 동작은 불변)
      // 화면 필터 3축은 이달 삭제·지난달 복사와 같은 술어다(calendarFilter).
      if (selectedClientIds.length === 0) {
        if (!isWorkerOnly) return [];
        // 지원인력 본인 화면은 서비스 축만 본다 — 인력 필터 UI가 없다(예전 식 그대로).
        return authFilteredSchedules.filter((s) => matchesWorkerAndServiceFilter(s, { workerIds: [], services: filterServices }));
      }
      const filter = { clientIds: selectedClientIds, workerIds: filterWorkers, services: filterServices };
      return authFilteredSchedules.filter((s) => matchesCalendarFilter(s, filter));
    },
    [authFilteredSchedules, filterWorkers, filterServices, selectedClientIds, isWorkerOnly]
  );
  // 달력에는 실제 근무(누가 몇시~몇시)만 표시 — 주휴/연차/교육 마커는 제외한다.
  const filteredCoachShifts = useMemo(
    () => coachShifts
      .filter((s) => (s.dayType ?? "work") === "work")
      .filter((s) => filterWorkers.length === 0 || filterWorkers.includes(s.coachId)),
    [coachShifts, filterWorkers]
  );

  const schedulesByDate = useMemo(
    () => bucketSchedulesByCalendarDate(filteredSchedules, (a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredSchedules],
  );

  // 패턴을 벗어난 "조정된" 근무 id 집합 — 달력/아젠다/매트릭스에서 굵은 테두리로 강조.
  const adjustedScheduleIds = useMemo(() => {
    const isAdjusted = buildAdjustmentChecker(activePatterns, year, month, holidaySet);
    return new Set(filteredSchedules.filter(isAdjusted).map((s) => s.id));
  }, [filteredSchedules, activePatterns, year, month, holidaySet]);

  // 2인 동시 지원 표시가 있는데 짝이 없는 근무 — 화면 필터(인력·서비스)로 짝이 가려져도 오판하지 않게
  // 필터 전 목록으로 판정한다. 지원인력 본인 화면은 남의 근무가 없어 판정할 수 없으므로 건너뛴다.
  const lonePairScheduleIds = useMemo(
    () => (isWorkerOnly || isWorkerOnlyUser(user) ? new Set<string>() : findLonePairSupportIds(authFilteredSchedules)),
    [authFilteredSchedules, isWorkerOnly, user],
  );

  const scheduleNameMode = useMemo(
    () => getScheduleNameMode(isWorkerOnly, selectedClientIds.length),
    [isWorkerOnly, selectedClientIds],
  );

  // 인쇄 시 "시간만 크게" 모드: **지원인력 1명을 선택해 인쇄할 때만** 이름을 숨기고 시간만 크게 낸다
  // (그 인력의 개인 근무표라 이름이 반복되어 무의미). 대상자를 선택해 인쇄하면 누가 오는지가 중요하므로
  // 이름(지원인력명)과 시간을 함께 표시한다 — 대상자가 1명이어도 숨기지 않는다.
  const printTimeOnly = filterWorkers.length === 1;

  // 할일 카드는 항상 담당 대상자별 색으로 구분한다(대상자 1명만 보는 화면에서도 유지).
  const todoColorByClient = true;

  const legendServices = useMemo(() => {
    const present = new Set(filteredSchedules.map((s) => s.service));
    return SERVICE_NAMES.filter((s) => present.has(s));
  }, [filteredSchedules]);

  const visibleTodos = useMemo(
    () => {
      // worker 미선택 폴백: 본인 근무와 연동된 할일 전체 (filteredSchedules와 동일 규칙)
      if (isWorkerOnly && selectedClientIds.length === 0) return authFilteredTodos;
      return filterTodosForClientSelection(authFilteredTodos, selectedClientIds, canViewCenterWideTodos);
    },
    [authFilteredTodos, canViewCenterWideTodos, selectedClientIds, isWorkerOnly],
  );

  // 대상자 → 색 인덱스 맵을 순서대로 배정해 선택한 대상자끼리 색이 겹치지 않게 한다(해시 충돌 제거).
  // 선택이 있으면 선택 대상자 기준, 없으면(worker 등) 화면에 보이는 할일의 대상자 기준.
  const todoClientColorMap = useMemo(
    () => buildTodoClientColorMap(
      selectedClientIds.length > 0 ? selectedClientIds : visibleTodos.map((t) => t.clientId),
    ),
    [selectedClientIds, visibleTodos],
  );

  const todosByDate = useMemo(
    () => bucketItemsByDate(visibleTodos, (a, b) => {
      const byStart = (a.startTime ?? "").localeCompare(b.startTime ?? "");
      if (byStart !== 0) return byStart;
      return a.content.localeCompare(b.content, "ko");
    }),
    [visibleTodos],
  );

  const coachShiftsByDate = useMemo(
    () => bucketItemsByDate(filteredCoachShifts, (a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredCoachShifts],
  );

  // 이름 조회용 전체 목록(인쇄 제목·이달 삭제 요약) — 여기서 사람을 빼면 이름이 안 나온다.
  const allWorkers = useMemo(
    () => buildWorkerFilterOptions({
      workers, coaches, clients, selectedClientIds: [], monthSchedules: [], selectedWorkerIds: [],
    }),
    [workers, coaches, clients],
  );
  // 툴바 "지원인력" 필터에 넣을 목록 — 대상자를 골랐으면 그 대상자와 관계있는 인력만.
  const filterableWorkers = useMemo(
    () => buildWorkerFilterOptions({
      workers, coaches, clients, selectedClientIds,
      monthSchedules: authFilteredSchedules,
      selectedWorkerIds: filterWorkers,
    }),
    [workers, coaches, clients, selectedClientIds, authFilteredSchedules, filterWorkers],
  );

  // 인쇄 제목 괄호에 붙일 이름 — **지원인력을 1명 선택했으면 지원인력명이 우선**이다
  // (그 인력의 개인 근무표이므로). 인력을 좁히지 않았고 대상자가 1명이면 대상자명.
  const printTitleName = useMemo(() => {
    if (filterWorkers.length === 1) {
      return allWorkers.find((w) => w.id === filterWorkers[0])?.name
        ?? filteredSchedules.find((s) => s.workerId === filterWorkers[0])?.workerName;
    }
    const clientIds = new Set(filteredSchedules.map((s) => s.clientId));
    if (clientIds.size === 1) {
      const onlyId = [...clientIds][0];
      return clients.find((c) => c.id === onlyId)?.name
        ?? filteredSchedules.find((s) => s.clientId === onlyId)?.clientName;
    }
    if (selectedClientIds.length === 1) {
      return clients.find((c) => c.id === selectedClientIds[0])?.name;
    }
    return undefined;
  }, [filteredSchedules, clients, selectedClientIds, filterWorkers, allWorkers]);

  // 인쇄 헤더 우측의 작은 현황 — "지원인력 본인 것만". 본인 화면(worker)이면 본인,
  // 사회복지사·관리자가 지원인력 1명만 필터했으면 그 인력의 이번 달 근무 요약을 낸다.
  const printWorkerSummary = useMemo(() => {
    const targetId = isWorkerOnly ? user?.uid : filterWorkers.length === 1 ? filterWorkers[0] : undefined;
    if (!targetId) return undefined;
    const workerName = allWorkers.find((w) => w.id === targetId)?.name
      ?? filteredSchedules.find((s) => s.workerId === targetId)?.workerName
      ?? "";
    // 급여 월 귀속과 동일하게 시작일(문서 date)이 이번 달인 근무만 집계한다.
    const summary = aggregateWorkerSchedules(
      filteredSchedules.filter((s) => s.date.startsWith(monthPrefix)),
      targetId,
    );
    if (summary.totalCount === 0) return undefined;
    return { workerName, summary };
  }, [isWorkerOnly, user?.uid, filterWorkers, allWorkers, filteredSchedules, monthPrefix]);

  // 지원인력별 색: 한 대상자의 담당 인력끼리는 서로 다른 색을 받도록 대상자 그룹 단위로 배정한다
  // (대상자 간에는 색이 겹칠 수 있음). 서비스 모드면 undefined.
  const workerColorMap = useMemo(() => {
    const workerIds = workers.map((w) => w.id);
    const workerIdSet = new Set(workerIds);
    const groups = clients.map((c) => (c.assignedStaffIds ?? []).filter((id) => workerIdSet.has(id)));
    return buildWorkerColorMap(workerIds, groups);
  }, [workers, clients]);
  const workerColorsForCards = colorBy === "worker" ? workerColorMap : undefined;
  const visibleWorkerLegend = useMemo(() => {
    if (colorBy !== "worker") return [];
    const byId = new Map<string, string>();
    filteredSchedules.forEach((s) => { if (!byId.has(s.workerId)) byId.set(s.workerId, s.workerName); });
    return [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [colorBy, filteredSchedules]);

  return {
    // 개명 반영이 끝난 원본 — 달력 밖 소비처(현황 독·이달 삭제)가 같은 이름을 쓰도록 함께 낸다.
    namedSchedules: effectiveSchedules, namedTodos: todos,
    gridDates, workerSchedules, monthlySchedules,
    authFilteredSchedules, authFilteredTodos,
    filteredSchedules, filteredCoachShifts,
    schedulesByDate, todosByDate, coachShiftsByDate,
    adjustedScheduleIds, lonePairScheduleIds, scheduleNameMode, printTimeOnly, todoColorByClient,
    legendServices, visibleTodos, todoClientColorMap,
    allWorkers, filterableWorkers, printTitleName, printWorkerSummary,
    workerColorMap, workerColorsForCards, visibleWorkerLegend,
  };
}

export type CalendarViewModel = ReturnType<typeof useCalendarViewModel>;
