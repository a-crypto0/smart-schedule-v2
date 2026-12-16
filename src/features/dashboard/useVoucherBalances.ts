// src/features/dashboard/useVoucherBalances.ts
// 사회복지사 홈 담당 대상자 카드의 '오늘 기준 잔액'(설계 D6-11) — 관리자·지원인력 홈에는 두지 않는다.
//
// 읽기를 늘리지 않게 근무표와 같은 것을 나눠 쓴다(설계 08 E40):
//   - 근무: 홈이 이미 받는 대상자-월 캐시를 1일부터 받는다(같은 달이라 요청이 늘지 않는다 — `useDashboardOverview`).
//   - 지난 달 사용량: 근무표 현황과 **같은 탭 저장 키·같은 범위**(`useHistoricalUsage`) — 한쪽이 받으면 다른 쪽은 요청 0.
//   - 단가표: 요양급여 한도가 있는 대상자가 있을 때만, 근무표 현황과 탭 안에서 리스너 하나(`useUnitPricesByYear`).
//   - 공휴일: 연 색인 1건(1월만 지난해까지 2건) — 홈을 열 때마다 새로 읽는 유일한 몫이다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { isMyeongjeolMonth } from "@/domain/client/clientLimits";
import { buildRemainingAsOfYesterday, type RemainingAsOfYesterdayRow } from "@/domain/client/remainingAsOfYesterday";
import { buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { useHistoricalUsage } from "@/features/calendar/useHistoricalUsage";
import { useUnitPricesByYear } from "@/features/calendar/useUnitPricesByYear";
import { buildHolidaySet, subscribeCalendarHolidays } from "@/services/holiday.service";
import type { AppUser, Client, Holiday, Schedule } from "@/types";

export interface ClientVoucherBalances {
  rows: RemainingAsOfYesterdayRow[];
  /** 지난 달 사용량이 없어(실패·받지 않는 역할) 이월을 뺀 배정으로 셌다 */
  carryoverExcluded: boolean;
}

/** 대상자 id → 잔액. 받는 중(지난 달 사용량·공휴일)이거나 꺼져 있으면 빈 객체 — 카드는 잔액 줄을 그리지 않는다. */
export function useVoucherBalances({ user, clients, schedules, today, enabled }: {
  user: AppUser | null;
  clients: Client[];
  /** 이달 1일부터 받은 근무(대상자 이름을 현재 이름으로 바꾼 것이어도 된다) */
  schedules: Schedule[];
  /** 오늘("yyyy-MM-dd") */
  today: string;
  enabled: boolean;
}): Record<string, ClientVoucherBalances> {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const {
    historicalSchedules, historicalLoading, historicalLoadFailed, historicalUnavailable,
  } = useHistoricalUsage(user, year, month, enabled);
  // 요양급여 한도는 단가표의 등급별 월 한도액에서 온다 — 등급이 있는 대상자가 있을 때만 단가표를 받는다.
  const usesLtcAmount = enabled && clients.some((client) => Boolean(client.longTermCareGrade));
  const unitPrices = useUnitPricesByYear(year, usesLtcAmount);

  const [holidays, setHolidays] = useState<{ year: number; list: Holiday[] } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    // 지난해 공휴일은 1월에만 필요하다(12/31 밤 근무의 1/1 몫 가산 안분) — 다른 달은 색인 1건.
    return subscribeCalendarHolidays(month === 1 ? year - 1 : year, year, (list) => setHolidays({ year, list }));
  }, [enabled, year, month]);
  const holidayList = holidays?.year === year ? holidays.list : null;

  return useMemo(() => {
    if (!enabled || !holidayList || historicalLoading) return {};
    const holidaySet = buildHolidaySet(holidayList);
    const monthPrefix = buildMonthPrefix(year, month);
    const isHolidaySeasonMonth = isMyeongjeolMonth(holidayList.filter((h) => h.date.startsWith(monthPrefix)).map((h) => h.name));
    const carryoverExcluded = historicalLoadFailed || historicalUnavailable;
    const result: Record<string, ClientVoucherBalances> = {};
    for (const client of clients) {
      const rows = buildRemainingAsOfYesterday({
        client, schedules, historicalSchedules, historicalUnavailable: carryoverExcluded,
        year, month, today, holidaySet, unitPrices: usesLtcAmount ? unitPrices : null, isHolidaySeasonMonth,
      });
      if (rows.length > 0) result[client.id] = { rows, carryoverExcluded };
    }
    return result;
  }, [
    enabled, holidayList, historicalLoading, historicalLoadFailed, historicalUnavailable, historicalSchedules,
    clients, schedules, year, month, today, unitPrices, usesLtcAmount,
  ]);
}
