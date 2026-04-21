// src/components/calendar/SummaryPanel.tsx
"use client";
import { useMemo } from "react";
import { SERVICE_COLORS } from "@/constants";
import type { Schedule, Client } from "@/types";

interface ClientSummary {
  client: Client;
  usedHours: number;
  count: number;
  byService: { service: string; hours: number }[];
}

interface Props {
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  onClose: () => void;
}

export function SummaryPanel({ schedules, clients, year, month, onClose }: Props) {
  const summaries = useMemo<ClientSummary[]>(() => {
    return clients
      .map((client) => {
        const cs = schedules.filter((s) => s.clientId === client.id);
        if (cs.length === 0) return null;
        const usedHours = cs.reduce((sum, s) => sum + (s.hours ?? 0), 0);
        const serviceMap = new Map<string, number>();
        cs.forEach((s) => serviceMap.set(s.service, (serviceMap.get(s.service) ?? 0) + (s.hours ?? 0)));
        const byService = Array.from(serviceMap.entries())
          .map(([service, hours]) => ({ service, hours }))
          .sort((a, b) => b.hours - a.hours);
        return { client, usedHours, count: cs.length, byService };
      })
      .filter((s): s is ClientSummary => s !== null)
      .sort((a, b) => b.usedHours - a.usedHours);
  }, [schedules, clients]);

  const totalHours = summaries.reduce((sum, s) => sum + s.usedHours, 0);
  const totalCount = summaries.reduce((sum, s) => sum + s.count, 0);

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
        {summaries.map(({ client, usedHours, count, byService }) => {
          const limit = client.monthlyLimitHours;
          const pct = limit ? Math.min((usedHours / limit) * 100, 100) : null;
          const isOver = limit !== undefined && usedHours > limit;

          return (
            <div key={client.id} className="rounded-lg border px-3 py-2.5 bg-white">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-semibold text-gray-800">{client.name}</span>
                <span className={`text-xs font-medium ${isOver ? "text-red-600" : "text-gray-600"}`}>
                  {usedHours % 1 === 0 ? usedHours : usedHours.toFixed(1)}h
                  {limit !== undefined && (
                    <span className="text-gray-400"> / {limit}h</span>
                  )}
                </span>
              </div>

              {pct !== null && (
                <div className="w-full bg-gray-100 rounded-full h-1.5 mb-1.5">
                  <div
                    className={`h-1.5 rounded-full transition-all ${isOver ? "bg-red-500" : "bg-blue-500"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
              {isOver && limit !== undefined && (
                <p className="text-[10px] text-red-500 mb-1">
                  초과 {(usedHours - limit) % 1 === 0 ? (usedHours - limit) : (usedHours - limit).toFixed(1)}h
                </p>
              )}

              <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                {byService.map(({ service, hours }) => (
                  <span key={service} className="text-[11px] text-gray-500 flex items-center gap-0.5">
                    <span
                      className="inline-block w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: SERVICE_COLORS[service] ?? "#6B7280" }}
                    />
                    {service} {hours % 1 === 0 ? hours : hours.toFixed(1)}h
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t px-4 py-3 text-xs text-gray-500 flex justify-between">
        <span>총 {totalCount}건</span>
        <span className="font-medium text-gray-700">
          {totalHours % 1 === 0 ? totalHours : totalHours.toFixed(1)}시간
        </span>
      </div>
    </div>
  );
}
