// src/components/calendar/SummaryPanel.tsx
"use client";
import { useMemo, useEffect, useState } from "react";
import { SERVICE_COLORS, LTC_RATE_SERVICES } from "@/constants";
import { getSeniorSessionCount } from "@/utils/workCalculation";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/utils/carryover";
import { getDayActivityExtendedHours } from "@/utils/clientLimits";
import { getSchedulesForClient, groupSchedulesByClient } from "@/utils/summaryAggregation";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import type { Schedule, Client, UnitPrice } from "@/types";

// ── 인터페이스 ────────────────────────────────────────────────

interface ServiceRow {
  service: string;
  usedHours: number;
  bonusHours: number;
  limitHours: number | undefined;
  carryoverHours: number;
  복지부Base: number;
  extendedDeduction: number;               // 주간활동 확장형 — 활동지원 한도에서 차감된 시간
  effectiveLimitHours: number | undefined;
  annualStats?: { usedSoFar: number; remainingAnnual: number; annualLimit: number };
  totalCost: number;
  workerBreakdown: Record<string, number>; // workerName → hours (effectiveHours + bonusHours)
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
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  historicalSchedules: Schedule[];
  onClose: () => void;
}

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
  const limit = assigned ?? 0;
  const hasLimit = limit > 0;
  const ratio = hasLimit ? used / limit : 0;
  const pct = Math.round(ratio * 100);
  const over = remaining !== undefined && remaining < 0;
  const near = hasLimit && !over && ratio >= 0.85;
  // 진행 바·퍼센트 색상: 정상=인디고 / 임박(85%↑)=앰버 / 초과=로즈
  const barColor = over ? "bg-rose-500" : near ? "bg-amber-500" : "bg-primary";
  const pctColor = over ? "text-rose-600" : near ? "text-amber-600" : "text-muted-foreground";
  const remColor =
    remaining === undefined
      ? "text-muted-foreground"
      : remaining > 0
      ? "text-green-600"
      : remaining === 0
      ? "text-muted-foreground"
      : "text-rose-600";

  return (
    <div className="mt-1 space-y-1">
      {hasLimit && (
        <div className="flex items-center gap-2">
          <div className="flex-1 h-2 rounded-full bg-white/70 border border-white/60 overflow-hidden shadow-inner">
            <div
              className={`h-full rounded-full ${barColor} transition-all`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
          <span className={`text-[11px] font-display font-bold tabular-nums ${pctColor}`}>{pct}%</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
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
    </div>
  );
}

/** 지원인력별 시간 chip */
function WorkerChips({ breakdown }: { breakdown: Record<string, number> }) {
  const entries = Object.entries(breakdown).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {entries.map(([name, hours]) => (
        <span
          key={name}
          className="px-1.5 py-0.5 rounded-md bg-white/60 border border-white/50 text-xs text-slate-600"
        >
          {name} {fmt(hours)}h
        </span>
      ))}
    </div>
  );
}

// ── 메인 컴포넌트 ─────────────────────────────────────────────

export function SummaryPanel({ schedules, clients, year, month, historicalSchedules, onClose }: Props) {
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);

  useEffect(() => {
    const unsub = subscribeUnitPricesByYear(year, setUnitPrices);
    return unsub;
  }, [year]);

  // ── 대상자별 집계 ──────────────────────────────────────────
  const schedulesByClient = useMemo(() => groupSchedulesByClient(schedules), [schedules]);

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
          visitCount: number;
        }>();

        cs.forEach((s) => {
          const isHoliday = s.isPublicHolidaySession ?? false;
          if (s.service !== "시니어" || !isHoliday) {
            const prev = serviceMap.get(s.service) ?? {
              used: 0, bonus: 0, cost: 0, workerBreakdown: {}, visitCount: 0,
            };
            const bonus = s.bonusHours ?? 0;
            const durationMin = Math.round((s.hours ?? 0) * 60);
            const visitCost = lookupUnitPrice(s.service, client.장기요양Grade, durationMin, unitPrices);
            const isLTC = LTC_RATE_SERVICES.includes(s.service as typeof LTC_RATE_SERVICES[number]);

            const wb = { ...prev.workerBreakdown };
            wb[s.workerName] = (wb[s.workerName] ?? 0) + (s.hours ?? 0) + bonus;

            serviceMap.set(s.service, {
              used: prev.used + (s.hours ?? 0) + bonus,
              bonus: prev.bonus + bonus,
              cost: prev.cost + visitCost,
              workerBreakdown: wb,
              visitCount: prev.visitCount + (isLTC && !isHoliday ? 1 : 0),
            });
          }
        });

        const services: ServiceRow[] = Array.from(serviceMap.entries())
          .map(([service, { used, bonus, cost, workerBreakdown, visitCount }]) => {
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
            const effectiveLimitHours = limitHours !== undefined ? limitHours + carryoverHours : undefined;

            // 다음달 이월 예상 (s.hours 기준 — bonusHours 제외)
            let nextCarryover = 0;
            if (service === "활동지원" && 복지부Base > 0) {
              const rawUsedHours = used - bonus;
              const nextBalance = (복지부Base + carryoverHours) - rawUsedHours;
              nextCarryover = nextBalance >= 0.5 ? nextBalance : 0;
            }

            let annualStats: ServiceRow["annualStats"] = undefined;
            if (service === "돌봄코치" && client.돌봄코치AnnualLimit !== undefined) {
              const stats = calcCareCoachAnnualStats(
                client.id, client.돌봄코치AnnualLimit, historicalSchedules, schedules, year,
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
              effectiveLimitHours,
              annualStats,
              totalCost: cost,
              workerBreakdown,
              nextCarryover,
              visitCount,
            };
          })
          .sort((a, b) => b.usedHours - a.usedHours);

        const totalBonus = cs.reduce((sum, s) => sum + (s.bonusHours ?? 0), 0);
        const totalUsed = cs.reduce((sum, s) => sum + (s.hours ?? 0), 0) + totalBonus;
        const totalCost = services.reduce((sum, r) => sum + r.totalCost, 0);
        return { client, totalUsed, totalBonus, totalCount: cs.length, totalCost, services };
      })
      .filter((s): s is ClientSummary => s !== null)
      .sort((a, b) => b.totalUsed - a.totalUsed);
  }, [schedules, schedulesByClient, clients, historicalSchedules, year, month, unitPrices]);

  // ── 근무자별 실적 집계 ────────────────────────────────────
  const workerStats = useMemo(() => {
    const map = new Map<string, { total: number; byService: Record<string, number> }>();
    schedules.forEach((s) => {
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
  }, [schedules]);

  // ── 총합 ─────────────────────────────────────────────────
  const totalHours = summaries.reduce((sum, s) => sum + s.totalUsed, 0);
  const totalCount = summaries.reduce((sum, s) => sum + s.totalCount, 0);
  const grandTotalCost = summaries.reduce((sum, s) => sum + s.totalCost, 0);

  const LTC_KEYS = LTC_RATE_SERVICES as readonly string[];

  return (
    <div className="no-print fixed inset-y-0 right-0 w-96 max-w-[90vw] bg-white/80 backdrop-blur-xl shadow-glass border-l border-white/60 z-40 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between pl-4 pr-1 py-1.5 border-b border-white/60">
        <h3 className="text-sm font-semibold text-foreground">바우처 현황 — {year}년 {month}월</h3>
        <button
          onClick={onClose}
          aria-label="현황 패널 닫기"
          className="w-11 h-11 flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-white/70 transition-colors text-lg leading-none"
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
            <div key={client.id} className="glass-card overflow-hidden">
              {/* Client header */}
              <div className="flex items-center justify-between px-3 py-2 bg-white/50 border-b border-white/60">
                <span className="text-sm font-bold text-foreground">{client.name}</span>
                <div className="text-right">
                  <span className="text-xs text-muted-foreground font-display font-semibold">{fmt(totalUsed)}h · {clientCount}건</span>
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
                  carryoverHours, 복지부Base, extendedDeduction, annualStats,
                  workerBreakdown, nextCarryover,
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
                          주간활동 확장형 {fmt(extendedDeduction)}h 차감 반영
                        </p>
                      )}

                      {/* 활동지원 이월 */}
                      {service === "활동지원" && carryoverHours > 0 && (
                        <p className="text-xs text-blue-500 mt-0.5">
                          복지부 {fmt(복지부Base)}h + 이월 {fmt(carryoverHours)}h 포함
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

                      <WorkerChips breakdown={workerBreakdown} />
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
                    : "text-rose-600";
                  // 금액 기준 진행 바
                  const ltcPct = monthlyLimit && monthlyLimit > 0 ? Math.round((ltcTotalCost / monthlyLimit) * 100) : 0;
                  const ltcOver = ltcRemaining !== undefined && ltcRemaining < 0;
                  const ltcNear = !ltcOver && !!monthlyLimit && ltcTotalCost / monthlyLimit >= 0.85;
                  const ltcBar = ltcOver ? "bg-rose-500" : ltcNear ? "bg-amber-500" : "bg-primary";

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
                            <div className="flex items-center gap-2 my-1">
                              <div className="flex-1 h-2 rounded-full bg-white/70 border border-white/60 overflow-hidden shadow-inner">
                                <div className={`h-full rounded-full ${ltcBar} transition-all`} style={{ width: `${Math.min(100, ltcPct)}%` }} />
                              </div>
                              <span className={`text-[11px] font-display font-bold tabular-nums ${ltcOver ? "text-rose-600" : ltcNear ? "text-amber-600" : "text-muted-foreground"}`}>{ltcPct}%</span>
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
                            {row && <WorkerChips breakdown={row.workerBreakdown} />}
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
          <div className="glass-card overflow-hidden">
            <div className="px-3 py-2 bg-white/50 border-b border-white/60">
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
      <div className="border-t border-white/60 px-4 py-2.5 text-xs text-muted-foreground flex justify-between items-center bg-white/40">
        <span>총 {totalCount}건</span>
        <div className="text-right">
          <span className="font-display font-bold text-foreground">{fmt(totalHours)}h</span>
          {grandTotalCost > 0 && (
            <div className="text-xs text-emerald-600 font-medium">{fmtWon(grandTotalCost)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
