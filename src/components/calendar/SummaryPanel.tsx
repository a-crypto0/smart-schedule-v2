// src/components/calendar/SummaryPanel.tsx
"use client";
import { useMemo, useState } from "react";
import { SERVICE_COLORS } from "@/constants";
import { fmtH } from "@/utils/workCalculation";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/utils/carryover";
import type { Schedule, Client } from "@/types";

interface WorkerHours {
  workerId: string;
  workerName: string;
  hours: number;
  bonusHours: number;
  count: number;
}

interface ServiceRow {
  service: string;
  usedHours: number;
  bonusHours: number;
  limitHours: number | undefined;
  carryoverHours: number;
  복지부Base: number;
  effectiveLimitHours: number | undefined;
  annualStats?: { usedSoFar: number; remainingAnnual: number; annualLimit: number };
  workers: WorkerHours[];
}

interface ClientSummary {
  client: Client;
  totalUsed: number;
  totalBonus: number;
  totalCount: number;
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

function fmt(h: number) {
  return h % 1 === 0 ? String(h) : h.toFixed(1);
}

export function SummaryPanel({ schedules, clients, year, month, historicalSchedules, onClose }: Props) {
  const [expandedClients, setExpandedClients] = useState<Set<string>>(new Set());

  const summaries = useMemo<ClientSummary[]>(() => {
    return clients
      .map((client) => {
        const cs = schedules.filter((s) => s.clientId === client.id);
        if (cs.length === 0) return null;

        const serviceMap = new Map<string, { used: number; bonus: number; workerMap: Map<string, WorkerHours> }>();
        cs.forEach((s) => {
          const prev = serviceMap.get(s.service) ?? { used: 0, bonus: 0, workerMap: new Map() };
          const bonus = s.bonusHours ?? 0;
          
          // 인력별 시간 집계
          const workerPrev = prev.workerMap.get(s.workerId) ?? { 
            workerId: s.workerId, 
            workerName: s.workerName, 
            hours: 0, 
            bonusHours: 0, 
            count: 0 
          };
          prev.workerMap.set(s.workerId, {
            ...workerPrev,
            hours: workerPrev.hours + (s.hours ?? 0),
            bonusHours: workerPrev.bonusHours + bonus,
            count: workerPrev.count + 1,
          });
          
          serviceMap.set(s.service, {
            used: prev.used + (s.hours ?? 0) + bonus,
            bonus: prev.bonus + bonus,
            workerMap: prev.workerMap,
          });
        });

        const services: ServiceRow[] = Array.from(serviceMap.entries())
          .map(([service, { used, bonus, workerMap }]) => {
            const limitHours = client.serviceLimits?.[service];

            let carryoverHours = 0;
            const 복지부Base = service === "활동지원" ? (client.활동지원Voucher?.복지부 ?? 0) : 0;
            if (service === "활동지원" && 복지부Base > 0) {
              carryoverHours = calcActiveSupportCarryover(
                client.id, 복지부Base, client, historicalSchedules, year, month,
              );
            }
            const effectiveLimitHours = limitHours !== undefined ? limitHours + carryoverHours : undefined;

            let annualStats: ServiceRow["annualStats"] = undefined;
            if (service === "돌봄코치" && client.돌봄코치AnnualLimit !== undefined) {
              const stats = calcCareCoachAnnualStats(
                client.id, client.돌봄코치AnnualLimit, historicalSchedules, schedules, year,
              );
              annualStats = { ...stats, annualLimit: client.돌봄코치AnnualLimit };
            }

            // 인력 목록을 시간 순으로 정렬
            const workers = Array.from(workerMap.values()).sort((a, b) => (b.hours + b.bonusHours) - (a.hours + a.bonusHours));
            
            return { service, usedHours: used, bonusHours: bonus, limitHours, carryoverHours, 복지부Base, effectiveLimitHours, annualStats, workers };
          })
          .sort((a, b) => b.usedHours - a.usedHours);

        const totalBonus = cs.reduce((sum, s) => sum + (s.bonusHours ?? 0), 0);
        const totalUsed = cs.reduce((sum, s) => sum + (s.hours ?? 0), 0) + totalBonus;
        return { client, totalUsed, totalBonus, totalCount: cs.length, services };
      })
      .filter((s): s is ClientSummary => s !== null)
      .sort((a, b) => b.totalUsed - a.totalUsed);
  }, [schedules, clients, historicalSchedules, year, month]);

  const totalHours = summaries.reduce((sum, s) => sum + s.totalUsed, 0);
  const totalBonus = summaries.reduce((sum, s) => sum + s.totalBonus, 0);
  const totalCount = summaries.reduce((sum, s) => sum + s.totalCount, 0);

  // 초과된 서비스 개수
  const overLimitCount = summaries.reduce((sum, s) => {
    return sum + s.services.filter(svc => svc.effectiveLimitHours !== undefined && svc.usedHours > svc.effectiveLimitHours).length;
  }, 0);

  const toggleExpand = (clientId: string) => {
    setExpandedClients(prev => {
      const next = new Set(prev);
      if (next.has(clientId)) next.delete(clientId);
      else next.add(clientId);
      return next;
    });
  };

  return (
    <div className="fixed inset-y-0 right-0 w-96 bg-background shadow-2xl border-l border-border z-40 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-card">
        <div>
          <h3 className="text-base font-semibold text-foreground">{year}년 {month}월 바우처 현황</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{summaries.length}명 대상자</p>
        </div>
        <button 
          onClick={onClose} 
          className="w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-3 gap-3 p-4 bg-muted/30 border-b border-border">
        <div className="bg-card rounded-xl p-3 text-center border border-border">
          <p className="text-2xl font-bold text-foreground">{totalCount}</p>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide mt-1">총 근무</p>
        </div>
        <div className="bg-card rounded-xl p-3 text-center border border-border">
          <p className="text-2xl font-bold text-primary">{fmt(totalHours)}<span className="text-sm font-normal">h</span></p>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide mt-1">총 시간</p>
        </div>
        <div className={`rounded-xl p-3 text-center border ${overLimitCount > 0 ? "bg-red-50 border-red-200" : "bg-card border-border"}`}>
          <p className={`text-2xl font-bold ${overLimitCount > 0 ? "text-red-600" : "text-emerald-600"}`}>{overLimitCount}</p>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide mt-1">초과 서비스</p>
        </div>
      </div>

      {/* Client List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
        {summaries.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <svg className="w-12 h-12 opacity-30 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
            <p className="text-sm">이번 달 근무 기록이 없습니다</p>
          </div>
        )}

        {summaries.map(({ client, totalUsed, totalBonus: clientBonus, totalCount: clientCount, services }) => {
          const hasOverLimit = services.some(s => s.effectiveLimitHours !== undefined && s.usedHours > s.effectiveLimitHours);
          const isExpanded = expandedClients.has(client.id);

          return (
            <div 
              key={client.id} 
              className={`rounded-xl border overflow-hidden transition-all duration-200 ${hasOverLimit ? "border-red-200 bg-red-50/30" : "border-border bg-card"}`}
            >
              {/* Client Header - Clickable */}
              <button
                onClick={() => toggleExpand(client.id)}
                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors text-left"
              >
                <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold shrink-0 ${hasOverLimit ? "bg-red-100 text-red-600" : "bg-primary/10 text-primary"}`}>
                  {client.name.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-foreground">{client.name}</span>
                    {hasOverLimit && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-100 text-red-600">초과</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 mt-0.5">
                    <span className="text-xs text-muted-foreground">{clientCount}건</span>
                    <span className="text-xs font-medium text-foreground">{fmt(totalUsed)}h</span>
                    {clientBonus > 0 && (
                      <span className="text-xs text-amber-600">+{fmtH(clientBonus * 60)} 가산</span>
                    )}
                  </div>
                </div>
                <svg 
                  className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} 
                  fill="none" stroke="currentColor" viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {/* Service Details - Expandable */}
              {isExpanded && (
                <div className="px-4 pb-3 pt-1 space-y-2 border-t border-border/50">
                  {services.map(({ service, usedHours, bonusHours, effectiveLimitHours, carryoverHours, 복지부Base, annualStats, workers }) => {
                    const isOver = effectiveLimitHours !== undefined && usedHours > effectiveLimitHours;
                    const pct = effectiveLimitHours !== undefined ? Math.min((usedHours / effectiveLimitHours) * 100, 100) : null;
                    const color = SERVICE_COLORS[service] ?? "#6B7280";
                    const isAnnualOver = annualStats !== undefined && annualStats.remainingAnnual < 0;

                    return (
                      <div key={service} className="bg-muted/30 rounded-lg p-3">
                        {/* Service Header */}
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                            <span className="text-sm font-medium text-foreground">{service}</span>
                          </div>
                          <div className="text-right">
                            <span className={`text-sm font-bold ${isOver ? "text-red-600" : "text-foreground"}`}>
                              {fmt(usedHours)}h
                            </span>
                            {effectiveLimitHours !== undefined && (
                              <span className="text-sm text-muted-foreground"> / {fmt(effectiveLimitHours)}h</span>
                            )}
                          </div>
                        </div>

                        {/* Progress Bar */}
                        {pct !== null && (
                          <div className="w-full bg-muted rounded-full h-2 mb-2">
                            <div
                              className={`h-2 rounded-full transition-all duration-300 ${isOver ? "bg-red-500" : "bg-primary"}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}

                        {/* Details Row */}
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                          {bonusHours > 0 && (
                            <span className="text-amber-600">가산 +{fmtH(bonusHours * 60)}</span>
                          )}
                          {carryoverHours > 0 && (
                            <span className="text-blue-600">이월 +{fmt(carryoverHours)}h (복지부 {fmt(복지부Base)}h)</span>
                          )}
                          {isOver && effectiveLimitHours !== undefined && (
                            <span className="text-red-600 font-medium">초과 {fmt(usedHours - effectiveLimitHours)}h</span>
                          )}
                        </div>

                        {/* Worker Hours */}
                        {workers.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-border/50">
                            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1.5">지원인력별 근무</p>
                            <div className="space-y-1">
                              {workers.map((w) => {
                                const totalWorkerHours = w.hours + w.bonusHours;
                                return (
                                  <div key={w.workerId} className="flex items-center justify-between text-xs">
                                    <div className="flex items-center gap-2">
                                      <span className="w-5 h-5 rounded-full bg-background flex items-center justify-center text-[10px] font-medium text-muted-foreground">
                                        {w.workerName.charAt(0)}
                                      </span>
                                      <span className="text-foreground">{w.workerName}</span>
                                      <span className="text-muted-foreground">({w.count}건)</span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <span className="font-medium text-foreground">{fmt(totalWorkerHours)}h</span>
                                      {w.bonusHours > 0 && (
                                        <span className="text-amber-600 text-[10px]">+{fmtH(w.bonusHours * 60)}</span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Annual Stats for 돌봄코치 */}
                        {annualStats !== undefined && (
                          <div className={`mt-2 pt-2 border-t border-border/50 flex items-center justify-between ${isAnnualOver ? "text-red-600" : "text-muted-foreground"}`}>
                            <span className="text-xs">연간 누적</span>
                            <span className="text-xs font-medium">
                              {fmt(annualStats.usedSoFar)}h / {fmt(annualStats.annualLimit)}h
                              {isAnnualOver && <span className="text-red-500 ml-1">(초과 {fmt(-annualStats.remainingAnnual)}h)</span>}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick Service Summary when collapsed */}
              {!isExpanded && (
                <div className="px-4 pb-3 flex flex-wrap gap-1.5">
                  {services.map(({ service, usedHours, effectiveLimitHours }) => {
                    const isOver = effectiveLimitHours !== undefined && usedHours > effectiveLimitHours;
                    const color = SERVICE_COLORS[service] ?? "#6B7280";
                    return (
                      <span
                        key={service}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs ${isOver ? "bg-red-100 text-red-700" : "bg-muted text-foreground"}`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
                        {service} {fmt(usedHours)}h
                        {effectiveLimitHours !== undefined && (
                          <span className={isOver ? "text-red-500" : "text-muted-foreground"}>/{fmt(effectiveLimitHours)}</span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="border-t border-border px-5 py-4 bg-card">
        <div className="flex items-center justify-between">
          <div className="text-sm text-muted-foreground">
            총 <span className="font-medium text-foreground">{totalCount}</span>건
          </div>
          <div className="text-right">
            <span className="text-lg font-bold text-foreground">{fmt(totalHours)}h</span>
            {totalBonus > 0 && (
              <span className="text-sm text-amber-600 ml-2">+{fmtH(totalBonus * 60)} 가산</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
