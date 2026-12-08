// src/features/dashboard/components/DashboardSearch.tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { ClientSearchBox } from "@/components/ui/ClientSearchBox";
import { calendarHref } from "@/features/calendar/calendarLaunch";
import type { Client } from "@/types";

/**
 * 대시보드 검색 바.
 * - 대상자명으로 검색하면 해당 대상자로 필터된 달력으로 이동한다.
 * - 날짜를 고르면 그 달/날짜의 달력으로 이동한다.
 * 근무표 주소는 `calendarHref` 하나로 만든다(만드는 쪽·읽는 쪽이 같은 파일을 쓴다).
 */
export function DashboardSearch({ clients, embedded = false }: {
  clients: Client[];
  /** 홈 머리줄(파란 띠) 안에 넣는다 — 카드 테두리를 빼고 글자를 밝은 색으로. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const [date, setDate] = useState(() => format(new Date(), "yyyy-MM-dd"));

  const goDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    router.push(calendarHref({ date }));
  };

  return (
    <div className={embedded ? "" : "bg-card rounded-xl border border-border/60 p-4 shadow-sm"}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {clients.length > 0 && (
          <div className="flex-1">
            <label className={`block text-xs font-medium mb-1.5 ${embedded ? "text-primary-foreground/85" : "text-muted-foreground"}`}>대상자 검색</label>
            <ClientSearchBox
              clients={clients}
              onSelect={(id) => { if (id) router.push(calendarHref({ clients: [id] })); }}
              placeholder="이름 또는 초성 (예: ㄱㄱㅅ)"
              inputClassName="h-11 text-base"
            />
          </div>
        )}
        <form onSubmit={goDate} className="sm:w-auto">
          <label htmlFor="dashboard-date-search" className={`block text-xs font-medium mb-1.5 ${embedded ? "text-primary-foreground/85" : "text-muted-foreground"}`}>날짜로 이동</label>
          <div className="flex gap-2">
            <input
              id="dashboard-date-search"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-11 text-base rounded-lg border border-border bg-card px-3 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="submit"
              className={`h-11 px-4 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${embedded ? "bg-white text-primary hover:bg-white/90" : "bg-primary text-primary-foreground hover:bg-primary/90"}`}
            >
              이동
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
