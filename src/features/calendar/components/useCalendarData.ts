// src/features/calendar/components/useCalendarData.ts
// UnifiedCalendar의 데이터 구독 계층을 분리한 훅. 월 범위 근무/할일/주거코치,
// 대상자/인력/코치 디렉터리, 공휴일, 활성 패턴을 구독하고(이월 계산용 과거 사용량 요약은 `useHistoricalUsage` — 홈과 같은 탭 저장 키)
// 파생값(visibleClientScope, holidaySet)까지 계산해 돌려준다.
// UnifiedCalendar에 있던 이펙트를 동작 그대로 옮긴 것으로, UI 상태는 다루지 않는다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { subscribeSchedulesByMonthForUser } from "@/services/schedule.service";
import { subscribeTodosByMonthForUser } from "@/services/todo.service";
import { subscribeHouseCoachConfig, subscribeHouseCoachShiftsByMonth } from "@/services/house-coach.service";
import { subscribeClientsForUser } from "@/services/client.service";
import { subscribeWorkers } from "@/services/worker-directory.service";
import { useCoachClientLookup } from "./useCoachClientLookup";
import { subscribeCalendarHolidays, buildHolidaySet } from "@/services/holiday.service";
import { subscribeActivePatterns } from "@/services/pattern.service";
import { clientScopeKey, getAssignedClients, getCalendarClientScope } from "@/domain/access/permissions";
import { useHistoricalUsage } from "../useHistoricalUsage";
import { hasAnyRole, hasRole, isCenterViewer, isCoachOnlyUser } from "@/domain/access/roles";
import type {
  AppUser, Client, Holiday, HouseCoachConfig, HouseCoachShift, Pattern, Schedule, Todo, Worker,
} from "@/types";

// 정본은 useHistoricalUsage — 테스트가 이 경로로 읽는다.
export { MONTHLY_USAGE_RETRY_MS } from "../useHistoricalUsage";

