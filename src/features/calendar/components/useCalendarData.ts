// src/features/calendar/components/useCalendarData.ts
// UnifiedCalendar의 데이터 구독 계층을 분리한 훅. 월 범위 근무/할일/주거코치,
// 대상자/인력/코치 디렉터리, 공휴일, 활성 패턴, 이월 계산용 과거 사용량 요약(세션 캐시)을
// 구독하고 파생값(visibleClientScope, holidaySet)까지 계산해 돌려준다.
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
import { clientScopeKey, getAssignedClients, getCalendarClientScope, historicalCacheKey } from "@/domain/access/permissions";
import { fetchMonthlyUsage } from "@/services/monthly-usage.service";
import { describeOperationError } from "@/utils/operationError";
import toast from "react-hot-toast";
import { filterMonthlyUsageBefore, monthlyUsageToSchedules } from "@/domain/schedule/monthlyUsage";
import { canEditScheduling, hasAnyRole, hasRole, isCenterViewer, isCoachOnlyUser } from "@/domain/access/roles";
import {
  readHistoricalScheduleCache,
  SCHEDULE_HISTORY_INVALIDATED_EVENT,
  writeHistoricalScheduleCache,
} from "@/utils/scheduleHistoryCache";
import type {
  AppUser, Client, Holiday, HouseCoachConfig, HouseCoachShift, Pattern, Schedule, Todo, Worker,
} from "@/types";

/**
 * 이월 요약이 아직 계산 중(`pendingMonths`)일 때 다시 묻는 간격. 서버는 요청마다 재계산을 예산만큼만
 * 하고(A3-004) 계산한 달을 캐시에 남기므로, 다시 물을 때마다 남은 달이 줄어든다.
 */
