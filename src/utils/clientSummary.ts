// src/utils/clientSummary.ts
// SummaryPanel(ManagerSummaryPanel)의 대상자별 현황 계산 엔진을 뷰에서 분리한 순수 로직.
// 자정분할 월 귀속·주간활동 확장형 차감·복지부 이월·서울시 명절 추가·시니어 회차·
// 돌봄코치 연간 통계·장기요양 단가 비용·근무자별 분해까지 계산해 렌더용 데이터만 돌려준다.
// 동작은 SummaryPanel의 기존 useMemo들과 동일하게 유지한다(P1.4에서 컴포넌트가 이 함수를 호출).
import { LTC_RATE_SERVICES } from "@/constants";
import { getSeniorSessionCount } from "./workCalculation";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "./carryover";
import { getDayActivityExtendedHours, getSeoulHolidayExtraHours, isMyeongjeolMonth } from "./clientLimits";
import { buildMonthPrefix, getHoursForMonthPrefix } from "./monthlyAttribution";
import { getSchedulesForClient, groupSchedulesByClient } from "./summaryAggregation";
import type { Schedule, Client, Holiday, UnitPrice } from "@/types";

export interface ServiceRow {
  service: string;
  usedHours: number;
  bonusHours: number;
  limitHours: number | undefined;
  carryoverHours: number;
  복지부Base: number;
  extendedDeduction: number;               // 주간활동 확장형 — 활동지원 한도에서 차감된 시간
  holidayBonusHours: number;               // 서울시 명절 추가 — 명절 달 활동지원 한도에 더한 시간
  effectiveLimitHours: number | undefined;
  annualStats?: { usedSoFar: number; remainingAnnual: number; annualLimit: number };
  totalCost: number;
  workerBreakdown: Record<string, number>;      // workerName → hours (effectiveHours + bonusHours)
  workerBonusBreakdown: Record<string, number>; // workerName → 가산(추가 수당) 시간만
  nextCarryover: number;                   // 활동지원 복지부 다음달 이월 예상
  visitCount: number;                      // LTC 방문 횟수
}

export interface ClientSummary {
  client: Client;
  totalUsed: number;
  totalBonus: number;
  totalCount: number;
  totalCost: number;
  services: ServiceRow[];
}

export interface WorkerStat {
  name: string;
  total: number;
  byService: Record<string, number>;
}

export interface ClientSummaryInput {
  // 구독 중인 월 범위(±1일 포함) 근무 전체 — 월말 익일 근무의 자정 분할 귀속을 위해
  // 지난달 말일 시작 근무까지 포함해 받고, 월 귀속은 이 함수 안에서 판정한다.
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  historicalSchedules: Schedule[];
  holidays: Holiday[];
  unitPrices: UnitPrice[];
}

export interface ClientSummaryResult {
  summaries: ClientSummary[];
  workerStats: WorkerStat[];
  totalHours: number;
}

/** 장기요양 방문 단가 조회 — 대상자 등급·소요분에 맞는 단가표 basePrice. LTC 외 서비스는 0. */
export function lookupUnitPrice(
  service: string,
  grade: string | undefined,
  durationMin: number,
  unitPrices: UnitPrice[],
): number {
  if (!LTC_RATE_SERVICES.includes(service as typeof LTC_RATE_SERVICES[number])) return 0;
  const match = unitPrices.find(
    (p) =>
      p.service === service &&
      (p.grade === grade || p.grade === "공통") &&
      p.minMinutes <= durationMin &&
      durationMin < p.maxMinutes,
  );
  return match?.basePrice ?? 0;
}

/**
 * 대상자별 현황 + 근무자별 실적을 계산한다. SummaryPanel의 monthSchedules/monthStartSchedules/
 * schedulesByClient/summaries/workerStats/totalHours useMemo 체인과 동일한 결과.
 */