export function useCalendarData(
  user: AppUser | null,
  year: number,
  month: number,
  selectedClientIds: string[],
  /**
   * 이월 계산용 과거 근무(연초~전월)를 실제로 읽을지. 소비처(현황 패널·바우처 제안)가
   * 닫혀 있으면 false — 관리자 기준 한 번에 수만 건이 읽히므로 열 때만 가져온다.
   */
  loadHistorical: boolean,
  /**
   * 주거코치 레이어가 켜져 있는지. 코치 카드는 `layers.coach`가 켜졌을 때만 렌더되는데
   * (`UnifiedCalendar`의 `showCoach`), 구독은 조건 없이 걸려 있어 기본값(꺼짐) 그대로
   * 쓰는 사용자도 월 코치 근무를 매번 읽고 버렸다.
   */
  coachLayerOn: boolean,
) {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [coachShifts, setCoachShifts] = useState<HouseCoachShift[]>([]);
  const [coachConfig, setCoachConfig] = useState<HouseCoachConfig | null>(null);
  const [subscribedClients, setSubscribedClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [coaches, setCoaches] = useState<Worker[]>([]);
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [activePatterns, setActivePatterns] = useState<Pattern[]>([]);

  // 주거코치는 대상자를 **구독하지 않는다**(전체 명단을 가질 수 없다) — 검색으로 연 것만 쓴다.
  const coachLookup = useCoachClientLookup(isCoachOnlyUser(user));
  const clients = coachLookup.clients ?? subscribedClients;

  // 스코프 계산은 매번 새 배열을 반환한다. 그대로 deps에 넣으면 무관한 clients 스냅샷 하나에도
  // 근무·할일·주거코치 리스너가 통째로 재구독되어 결과 전량이 다시 과금된다.
  // 내용 기반 키로 identity를 고정해 실제 스코프가 바뀔 때만 재구독한다.
  const rawVisibleClientScope = user ? getCalendarClientScope(user, clients, selectedClientIds) : [];
  const visibleClientScopeKey = clientScopeKey(rawVisibleClientScope);
  const visibleClientScope = useMemo(
    () => rawVisibleClientScope,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 내용 기반 키로 배열 identity를 고정한다.
    [visibleClientScopeKey],
  );

  // 담당 대상자 id 목록의 내용 키 — 패턴/디렉터리 구독 재구독 조건을 identity가 아닌 내용으로 좁힌다.
  const assignedClientIdsKey = user
    ? getAssignedClients(user, clients).map((client) => client.id).sort().join(",")
    : "";

  // 근무·할일 구독. `visibleClientScope`가 비면 구독 헬퍼가 쿼리 없이 `[]`를 콜백하므로
  // 대상자를 고르기 전에는 읽기가 **한 건도** 나가지 않는다(달력도 그때는 아무것도 그리지 않는다).
  useEffect(() => {
    setSchedulesLoaded(false);
    const unsubs = [
      subscribeSchedulesByMonthForUser(year, month, user, visibleClientScope, (s) => {
        setSchedules(s);
        setSchedulesLoaded(true);
      }),
      subscribeTodosByMonthForUser(year, month, user, visibleClientScope, setTodos),
    ];
    return () => unsubs.forEach((u) => u());
  }, [year, month, user, visibleClientScope]);

  // 주거코치 근무는 **레이어를 켰을 때만** 읽는다. 카드가 `layers.coach`로만 렌더되므로
  // 꺼져 있으면 결과를 전부 버리게 된다(기본값이 꺼짐이라 대부분의 세션이 그랬다).
  useEffect(() => {
    if (!isCenterViewer(user) || !coachLayerOn) {
      setCoachShifts([]);
      return;
    }
    return subscribeHouseCoachShiftsByMonth(year, month, setCoachShifts);
  }, [year, month, user, coachLayerOn]);

  // 근무 코드 프리셋(모달 프리셋 선택용) — rules상 admin/staff/coach만 읽을 수 있다.
  // 문서 1건이라 레이어와 무관하게 유지한다(코치 근무 편집 모달이 레이어와 별개로 열린다).
  useEffect(() => {
    if (!isCenterViewer(user)) {
      setCoachConfig(null);
      return;
    }
    return subscribeHouseCoachConfig(setCoachConfig);
  }, [user]);

  useEffect(() => {
    return subscribeClientsForUser(user, setSubscribedClients);
  }, [user]);

  // 인력 디렉터리 — 담당 대상자와 무관하다. 패턴 구독과 한 이펙트에 묶여 있어
  // `assignedClientIdsKey`가 바뀔 때마다 디렉터리(≈150건)까지 함께 재구독=재과금됐다.
  useEffect(() => {
    if (!isCenterViewer(user)) {
      setWorkers([]);
      setCoaches([]);
      return;
    }
    // users 원본 폴백은 admin만 — rules가 users 목록을 admin에게만 연다(B5-003).
    return subscribeWorkers((all) => {
      setWorkers(all.filter((w) => hasRole(w, "worker")));
      setCoaches(all.filter((w) => hasRole(w, "coach")));
    }, { usersFallback: hasRole(user, "admin") });
  }, [user]);

  useEffect(() => {
    if (!hasAnyRole(user, ["admin", "staff"])) {
      setActivePatterns([]);
      return;
    }
    const assignedClientIds = hasRole(user, "admin")
      ? undefined
      : assignedClientIdsKey.split(",").filter(Boolean);
    return subscribeActivePatterns(
      setActivePatterns,
      assignedClientIds ? { role: "staff", assignedClients: assignedClientIds } : undefined,
    );
    // clients 배열 identity가 아니라 담당 대상자 목록의 "내용"이 바뀔 때만 재구독한다.
  }, [user, assignedClientIdsKey]);

  useEffect(() => {
    // 월말 익일 근무의 가산 귀속과 이월 계산에는 이전 연도 공휴일도 필요하다.
    // 연 단위 색인 문서로 2건만 읽는다(낱개로 읽으면 연 15~20건 × 2년 × 사용자 수가 된다).
    return subscribeCalendarHolidays(year - 1, year, setHolidays);
  }, [year]);

  const holidaySet = useMemo(() => buildHolidaySet(holidays), [holidays]);

  const historical = useHistoricalUsage(user, year, month, loadHistorical);

  return {
    schedules,
    todos,
    /** 주거코치용 대상자 검색. 다른 역할은 undefined(구독한 목록을 그대로 쓴다). */
    searchClients: coachLookup.searchClients,
    coachShifts,
    coachConfig,
    clients,
    workers,
    coaches,
    holidays,
    holidaySet,
    activePatterns,
    schedulesLoaded,
    ...historical,
    visibleClientScope,
  };
}

export type CalendarData = ReturnType<typeof useCalendarData>;
