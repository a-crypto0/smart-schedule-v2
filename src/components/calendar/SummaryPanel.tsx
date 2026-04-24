// src/components/calendar/SummaryPanel.tsx
"use client";
import { useMemo } from "react";
import { SERVICE_COLORS } from "@/constants";
import { fmtH } from "@/utils/workCalculation";
import type { Schedule, Client } from "@/types";

interface ServiceRow {
  service: string;
  usedHours: number;
  bonusHours: number;
  limitHours: number | undefined;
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
  onClose: () => void;
}

function fmt(h: number) {
  return h % 1 === 0 ? String(h) : h.toFixed(1);
}

export function SummaryPanel({ schedules, clients, year, month, onClose }: Props) {
  const summaries = useMemo<ClientSummary[]>(() => {
    return clients
      .map((client) => {
        const cs = schedules.filter((s) => s.clientId === client.id);
        if (cs.length === 0) return null;

        const serviceMap = new Map<string, { used: number; bonus: number }>();
        cs.forEach((s) => {
          const prev = serviceMap.get(s.service) ?? { used: 0, bonus: 0 };
          serviceMap.set(s.service, {
            used: prev.used + (s.hours ?? 0),
            bonus: prev.bonus + (s.bonusHours ?? 0),
          });
        });

        const services: ServiceRow[] = Array.from(serviceMap.entries())
          .map(([service, { used, bonus }]) => ({
            service,
            usedHours: used,
            bonusHours: bonus,
            limitHours: client.serviceLimits?.[service],
          }))
          .sort((a, b) => b.usedHours - a.usedHours);

        const totalUsed = cs.reduce((sum, s) => sum + (s.hours ?? 0), 0);
        const totalBonus = cs.reduce((sum, s) => sum + (s.bonusHours ?? 0), 0);
        return { client, totalUsed, totalBonus, totalCount: cs.length, services };
      })
      .filter((s): s is ClientSummary => s !== null)
      .sort((a, b) => b.totalUsed - a.totalUsed);
  }, [schedules, clients]);

  const totalHours = summaries.reduce((sum, s) => sum + s.totalUsed, 0);
  const totalBonus = summaries.reduce((sum, s) => sum + s.totalBonus, 0);
  const totalCount = summaries.reduce((sum, s) => sum + s.totalCount, 0);

  return (
    <div className="fixed inset-y-0 right-0 w-80 bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">바우처 현황 — {year}년 {month}월</h3>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {summaries.length === 0 && (
          <p className="text-xs text-gray-400 text-center py-8">이번 달 근무 기록이 없습니다.</p>
        )}
        {summaries.map(({ client, totalUsed, totalBonus: clientBonus, services }) => (
          <div key={client.id} className="rounded-lg border bg-white overflow-hidden">
            {/* Client header */}
            <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b">
              <span className="text-xs font-semibold text-gray-800">{client.name}</span>
              <span className="text-xs text-gray-500">
                {fmt(totalUsed)}h
                {clientBonus > 0 && (
                  <span className="text-orange-500 ml-1">(+{fmtH(clientBonus * 60)} 가산)</span>
                )}
              </span>
            </div>

            {/* Per-service rows */}
            <div className="px-3 py-2 space-y-2">
              {services.map(({ service, usedHours, bonusHours, limitHours }) => {
                const isOver = limitHours !== undefined && usedHours > limitHours;
                const pct = limitHours !== undefined ? Math.min((usedHours / limitHours) * 100, 100) : null;
                const color = SERVICE_COLORS[service] ?? "#6B7280";

                return (
                  <div key={service}>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="flex items-center gap-1.5 text-xs text-gray-700">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                        {service}
                      </span>
                      <span className={`text-xs font-medium ${isOver ? "text-red-600" : "text-gray-600"}`}>
                        {fmt(usedHours)}h
                        {bonusHours > 0 && (
                          <span className="text-orange-400 font-normal"> +{fmtH(bonusHours * 60)}</span>
                        )}
                        {limitHours !== undefined && (
                          <span className="text-gray-400 font-normal"> / {limitHours}h</span>
                        )}
                      </span>
                    </div>

                    {pct !== null && (
                      <div className="w-full bg-gray-100 rounded-full h-1.5">
                        <div
                          className={`h-1.5 rounded-full ${isOver ? "bg-red-500" : "bg-blue-500"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}

                    {isOver && limitHours !== undefined && (
                      <p className="text-[10px] text-red-500 mt-0.5 text-right">
                        초과 {fmt(usedHours - limitHours)}h
                      </p>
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
        <span className="font-medium text-gray-700">
          {fmt(totalHours)}h
          {totalBonus > 0 && (
            <span className="text-orange-500 ml-1">+{fmtH(totalBonus * 60)} 가산</span>
          )}
        </span>
      </div>
    </div>
  );
}
