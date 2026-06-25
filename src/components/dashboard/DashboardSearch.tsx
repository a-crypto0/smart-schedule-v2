"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { ClientSearchBox } from "@/components/ui/ClientSearchBox";
import type { Client } from "@/types";

/**
 * 대시보드 검색 바.
 * - 입주자명으로 검색하면 해당 대상자로 필터된 달력으로 이동한다.
 * - 날짜를 고르면 그 달/날짜의 달력으로 이동한다.
 */
export function DashboardSearch({ clients }: { clients: Client[] }) {
  const router = useRouter();
  const [date, setDate] = useState(() => format(new Date(), "yyyy-MM-dd"));

  const goDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    router.push(`/calendar?date=${date}`);
  };

  return (
    <div className="glass-card p-4 shadow-glass-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {clients.length > 0 && (
          <div className="flex-1">
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">입주자 검색</label>
            <ClientSearchBox
              clients={clients}
              onSelect={(id) => { if (id) router.push(`/calendar?clients=${id}`); }}
              placeholder="입주자명으로 검색"
              inputClassName="h-11 text-base"
            />
          </div>
        )}
        <form onSubmit={goDate} className="sm:w-auto">
          <label htmlFor="dashboard-date-search" className="block text-xs font-medium text-muted-foreground mb-1.5">날짜로 이동</label>
          <div className="flex gap-2">
            <input
              id="dashboard-date-search"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-11 text-base rounded-xl border border-white/70 bg-white/60 backdrop-blur-sm px-3 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/60"
            />
            <button
              type="submit"
              className="h-11 px-5 rounded-xl neumorphic-btn-primary text-sm font-semibold whitespace-nowrap"
            >
              이동
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
