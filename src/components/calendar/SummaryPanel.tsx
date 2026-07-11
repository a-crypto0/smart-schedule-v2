// src/components/calendar/SummaryPanel.tsx
"use client";
import { useMemo, useEffect, useState } from "react";
import { SERVICE_COLORS, LTC_RATE_SERVICES } from "@/constants";
import { getSeniorSessionCount } from "@/domain/schedule/workCalculation";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/domain/client/carryover";
import { getDayActivityExtendedHours, getSeoulHolidayExtraHours, isMyeongjeolMonth } from "@/domain/client/clientLimits";
import { buildMonthPrefix, getHoursForMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { aggregateWorkerSchedules, getSchedulesForClient, groupSchedulesByClient } from "@/domain/schedule/summaryAggregation";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import { useAuth } from "@/lib/auth-context";
import { isWorkerOnlyUser } from "@/domain/access/roles";
import { HelpTip } from "@/components/ui/HelpTip";
import { InfoTip } from "@/components/ui/InfoTip";
import type { Schedule, Client, Holiday, UnitPrice } from "@/types";

// ── 인터페이스 ────────────────────────────────────────────────

interface ServiceRow {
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

interface ClientSummary {
  client: Client;
  totalUsed: number;
  totalBonus: number;
  totalCount: number;
  totalCost: number;
  services: ServiceRow[];
}

interface Props {
  // 구독 중인 월 범위(±1일 포함) 근무 전체 — 월말 익일 근무의 자정 분할 귀속을 위해
  // 지난달 말일 시작 근무까지 포함해 받고, 월 귀속은 패널 안에서 판정한다.
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  historicalSchedules: Schedule[];
  holidays: Holiday[];
  onClose: () => void;
}

// 패널 배치 — 모바일은 기존 오버레이(fixed), 데스크톱(md+)은 달력 오른쪽에 도킹해
// 달력을 편집하면서 현황 변화를 바로 확인할 수 있다. 인쇄는 no-print로 항상 제외.
const PANEL_CLASSES =
  "no-print fixed inset-y-0 right-0 z-40 w-96 max-w-[90vw] bg-card shadow-2xl border-l border-border flex flex-col " +
  "md:static md:inset-auto md:z-auto md:h-full md:max-w-none md:shrink-0 md:shadow-none";

// ── 순수 헬퍼 ────────────────────────────────────────────────

function fmt(h: number) {
  return h % 1 === 0 ? String(h) : h.toFixed(1);
}

function fmtWon(n: number) {
  return n.toLocaleString() + "원";
}

function lookupUnitPrice(
  service: string,
  grade: string | undefined,
  durationMin: number,
  unitPrices: UnitPrice[]
): number {
  if (!LTC_RATE_SERVICES.includes(service as typeof LTC_RATE_SERVICES[number])) return 0;
  const match = unitPrices.find(
    (p) =>
      p.service === service &&
      (p.grade === grade || p.grade === "공통") &&
      p.minMinutes <= durationMin &&
      durationMin < p.maxMinutes
  );
  return match?.basePrice ?? 0;
}

// ── 헬퍼 컴포넌트 ────────────────────────────────────────────

/** 배정·사용·잔여 한 줄 표시 (progress bar 대체) */
function StatRow({
  assigned,
  used,
  remaining,
  unit = "h",
}: {
  assigned?: number;
  used: number;
  remaining?: number;
  unit?: string;
}) {
  const remColor =
    remaining === undefined
      ? "text-muted-foreground"
      : remaining > 0
      ? "text-green-600"
      : remaining === 0
      ? "text-muted-foreground"
      : "text-red-600";

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5">
      {assigned !== undefined && (
        <span className="text-muted-foreground">
          배정 <b className="text-foreground">{fmt(assigned)}{unit}</b>
        </span>
      )}
      <span className="text-muted-foreground">
        사용 <b className="text-foreground">{fmt(used)}{unit}</b>
      </span>
      {remaining !== undefined && (
        <span className="text-muted-foreground">
          잔여{" "}
          <b className={remColor}>
            {remaining < 0
              ? `${fmt(-remaining)}${unit} 초과`
              : `${fmt(remaining)}${unit}`}
          </b>
        </span>
      )}
    </div>
  );
}

/** 지원인력별 시간 chip — 가산(추가 수당) 시간이 있으면 함께 표시 (총시간에 포함된 양) */
function WorkerChips({
  breakdown,
  bonus,
}: {
  breakdown: Record<string, number>;
  bonus?: Record<string, number>;
}) {
  const entries = Object.entries(breakdown).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {entries.map(([name, hours]) => {
        const bonusHours = bonus?.[name] ?? 0;
        return (
          <span
            key={name}
            className="px-1.5 py-0.5 rounded bg-muted text-xs text-muted-foreground"
            title={bonusHours > 0 ? `가산 ${fmt(bonusHours)}h 포함` : undefined}
          >
            {name} {fmt(hours)}h
            {bonusHours > 0 && <span className="text-amber-600"> (가산 {fmt(bonusHours)})</span>}
          </span>
        );
      })}
    </div>
  );
}

