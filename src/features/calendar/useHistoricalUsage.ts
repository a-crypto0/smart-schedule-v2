// src/features/calendar/useHistoricalUsage.ts
// 이월 계산용 지난 달 사용량(`/api/reports/monthly-usage` — 연초~전월 요약)을 받는 훅. 근무표(현황·바우처 제안)와
// 사회복지사 홈(오늘 기준 잔액 — 설계 D6-11)이 함께 쓴다 — **같은 탭 저장 키**(`historicalCacheKey`)·**같은 범위**
// (`throughMonth`)라 한쪽이 받아 두면 다른 쪽은 요청하지 않는다(키·범위를 따로 두면 홈마다 다시 받는다 — 설계 08 E40).
"use client";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { historicalCacheKey } from "@/domain/access/permissions";
import { canEditScheduling } from "@/domain/access/roles";
import { filterMonthlyUsageBefore, monthlyUsageToSchedules } from "@/domain/schedule/monthlyUsage";
import { fetchMonthlyUsage } from "@/services/monthly-usage.service";
import { describeOperationError } from "@/utils/operationError";
import {
  readHistoricalScheduleCache,
  SCHEDULE_HISTORY_INVALIDATED_EVENT,
  writeHistoricalScheduleCache,
} from "@/utils/scheduleHistoryCache";
import type { AppUser, Schedule } from "@/types";

/**
 * 이월 요약이 아직 계산 중(`pendingMonths`)일 때 다시 묻는 간격. 서버는 요청마다 재계산을 예산만큼만
 * 하고(A3-004) 계산한 달을 캐시에 남기므로, 다시 물을 때마다 남은 달이 줄어든다.
 */
export const MONTHLY_USAGE_RETRY_MS = 1500;

/**
 * 이월 이력은 근무를 짜는 사람(admin·staff)만 받는다(`historicalAvailable` — 서버 라우트와 **같은 술어**). 주거코치·지원인력은
 * 요청하지 않는다: 예전에는 현황을 열 때마다 403과 '지난 근무를 불러오지 못해…' 토스트를 봤다(A3-003). 받지 않으면 소비처가
 * 이월 없이 계산한다(빈 이력으로 계산하면 이월이 부풀어 오른다 — `ClientMonthSummaryInput.historicalUnavailable`).
 *
 * 조회 실패는 `historicalLoadFailed`로 드러낸다. ⚠️ 실패를 빈 배열로 두면 이월이 **부풀어 오른다**(과거 월 사용량이 0으로
 * 잡힌다 — docs/errors.md 2026-08-25). 서버가 이월 요약을 아직 다 계산하지 못했으면(공휴일 수정 직후 등 — A3-004) 부분 결과는
 * 쓰지 않고 `historicalPending`이다 — 그동안 이력은 '불러오는 중'이고 소비처는 이월 없이 계산하거나 적용을 막는다.
 */
export function useHistoricalUsage(
  user: AppUser | null,
  year: number,
  month: number,
  /** 실제로 받을지 — 소비처(현황·바우처 제안·홈 잔액)가 없으면 false. 관리자 기준 응답이 크다 */
  loadHistorical: boolean,
) {
  const [historicalSchedules, setHistoricalSchedules] = useState<Schedule[]>([]);
  const [historicalLoadedFor, setHistoricalLoadedFor] = useState<string>("");
  const historicalAvailable = canEditScheduling(user);
  const [historicalLoadFailed, setHistoricalLoadFailed] = useState(false);
  const [historicalPending, setHistoricalPending] = useState(false);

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
          // ⚠️ 조용히 넘기지 않는다(위 `historicalLoadFailed`) — 실패를 알리고 소비처가 이월을 계산 불가로 표시하게 한다.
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
    historicalSchedules,
    historicalLoading,
    historicalLoadFailed,
    /** 서버가 이월 요약을 아직 계산 중이다(자동으로 다시 묻는다). 이 동안 `historicalLoading`도 참이다. */
    historicalPending: historicalPending && historicalLoading,
    /** 이 역할은 이월 이력을 받지 않는다(주거코치·지원인력) — 실패가 아니므로 오류로 알리지 않는다. */
    historicalUnavailable: !historicalAvailable,
  };
}