export const MONTHLY_USAGE_RETRY_MS = 1500;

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
  const [historicalSchedules, setHistoricalSchedules] = useState<Schedule[]>([]);
  const [historicalLoadedFor, setHistoricalLoadedFor] = useState<string>("");
  // 이월 이력(`/api/reports/monthly-usage`)은 근무를 짜는 사람(admin·staff)만 받는다 — 서버 라우트와
  // **같은 술어**다. 주거코치·지원인력은 요청하지 않는다: 예전에는 현황을 열 때마다 403과
  // '지난 근무를 불러오지 못해…' 토스트를 봤다(A3-003). 이 값이 false면 소비처가 이월 없이 계산한다
  // (빈 이력으로 계산하면 이월이 부풀어 오른다 — `ClientMonthSummaryInput.historicalUnavailable`).
  const historicalAvailable = canEditScheduling(user);
  // 이월 이력 조회가 실패했는지. ⚠️ 실패를 빈 배열로 두면 이월이 **부풀어 오른다** —
  // 과거 월 사용량이 0으로 잡혀 월 배정이 그대로 잔여로 누적되기 때문이다
  // (복지부 180h·8월 시작이면 10월 이월이 360h로 나온다). 숫자를 조용히 틀리게
  // 보여주는 대신 소비처가 경고할 수 있게 실패를 노출한다.
  const [historicalLoadFailed, setHistoricalLoadFailed] = useState(false);
  // 서버가 이월 요약을 아직 다 계산하지 못했다(공휴일 수정 직후 등 — A3-004). 부분 결과는 쓰지 않으므로
  // 이 동안 이력은 '불러오는 중'이고(historicalLoading), 소비처는 이월 없이 계산하거나 적용을 막는다.
  const [historicalPending, setHistoricalPending] = useState(false);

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

  // 이월 계산용 과거 사용량 — 서버 집계 요약 1건으로 받는다.
  // (예전에는 연초~전월 근무를 통째로 읽어 관리자 기준 한 번에 수만 건이 나갔다.
  //  요약은 (대상자 × 서비스 × 월) 합계라 carryover 계산 결과는 동일하다 —
  //  monthlyUsage.test.ts가 원본 대비 동일성을 고정한다.)
  useEffect(() => {
    if (!user || !loadHistorical || !historicalAvailable) {
      // 소비처(현황·바우처 제안)가 닫혀 있거나 이 역할이 받지 않으면 아예 읽지 않는다.
      if (!user) setHistoricalSchedules([]);
      return;
    }
    const key = historicalCacheKey(user, year, month);
    if (historicalLoadedFor === key) return;

    const cached = readHistoricalScheduleCache(sessionStorage, key);
    if (cached) {
      setHistoricalSchedules(cached);
      setHistoricalLoadedFor(key);
      setHistoricalLoadFailed(false);
      setHistoricalPending(false);
      return;
    }
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let previousPending = Number.POSITIVE_INFINITY;
    const load = () => {
      // 이월은 "전월까지"만 쓴다 — 당월을 서버 조립에서 빼면 당월 저장이 캐시를 깨지 않는다.
      fetchMonthlyUsage(year, { throughMonth: month })
        .then(({ entries, pendingMonths }) => {
          if (cancelled) return;
          if (pendingMonths.length > 0) {
            // 서버가 요청 예산만큼만 계산하고 나머지 달을 미뤘다(A3-004). ⚠️ 부분 결과를 쓰면 빠진 달이 사용 0으로
            // 잡혀 이월이 **부푼다** — 버리고(세션 캐시에도 남기지 않는다) 잠시 뒤 다시 물어 이어 받는다.
            // 남은 달이 줄지 않으면(캐시 쓰기 실패 등) 같은 달을 되풀이해 읽으므로 실패로 끝낸다.
            if (pendingMonths.length >= previousPending) throw new Error("monthly-usage-stalled");
            previousPending = pendingMonths.length;
            setHistoricalPending(true);
            retryTimer = setTimeout(load, MONTHLY_USAGE_RETRY_MS);
            return;
          }
          // 이월은 "전월까지"만 누적한다. 서버는 전년도 12월분(연말 자정 넘김 귀속)까지 포함해 주므로
          // 여기서 대상 월 이후만 잘라내면 기존 동작과 같은 범위가 된다.
          const data = monthlyUsageToSchedules(filterMonthlyUsageBefore(entries, year, month));
          try { writeHistoricalScheduleCache(sessionStorage, key, data); } catch { /* quota */ }
          setHistoricalSchedules(data);
          setHistoricalLoadedFor(key);
          setHistoricalLoadFailed(false);
          setHistoricalPending(false);
        })
        .catch((error) => {
          // ⚠️ 실패하면 이월이 0이 아니라 **부풀어 오른다**(과거 사용량이 0으로 잡혀 월 배정이
          // 그대로 누적된다). 배정·잔여를 근거로 근무를 넣는 화면이라 조용히 넘기면 안 된다 —
          // 실패를 알리고 소비처가 이월을 계산 불가로 표시하게 한다.
          const detail = describeOperationError("fetchMonthlyUsage", error);
          if (cancelled) return;
          toast.error(`지난 근무를 불러오지 못해 이월을 계산할 수 없습니다.${detail}`);
          setHistoricalSchedules([]);
          setHistoricalLoadedFor(key);
          setHistoricalLoadFailed(true);
          setHistoricalPending(false);
        });
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [year, month, historicalLoadedFor, user, loadHistorical, historicalAvailable]);

  const historicalLoading = !!user && loadHistorical && historicalAvailable
    && historicalLoadedFor !== historicalCacheKey(user, year, month);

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
    historicalSchedules,
    historicalLoading,
    historicalLoadFailed,
    /** 서버가 이월 요약을 아직 계산 중이다(자동으로 다시 묻는다). 이 동안 `historicalLoading`도 참이다. */
    historicalPending: historicalPending && historicalLoading,
    /** 이 역할은 이월 이력을 받지 않는다(주거코치·지원인력) — 실패가 아니므로 오류로 알리지 않는다. */
    historicalUnavailable: !historicalAvailable,
    visibleClientScope,
  };
}

export type CalendarData = ReturnType<typeof useCalendarData>;
