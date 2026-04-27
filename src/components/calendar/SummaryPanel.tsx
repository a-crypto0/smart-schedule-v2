// src/components/calendar/SummaryPanel.tsx
"use client";
import { useMemo, useEffect, useState } from "react";
import { SERVICE_COLORS, LTC_RATE_SERVICES } from "@/constants";
import { fmtH } from "@/utils/workCalculation";
import { calcActiveSupportCarryover, calcCareCoachAnnualStats } from "@/utils/carryover";
import { getSeniorSessionCount } from "@/utils/workCalculation";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import type { Schedule, Client, UnitPrice } from "@/types";

interface ServiceRow {
  service: string;
  usedHours: number;
  bonusHours: number;
  limitHours: number | undefined;
  carryoverHours: number;
  복지부Base: number;
  effectiveLimitHours: number | undefined;
  annualStats?: { usedSoFar: number; remainingAnnual: number; annualLimit: number };
  totalCost: number;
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
  historicalSchedules: Schedule[]; // Jan ~ prev month (빈 배열 = 1월)
  onClose: () => void;
}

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

export function SummaryPanel({ schedules, clients, year, month, historicalSchedules, onClose }: Props) {
  const [unitPrices, setUnitPrices] = useState<UnitPrice[]>([]);

  useEffect(() => {
    const unsub = subscribeUnitPricesByYear(year, setUnitPrices);
    return unsub;
  }, [year]);

  const summaries = useMemo<ClientSummary[]>(() => {
    return clients
      .map((client) => {
        const cs = schedules.filter((s) => s.clientId === client.id);
        if (cs.length === 0) return null;

        const serviceMap = new Map<string, { used: number; bonus: number; cost: number }>();
        cs.forEach((s) => {
          // 시니어: 공휴일 자동 제외하고 카운트 (회차 기반)
          if (s.service !== "시니어" || !s.isPublicHolidaySession) {
            const prev = serviceMap.get(s.service) ?? { used: 0, bonus: 0, cost: 0 };
            const bonus = s.bonusHours ?? 0;
            const durationMin = Math.round((s.hours ?? 0) * 60);
            const visitCost = lookupUnitPrice(s.service, client.장기요양Grade, durationMin, unitPrices);
            serviceMap.set(s.service, {
              used: prev.used + (s.hours ?? 0) + bonus,
              bonus: prev.bonus + bonus,
              cost: prev.cost + visitCost,
            });
          }
        });

        const services: ServiceRow[] = Array.from(serviceMap.entries())
          .map(([service, { used, bonus, cost }]) => {
            let limitHours = client.serviceLimits?.[service];

            // 시니어: 회차 기반 (시간이 아닌 회차로 해석)
            let seniorSessionCount = 0;
            if (service === "시니어") {
              seniorSessionCount = getSeniorSessionCount(client.id, year, month, cs);
              // limitHours는 여전히 시니어SessionLimit (기본 20)
              limitHours = client.시니어SessionLimit ?? 20;
            }

            // 활동지원 복지부 이월 (복지부 배정분에만 적용)
            let carryoverHours = 0;
            const 복지부Base = service === "활동지원" ? (client.활동지원Voucher?.복지부 ?? 0) : 0;
            if (service === "활동지원" && 복지부Base > 0) {
              carryoverHours = calcActiveSupportCarryover(
                client.id, 복지부Base, client, historicalSchedules, year, month,
              );
            }
            const effectiveLimitHours = limitHours !== undefined ? limitHours + carryoverHours : undefined;

            // 돌봄코치 연간 통계
            let annualStats: ServiceRow["annualStats"] = undefined;
            if (service === "돌봄코치" && client.돌봄코치AnnualLimit !== undefined) {
              const stats = calcCareCoachAnnualStats(
                client.id, client.돌봄코치AnnualLimit, historicalSchedules, schedules, year,
              );
              annualStats = { ...stats, annualLimit: client.돌봄코치AnnualLimit };
            }

            // 시니어는 시간이 아닌 회차로 표시
            const displayUsedHours = service === "시니어" ? seniorSessionCount : used;
            return { service, usedHours: displayUsedHours, bonusHours: bonus, limitHours, carryoverHours, 복지부Base, effectiveLimitHours, annualStats, totalCost: cost };
          })
          .sort((a, b) => b.usedHours - a.usedHours);

        const totalBonus = cs.reduce((sum, s) => sum + (s.bonusHours ?? 0), 0);
        const totalUsed = cs.reduce((sum, s) => sum + (s.hours ?? 0), 0) + totalBonus;
        const totalCost = services.reduce((sum, r) => sum + r.totalCost, 0);
        return { client, totalUsed, totalBonus, totalCount: cs.length, totalCost, services };
      })
      .filter((s): s is ClientSummary => s !== null)
      .sort((a, b) => b.totalUsed - a.totalUsed);
  }, [schedules, clients, historicalSchedules, year, month, unitPrices]);

  const totalHours = summaries.reduce((sum, s) => sum + s.totalUsed, 0);
  const totalBonus = summaries.reduce((sum, s) => sum + s.totalBonus, 0);
  const totalCount = summaries.reduce((sum, s) => sum + s.totalCount, 0);
  const grandTotalCost = summaries.reduce((sum, s) => sum + s.totalCost, 0);

  return (
    <div className="fixed inset-y-0 right-0 w-80 bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">바우처 현황 — {year}년 {month}월</h3>
        <button onClick={onClose} aria-label="현황 패널 닫기" className="text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {summaries.length === 0 && (
          <p className="text-xs text-gray-400 text-center py-8">이번 달 근무 기록이 없습니다.</p>
        )}
        {summaries.map(({ client, totalUsed, totalBonus: clientBonus, totalCost: clientCost, services }) => (
          <div key={client.id} className="rounded-lg border bg-white overflow-hidden">
            {/* Client header */}
            <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b">
              <span className="text-xs font-semibold text-gray-800">{client.name}</span>
              <div className="text-right">
                <span className="text-xs text-gray-500">
                  {fmt(totalUsed)}h
                  {clientBonus > 0 && (
                    <span className="text-orange-500 ml-1">(+{fmtH(clientBonus * 60)} 가산)</span>
                  )}
                </span>
                {clientCost > 0 && (
                  <div className="text-[10px] text-emerald-600 font-medium">{fmtWon(clientCost)}</div>
                )}
              </div>
            </div>

            {/* Per-service rows */}
            <div className="px-3 py-2 space-y-2">
              {services.map(({ service, usedHours, bonusHours, effectiveLimitHours, carryoverHours, 복지부Base, annualStats, totalCost: svcCost }) => {
                const isOver = effectiveLimitHours !== undefined && usedHours > effectiveLimitHours;
                const pct = effectiveLimitHours !== undefined ? Math.min((usedHours / effectiveLimitHours) * 100, 100) : null;
                const color = SERVICE_COLORS[service] ?? "#6B7280";
                const isAnnualOver = annualStats !== undefined && annualStats.remainingAnnual < 0;
                const isSenior = service === "시니어";
                const unit = isSenior ? "회" : "h";

                return (
                  <div key={service}>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="flex items-center gap-1.5 text-xs text-gray-700">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        {service}
                      </span>
                      <div className="text-right">
                        <span className={`text-xs font-medium ${isOver ? "text-red-600" : "text-gray-600"}`}>
                          {fmt(usedHours)}{unit}
                          {bonusHours > 0 && !isSenior && (
                            <span className="text-orange-400 font-normal"> +{fmtH(bonusHours * 60)}</span>
                          )}
                          {effectiveLimitHours !== undefined && (
                            <span className="text-gray-400 font-normal"> / {fmt(effectiveLimitHours)}{unit}</span>
                          )}
                        </span>
                        {svcCost > 0 && (
                          <div className="text-[10px] text-emerald-600">{fmtWon(svcCost)}</div>
                        )}
                      </div>
                    </div>

                    {/* 이월 표시 (활동지원 복지부만, 시니어 제외) */}
                    {carryoverHours > 0 && !isSenior && (
                      <p className="text-[10px] text-blue-500 text-right mb-0.5">
                        복지부 {fmt(복지부Base)}h + 이월 {fmt(carryoverHours)}h
                      </p>
                    )}

                    {pct !== null && (
                      <div className="w-full bg-gray-100 rounded-full h-1.5">
                        <div
                          className={`h-1.5 rounded-full ${isOver ? "bg-red-500" : "bg-blue-500"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}

                    {isOver && effectiveLimitHours !== undefined && (
                      <p className="text-[10px] text-red-500 mt-0.5 text-right">
                        초과 {fmt(usedHours - effectiveLimitHours)}h
                      </p>
                    )}

                    {/* 돌봄코치 연간 현황 */}
                    {annualStats !== undefined && (
                      <div className="mt-1 flex items-center justify-between">
                        <span className="text-[10px] text-gray-400">연간 누적</span>
                        <span className={`text-[10px] font-medium ${isAnnualOver ? "text-red-600" : "text-gray-500"}`}>
                          {fmt(annualStats.usedSoFar)}h / {fmt(annualStats.annualLimit)}h
                          {isAnnualOver && (
                            <span className="text-red-500 ml-1">(초과 {fmt(-annualStats.remainingAnnual)}h)</span>
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t px-4 py-3 text-xs text-gray-500 flex justify-between">
        <span>총 {totalCount}건</span>
        <div className="text-right">
          <span className="font-medium text-gray-700">
            {fmt(totalHours)}h
            {totalBonus > 0 && (
              <span className="text-orange-500 ml-1">+{fmtH(totalBonus * 60)} 가산</span>
            )}
          </span>
          {grandTotalCost > 0 && (
            <div className="text-emerald-600 font-medium">{fmtWon(grandTotalCost)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
