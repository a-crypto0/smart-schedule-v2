"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getDay, getDaysInMonth } from "date-fns";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { fetchSchedulesByWorkers } from "@/services/schedule.service";
import type { Worker, WorkerAxisShift } from "@/types";

interface Props {
  workers: Worker[];
  year: number;
  month: number;
  onClose: () => void;
}

/** 다른 팀 지원인력의 월 근무를 보는 읽기 전용 창. 대상자 정보는 서버에서 제외한다. */
export function WorkerScheduleViewer({ workers, year: initialYear, month: initialMonth, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [period, setPeriod] = useState({ year: initialYear, month: initialMonth });
  const [shifts, setShifts] = useState<WorkerAxisShift[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const viewedMonths = useRef(new Map<string, WorkerAxisShift[]>());
  const matches = useMemo(
    () => workers.filter((worker) => matchesNameQuery(worker.name, query)).sort((a, b) => a.name.localeCompare(b.name, "ko")),
    [workers, query],
  );
  const selectedWorker = workers.find((worker) => worker.id === workerId);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!workerId) { setShifts([]); return; }
    const cacheKey = `${workerId}:${period.year}-${period.month}`;
    const cached = viewedMonths.current.get(cacheKey);
    if (cached) { setShifts(cached); setError(false); setLoading(false); return; }
    let cancelled = false;
    setShifts([]);
    setError(false);
    setLoading(true);
    // 이미 구독 중인 디렉터리에서 사람을 고른 후에만, 한 사람·한 달의 기존 캐시를 읽는다.
    fetchSchedulesByWorkers([workerId], period.year, period.month)
      .then((result) => { if (!cancelled) { viewedMonths.current.set(cacheKey, result); setShifts(result); } })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [workerId, period.year, period.month, retry]);

  const changeMonth = (offset: number) => {
    const next = new Date(period.year, period.month - 1 + offset, 1);
    setPeriod({ year: next.getFullYear(), month: next.getMonth() + 1 });
  };
  const firstWeekday = getDay(new Date(period.year, period.month - 1, 1));
  const daysInMonth = getDaysInMonth(new Date(period.year, period.month - 1, 1));
  const byDay = new Map<number, WorkerAxisShift[]>();
  for (const shift of shifts) {
    const [shiftYear, shiftMonth, shiftDay] = shift.date.split("-").map(Number);
    if (shiftYear !== period.year || shiftMonth !== period.month) continue;
    byDay.set(shiftDay, [...(byDay.get(shiftDay) ?? []), shift]);
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-2 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="지원인력 근무표 열람" className="flex h-[min(92vh,900px)] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-background shadow-xl">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="font-semibold">지원인력 근무표 열람</h2>
            <p className="text-xs text-muted-foreground">다른 팀의 근무도 볼 수 있습니다. 대상자 정보는 표시하지 않습니다.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="근무표 열람 닫기" className="rounded px-3 py-1.5 text-sm hover:bg-muted">닫기</button>
        </header>
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[220px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
          <aside className="flex max-h-48 min-h-0 flex-col border-b border-border md:max-h-none md:border-b-0 md:border-r">
            <label htmlFor="worker-schedule-search" className="px-3 pt-3 text-sm font-medium">지원인력 검색</label>
            <input id="worker-schedule-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="이름·초성 검색" className="m-3 rounded border border-border bg-background px-2 py-1.5 text-sm" />
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
              {matches.map((worker) => (
                <button key={worker.id} type="button" onClick={() => setWorkerId(worker.id)} aria-pressed={workerId === worker.id} className={`block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted ${workerId === worker.id ? "bg-primary/10 font-medium text-primary" : ""}`}>{worker.name}</button>
              ))}
              {matches.length === 0 && <p className="px-2 text-sm text-muted-foreground">검색 결과가 없습니다.</p>}
            </div>
          </aside>
          <div className="min-h-0 overflow-y-auto p-3 sm:p-4">
            {!selectedWorker ? <p className="py-12 text-center text-sm text-muted-foreground">왼쪽에서 지원인력을 선택하세요.</p> : <>
              <div className="mb-3 flex items-center justify-center gap-3">
                <button type="button" onClick={() => changeMonth(-1)} aria-label="이전 달" className="rounded px-2 py-1 hover:bg-muted">‹</button>
                <h3 className="min-w-40 text-center font-semibold">{selectedWorker.name} · {period.year}년 {period.month}월</h3>
                <button type="button" onClick={() => changeMonth(1)} aria-label="다음 달" className="rounded px-2 py-1 hover:bg-muted">›</button>
              </div>
              {loading && <p role="status" className="pb-2 text-center text-sm text-muted-foreground">근무표를 불러오는 중입니다.</p>}
              {error && <p role="alert" className="pb-2 text-center text-sm text-destructive">근무표를 불러오지 못했습니다. <button type="button" onClick={() => setRetry((n) => n + 1)} className="underline">다시 시도</button></p>}
              {!loading && !error && shifts.length === 0 && <p className="pb-2 text-center text-sm text-muted-foreground">이번 달 근무가 없습니다.</p>}
              <div className="grid grid-cols-7 border-l border-t border-border text-center text-xs sm:text-sm">
                {["일", "월", "화", "수", "목", "금", "토"].map((day) => <div key={day} className="border-b border-r border-border bg-muted/50 py-2 font-medium">{day}</div>)}
                {Array.from({ length: firstWeekday }, (_, index) => <div key={`blank-${index}`} className="min-h-20 border-b border-r border-border bg-muted/20" />)}
                {Array.from({ length: daysInMonth }, (_, index) => {
                  const day = index + 1;
                  return <div key={day} className="min-h-20 border-b border-r border-border p-1 text-left sm:min-h-28">
                    <span className="font-medium">{day}</span>
                    {(byDay.get(day) ?? []).map((shift) => <div key={shift.id} className="mt-1 rounded border border-primary/30 bg-primary/5 px-1 py-0.5 text-[10px] leading-tight sm:text-xs" title={`${shift.service} ${shift.startTime}~${shift.endTime}`}>
                      <span className="block truncate">{shift.service}</span>
                      <span className="block">{shift.startTime}~{shift.endTime}</span>
                    </div>)}
                  </div>;
                })}
              </div>
            </>}
          </div>
        </div>
      </section>
    </div>
  );
}