export function computeClientSummaries(input: ClientSummaryInput): ClientSummaryResult {
  const { schedules, clients, year, month, historicalSchedules, holidays, unitPrices } = input;
  const monthPrefix = buildMonthPrefix(year, month);

  // 이번 달이 명절(설날·추석) 달인지 — 서울시 바우처 명절 추가 시간 적용 판정에 사용
  const isHolidaySeasonMonth = isMyeongjeolMonth(
    holidays.filter((h) => h.date.startsWith(monthPrefix)).map((h) => h.name),
  );

  // 이번 달에 귀속되는 근무 — 시작일이 이번 달이거나, 지난달 말일 시작 자정 넘김 근무의
  // 00시 이후 구간이 이번 달로 넘어온 경우(월말 익일 근무의 월 단위 분할).
  const monthSchedules = schedules.filter(
    (s) => s.date.startsWith(monthPrefix) || getHoursForMonthPrefix(s, monthPrefix) > 0,
  );
  // 시작일이 이번 달인 근무 — 건수·가산·비용·연간 통계는 종전대로 시작일 달에 귀속한다.
  const monthStartSchedules = monthSchedules.filter((s) => s.date.startsWith(monthPrefix));
  const schedulesByClient = groupSchedulesByClient(monthSchedules);

  const summaries: ClientSummary[] = clients
    .map((client): ClientSummary | null => {
      const cs = getSchedulesForClient(schedulesByClient, client.id);
      if (cs.length === 0) return null;

      const serviceMap = new Map<string, {
        used: number;
        bonus: number;
        cost: number;
        workerBreakdown: Record<string, number>;
        workerBonusBreakdown: Record<string, number>;
        visitCount: number;
      }>();

      cs.forEach((s) => {
        const isHoliday = s.isPublicHolidaySession ?? false;
        if (s.service !== "시니어" || !isHoliday) {
          const prev = serviceMap.get(s.service) ?? {
            used: 0, bonus: 0, cost: 0, workerBreakdown: {}, workerBonusBreakdown: {}, visitCount: 0,
          };
          // 월말 익일 근무는 자정(00시) 기준으로 이번 달 귀속 실근무만 반영한다(월 한도 정합).
          // 가산·건수·방문비용은 종전대로 시작일 달에 귀속한다.
          const startsThisMonth = s.date.startsWith(monthPrefix);
          const hoursInMonth = getHoursForMonthPrefix(s, monthPrefix);
          const bonus = startsThisMonth ? (s.bonusHours ?? 0) : 0;
          const durationMin = Math.round((s.hours ?? 0) * 60);
          const visitCost = startsThisMonth
            ? lookupUnitPrice(s.service, client.장기요양Grade, durationMin, unitPrices)
            : 0;
          const isLTC = LTC_RATE_SERVICES.includes(s.service as typeof LTC_RATE_SERVICES[number]);

          const wb = { ...prev.workerBreakdown };
          wb[s.workerName] = (wb[s.workerName] ?? 0) + hoursInMonth + bonus;
          const wbBonus = { ...prev.workerBonusBreakdown };
          if (bonus > 0) wbBonus[s.workerName] = (wbBonus[s.workerName] ?? 0) + bonus;

          serviceMap.set(s.service, {
            used: prev.used + hoursInMonth + bonus,
            bonus: prev.bonus + bonus,
            cost: prev.cost + visitCost,
            workerBreakdown: wb,
            workerBonusBreakdown: wbBonus,
            visitCount: prev.visitCount + (isLTC && !isHoliday && startsThisMonth ? 1 : 0),
          });
        }
      });

      const services: ServiceRow[] = Array.from(serviceMap.entries())
        .map(([service, { used, bonus, cost, workerBreakdown, workerBonusBreakdown, visitCount }]) => {
          let limitHours = client.serviceLimits?.[service];

          // 주간활동 확장형: 설정 시간만큼 활동지원 월 한도에서 자동 차감
          let extendedDeduction = 0;
          if (service === "활동지원" && limitHours !== undefined) {
            extendedDeduction = getDayActivityExtendedHours(client);
            if (extendedDeduction > 0) {
              limitHours = Math.max(0, limitHours - extendedDeduction);
            }
          }

          let seniorSessionCount = 0;
          if (service === "시니어") {
            seniorSessionCount = getSeniorSessionCount(client.id, year, month, cs);
            limitHours = client.시니어SessionLimit ?? 20;
          }

          let carryoverHours = 0;
          const 복지부Base = service === "활동지원" ? (client.활동지원Voucher?.복지부 ?? 0) : 0;
          if (service === "활동지원" && 복지부Base > 0) {
            carryoverHours = calcActiveSupportCarryover(
              client.id, 복지부Base, client, historicalSchedules, year, month,
            );
          }

          // 서울시 명절 추가 시간: 명절 달에만 활동지원 유효 한도에 더한다(이월 없음).
          const holidayBonusHours = service === "활동지원" && isHolidaySeasonMonth
            ? getSeoulHolidayExtraHours(client)
            : 0;
          const effectiveLimitHours = limitHours !== undefined
            ? limitHours + carryoverHours + holidayBonusHours
            : undefined;

          // 다음달 이월 예상 (s.hours 기준 — bonusHours 제외)
          let nextCarryover = 0;
          if (service === "활동지원" && 복지부Base > 0) {
            const rawUsedHours = used - bonus;
            const nextBalance = (복지부Base + carryoverHours) - rawUsedHours;
            nextCarryover = nextBalance >= 0.5 ? nextBalance : 0;
          }

          let annualStats: ServiceRow["annualStats"] = undefined;
          if (service === "돌봄코치" && client.돌봄코치AnnualLimit !== undefined) {
            // historicalSchedules(연초~전월)와 중복되지 않도록 시작일이 이번 달인 근무만 전달
            const stats = calcCareCoachAnnualStats(
              client.id, client.돌봄코치AnnualLimit, historicalSchedules, monthStartSchedules, year,
            );
            annualStats = { ...stats, annualLimit: client.돌봄코치AnnualLimit };
          }

          const displayUsedHours = service === "시니어" ? seniorSessionCount : used;
          return {
            service,
            usedHours: displayUsedHours,
            bonusHours: bonus,
            limitHours,
            carryoverHours,
            복지부Base,
            extendedDeduction,
            holidayBonusHours,
            effectiveLimitHours,
            annualStats,
            totalCost: cost,
            workerBreakdown,
            workerBonusBreakdown,
            nextCarryover,
            visitCount,
          };
        })
        .sort((a, b) => b.usedHours - a.usedHours);

      // 건수·가산은 시작일 달 기준, 실근무는 자정 분할 후 이번 달 귀속분 기준
      const startCs = cs.filter((s) => s.date.startsWith(monthPrefix));
      const totalBonus = startCs.reduce((sum, s) => sum + (s.bonusHours ?? 0), 0);
      const totalUsed = cs.reduce((sum, s) => sum + getHoursForMonthPrefix(s, monthPrefix), 0) + totalBonus;
      const totalCost = services.reduce((sum, r) => sum + r.totalCost, 0);
      return { client, totalUsed, totalBonus, totalCount: startCs.length, totalCost, services };
    })
    .filter((s): s is ClientSummary => s !== null)
    .sort((a, b) => b.totalUsed - a.totalUsed);

  // ── 근무자별 실적 집계 ────────────────────────────────────
  // 급여 월 귀속과 동일하게 시작일(문서 date) 기준 — 자정 분할은 대상자 한도에만 적용한다.
  const workerMap = new Map<string, { total: number; byService: Record<string, number> }>();
  monthStartSchedules.forEach((s) => {
    if (s.isPublicHolidaySession) return;
    const hours = (s.hours ?? 0) + (s.bonusHours ?? 0);
    const prev = workerMap.get(s.workerName) ?? { total: 0, byService: {} };
    prev.total += hours;
    prev.byService[s.service] = (prev.byService[s.service] ?? 0) + hours;
    workerMap.set(s.workerName, prev);
  });
  const workerStats: WorkerStat[] = [...workerMap.entries()]
    .map(([name, { total, byService }]) => ({ name, total, byService }))
    .sort((a, b) => b.total - a.total);

  const totalHours = summaries.reduce((sum, s) => sum + s.totalUsed, 0);

  return { summaries, workerStats, totalHours };
}