// ── 메인 컴포넌트 (역할별 분기) ───────────────────────────────

/**
 * 현황 패널은 역할에 따라 목적이 다르다.
 * - 지원인력(worker-only): 본인이 이번 달 어느 대상자를 각각 몇시간 근무해 총 몇시간(급여)인지.
 * - 사회복지사/관리자/주거코치: 대상자별 한도·바우처 대비 배치 현황 + 인력별 가산(추가 수당) 시간.
 */
export function SummaryPanel(props: Props) {
  const { user } = useAuth();
  if (user && isWorkerOnlyUser(user)) {
    return <WorkerSummaryPanel {...props} workerId={user.uid} />;
  }
  return <ManagerSummaryPanel {...props} />;
}

// ── 지원인력 뷰 — 내 근무 현황 ────────────────────────────────

function WorkerSummaryPanel({ schedules, year, month, workerId, onClose }: Props & { workerId: string }) {
  // 지원인력 뷰는 급여 월 귀속과 동일하게 시작일(문서 date) 기준으로 이번 달 근무만 집계한다.
  const summary = useMemo(() => {
    const monthPrefix = buildMonthPrefix(year, month);
    return aggregateWorkerSchedules(schedules.filter((s) => s.date.startsWith(monthPrefix)), workerId);
  }, [schedules, year, month, workerId]);

  return (
    <div className={PANEL_CLASSES}>
      {/* Header */}
      <div className="flex items-center justify-between pl-4 pr-1 py-1 border-b border-border">
        <h3 className="text-sm font-semibold text-foreground">내 근무 현황 — {year}년 {month}월</h3>
        <button
          onClick={onClose}
          aria-label="현황 패널 닫기"
          className="w-11 h-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors text-lg leading-none"
        >
          ×
        </button>
      </div>

      {/* 총 근무 요약 */}
      <div className="px-4 py-3 border-b border-border bg-muted/40">
        <div className="flex items-baseline justify-between">
          <span className="text-xs text-muted-foreground">이번 달 총 근무</span>
          <span className="text-xl font-bold text-foreground">{fmt(summary.total)}h</span>
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          실근무 <b className="text-foreground">{fmt(summary.totalHours)}h</b>
          {summary.totalBonus > 0 && (
            <>
              {" · "}가산 <b className="text-amber-600">{fmt(summary.totalBonus)}h</b>{" "}
              <HelpTip label="가산 도움말" text="가산: 야간·일요일·공휴일 근무에 추가로 인정되는 시간입니다. 같은 날 활동지원·자부담을 합해 하루 최대 4시간까지 인정됩니다." />
            </>
          )}
          {" · "}{summary.totalCount}건
        </div>
      </div>

      {/* 대상자별 근무 */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {summary.clients.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-8">이번 달 근무 기록이 없습니다.</p>
        ) : (
          summary.clients.map((c) => (
            <div key={c.clientId} className="rounded-lg border border-border bg-card overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 bg-muted/50 border-b border-border">
                <span className="text-xs font-semibold text-foreground">{c.clientName}</span>
                <span className="text-xs text-muted-foreground">
                  <b className="text-foreground">{fmt(c.total)}h</b>
                  {c.bonus > 0 && <span className="text-amber-600"> (가산 {fmt(c.bonus)})</span>}
                  {" · "}{c.count}건
                </span>
              </div>
              <div className="px-3 py-2 space-y-1">
                {c.byService.map((s) => {
                  const color = SERVICE_COLORS[s.service] ?? "#6B7280";
                  return (
                    <div key={s.service} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        {s.service}
                      </span>
                      <span className="text-muted-foreground">
                        {fmt(s.hours + s.bonus)}h
                        {s.bonus > 0 && <span className="text-amber-600"> (가산 {fmt(s.bonus)})</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="border-t px-4 py-2.5 text-xs text-muted-foreground flex justify-between items-center">
        <span>총 {summary.totalCount}건</span>
        <span className="font-medium text-foreground">{fmt(summary.total)}h</span>
      </div>
    </div>
  );
}

// ── 관리(사회복지사/관리자) 뷰 — 대상자별 한도·바우처 현황 ──────

function ManagerSummaryPanel({ schedules, clients, year, month, historicalSchedules, holidays, onClose }: Props) {
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);

  useEffect(() => {
    const unsub = subscribeUnitPricesByYear(year, setUnitPrices);
    return unsub;
  }, [year]);

  const monthPrefix = buildMonthPrefix(year, month);

  // 이번 달이 명절(설날·추석) 달인지 — 서울시 바우처 명절 추가 시간 적용 판정에 사용
  const isHolidaySeasonMonth = useMemo(() => {
    return isMyeongjeolMonth(
      holidays.filter((h) => h.date.startsWith(monthPrefix)).map((h) => h.name),
    );
  }, [holidays, monthPrefix]);

  // 이번 달에 귀속되는 근무 — 시작일이 이번 달이거나, 지난달 말일 시작 자정 넘김 근무의
  // 00시 이후 구간이 이번 달로 넘어온 경우(월말 익일 근무의 월 단위 분할).
  const monthSchedules = useMemo(
    () => schedules.filter(
      (s) => s.date.startsWith(monthPrefix) || getHoursForMonthPrefix(s, monthPrefix) > 0,
    ),
    [schedules, monthPrefix],
  );
  // 시작일이 이번 달인 근무 — 건수·가산·비용·연간 통계는 종전대로 시작일 달에 귀속한다.
  const monthStartSchedules = useMemo(
    () => monthSchedules.filter((s) => s.date.startsWith(monthPrefix)),
    [monthSchedules, monthPrefix],
  );

  // ── 대상자별 집계 ──────────────────────────────────────────
  const schedulesByClient = useMemo(() => groupSchedulesByClient(monthSchedules), [monthSchedules]);

  const summaries = useMemo<ClientSummary[]>(() => {
    return clients
      .map((client) => {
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
  }, [monthStartSchedules, schedulesByClient, clients, historicalSchedules, year, month, monthPrefix, unitPrices, isHolidaySeasonMonth]);

  // ── 근무자별 실적 집계 ────────────────────────────────────
  // 급여 월 귀속과 동일하게 시작일(문서 date) 기준 — 자정 분할은 대상자 한도에만 적용한다.
  const workerStats = useMemo(() => {
    const map = new Map<string, { total: number; byService: Record<string, number> }>();
    monthStartSchedules.forEach((s) => {
      if (s.isPublicHolidaySession) return;
      const hours = (s.hours ?? 0) + (s.bonusHours ?? 0);
      const prev = map.get(s.workerName) ?? { total: 0, byService: {} };
      prev.total += hours;
      prev.byService[s.service] = (prev.byService[s.service] ?? 0) + hours;
      map.set(s.workerName, prev);
    });
    return [...map.entries()]
      .map(([name, { total, byService }]) => ({ name, total, byService }))
      .sort((a, b) => b.total - a.total);
  }, [monthStartSchedules]);

  // ── 총합 ─────────────────────────────────────────────────
  const totalHours = summaries.reduce((sum, s) => sum + s.totalUsed, 0);
  const totalCount = summaries.reduce((sum, s) => sum + s.totalCount, 0);
  const grandTotalCost = summaries.reduce((sum, s) => sum + s.totalCost, 0);

  const LTC_KEYS = LTC_RATE_SERVICES as readonly string[];

  return (
    <div className={PANEL_CLASSES}>
      {/* Header */}
      <div className="flex items-center justify-between pl-4 pr-1 py-1 border-b border-border">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-1">
          바우처 현황 — {year}년 {month}월
          <InfoTip termKey="바우처" />
        </h3>
        <button
          onClick={onClose}
          aria-label="현황 패널 닫기"
          className="w-11 h-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors text-lg leading-none"
        >
          ×
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {summaries.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-8">이번 달 근무 기록이 없습니다.</p>
        )}

        {/* ── 대상자별 카드 ── */}
        {summaries.map(({ client, totalUsed, totalCount: clientCount, totalCost: clientCost, services }) => {
          const nonLtc = services.filter((r) => !LTC_KEYS.includes(r.service));
          const ltc    = services.filter((r) =>  LTC_KEYS.includes(r.service));

          return (
            <div key={client.id} className="rounded-lg border border-border bg-card overflow-hidden">
              {/* Client header */}
              <div className="flex items-center justify-between px-3 py-2 bg-muted/50 border-b border-border">
                <span className="text-xs font-semibold text-foreground">{client.name}</span>
                <div className="text-right">
                  <span className="text-xs text-muted-foreground">{fmt(totalUsed)}h · {clientCount}건</span>
                  {clientCost > 0 && (
                    <div className="text-xs text-emerald-600 font-medium">{fmtWon(clientCost)}</div>
                  )}
                </div>
              </div>

              {/* Service rows */}
              <div className="px-3 py-2.5 space-y-3">

                {/* 비-LTC 서비스 */}
                {nonLtc.map(({
                  service, usedHours, effectiveLimitHours,
                  carryoverHours, 복지부Base, extendedDeduction, holidayBonusHours, annualStats,
                  workerBreakdown, workerBonusBreakdown, nextCarryover,
                }) => {
                  const color = SERVICE_COLORS[service] ?? "#6B7280";
                  const isSenior = service === "시니어";
                  const unit = isSenior ? "회" : "h";
                  const remaining = effectiveLimitHours !== undefined
                    ? effectiveLimitHours - usedHours
                    : undefined;

                  return (
                    <div key={service}>
                      <div className="flex items-center gap-1.5 text-xs text-foreground font-medium">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        {service}
                      </div>

                      <StatRow
                        assigned={effectiveLimitHours}
                        used={usedHours}
                        remaining={remaining}
                        unit={unit}
                      />

                      {/* 활동지원 확장형 차감 */}
                      {service === "활동지원" && extendedDeduction > 0 && (
                        <p className="text-xs text-violet-500 mt-0.5">
                          주간활동 확장형 {fmt(extendedDeduction)}h 차감 반영{" "}
                          <HelpTip label="확장형 도움말" text="주간활동 확장형: 대상자 설정에 입력한 확장형 시간만큼 활동지원 월 한도에서 미리 빼고 계산합니다." />
                        </p>
                      )}

                      {/* 서울시 명절 추가 시간 (명절 달에만, 이월 없음) */}
                      {service === "활동지원" && holidayBonusHours > 0 && (
                        <p className="text-xs text-rose-500 mt-0.5">
                          서울시 명절 추가 +{fmt(holidayBonusHours)}h 포함 (이월 안 됨)
                          <HelpTip label="명절 추가 도움말" text="서울시 바우처 이용자는 명절(설날·추석)이 있는 달에 서울시가 추가로 주는 활동지원 시간을 이 달 한도에 더합니다. 다음 달로 이월되지 않고 이 달 안에 사용해야 합니다." />
                        </p>
                      )}

                      {/* 활동지원 이월 */}
                      {service === "활동지원" && carryoverHours > 0 && (
                        <p className="text-xs text-blue-500 mt-0.5">
                          복지부 {fmt(복지부Base)}h + 이월 {fmt(carryoverHours)}h 포함
                          <InfoTip termKey="이월" className="ml-1" />
                        </p>
                      )}
                      {service === "활동지원" && 복지부Base > 0 && nextCarryover > 0 && (
                        <p className="text-xs text-indigo-400 mt-0.5">
                          다음달 이월 예상: {fmt(nextCarryover)}h
                        </p>
                      )}
                      {service === "활동지원" && 복지부Base > 0 && nextCarryover === 0 && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          다음달 이월 예상: 없음
                        </p>
                      )}

                      {/* 돌봄코치 연간 */}
                      {annualStats !== undefined && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          연간 사용: {fmt(annualStats.usedSoFar)}h / {fmt(annualStats.annualLimit)}h
                          {annualStats.remainingAnnual < 0 && (
                            <span className="text-red-500 ml-1">(초과 {fmt(-annualStats.remainingAnnual)}h)</span>
                          )}
                        </p>
                      )}

                      <WorkerChips breakdown={workerBreakdown} bonus={workerBonusBreakdown} />
                    </div>
                  );
                })}

                {/* LTC 요양급여 그룹 */}
                {ltc.length > 0 && (() => {
                  const ltcTotalCost = ltc.reduce((s, r) => s + r.totalCost, 0);
                  const monthlyLimit = client.장기요양MonthlyAmount;
                  const ltcRemaining = monthlyLimit !== undefined ? monthlyLimit - ltcTotalCost : undefined;
                  const remColor =
                    ltcRemaining === undefined ? "text-muted-foreground"
                    : ltcRemaining > 0 ? "text-green-600"
                    : ltcRemaining === 0 ? "text-muted-foreground"
                    : "text-red-600";

                  return (
                    <div>
                      <div className="flex items-center gap-1 text-xs text-foreground font-semibold">
                        <span>🏥</span>
                        <span>요양급여 합산</span>
                      </div>

                      <div className="mt-0.5 space-y-0.5 text-xs">
                        {monthlyLimit !== undefined ? (
                          <>
                            <div className="text-muted-foreground">
                              한도 <b className="text-foreground">{fmtWon(monthlyLimit)}</b>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2">
                              <span className="text-muted-foreground">
                                사용 <b className="text-foreground">{fmtWon(ltcTotalCost)}</b>
                              </span>
                              <span className="text-muted-foreground">
                                잔여{" "}
                                <b className={remColor}>
                                  {ltcRemaining !== undefined
                                    ? ltcRemaining < 0
                                      ? `${fmtWon(-ltcRemaining)} 초과`
                                      : fmtWon(ltcRemaining)
                                    : "—"}
                                </b>
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="text-muted-foreground">
                            사용 <b className="text-foreground">{fmtWon(ltcTotalCost)}</b>
                          </div>
                        )}
                      </div>

                      <hr className="my-1.5 border-border/60" />

                      {/* 서비스별 시간/횟수 */}
                      {(["방문요양", "데이케어", "방문목욕"] as const).map((svcName) => {
                        const row = ltc.find((r) => r.service === svcName);
                        return (
                          <div key={svcName} className="py-0.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-muted-foreground font-medium">{svcName}</span>
                              {row ? (
                                <span className="text-xs text-muted-foreground">
                                  {row.visitCount}회 · {fmt(row.usedHours)}h
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground/50">—</span>
                              )}
                            </div>
                            {row && <WorkerChips breakdown={row.workerBreakdown} bonus={row.workerBonusBreakdown} />}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}

        {/* ── 근무자별 실적 ── */}
        {workerStats.length > 0 && (
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-3 py-2 bg-muted/50 border-b border-border">
              <span className="text-xs font-semibold text-foreground">근무자별 실적</span>
            </div>
            <div className="px-3 py-2 space-y-2">
              {workerStats.map(({ name, total, byService }) => {
                const svcEntries = Object.entries(byService).sort((a, b) => b[1] - a[1]);
                return (
                  <div key={name}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-foreground">{name}</span>
                      <span className="text-xs text-muted-foreground">{fmt(total)}h</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {svcEntries.map(([svc, h]) => `${svc} ${fmt(h)}h`).join(" · ")}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="border-t px-4 py-2.5 text-xs text-muted-foreground flex justify-between items-center">
        <span>총 {totalCount}건</span>
        <div className="text-right">
          <span className="font-medium text-foreground">{fmt(totalHours)}h</span>
          {grandTotalCost > 0 && (
            <div className="text-xs text-emerald-600 font-medium">{fmtWon(grandTotalCost)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
