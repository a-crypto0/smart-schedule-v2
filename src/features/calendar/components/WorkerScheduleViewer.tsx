// src/features/calendar/components/WorkerScheduleViewer.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getDay, getDaysInMonth } from "date-fns";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { fetchSchedulesByWorkers, fetchWorkerMonthSummary } from "@/services/schedule.service";
import { WorkerMonthSummaryView, workerSummaryClientColor } from "@/features/calendar/components/WorkerMonthSummaryView";
import type { Worker, WorkerAxisShift, WorkerMonthSummary } from "@/types";
import { WEEKDAY_LABELS } from "@/constants";

interface Props {
  workers: Worker[];
  year: number;
  month: number;
  onClose: () => void;
}

/**
 * 대상자별 현황 — 달력의 대상자별 색과 현황 탭이 함께 쓴다. 인력을 고른 뒤에만,
 * 한 사람·한 달씩 서버에서 받아 창이 열린 동안 재사용한다.
 */
function useWorkerMonthSummary(workerId: string, year: number, month: number) {
  // 결과를 요청 키와 함께 둔다 — 인력을 바꾼 직후 한 프레임이라도 앞 사람의 현황이 보이지 않게.
  const [summary, setSummary] = useState<{ key: string; value: WorkerMonthSummary } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const viewed = useRef(new Map<string, WorkerMonthSummary>());
  const cacheKey = `${workerId}:${year}-${month}`;
  useEffect(() => {
    if (!workerId) return;
    const cached = viewed.current.get(cacheKey);
    if (cached) { setSummary({ key: cacheKey, value: cached }); setError(false); setLoading(false); return; }
    let cancelled = false;
    setSummary(null);
    setError(false);
    setLoading(true);
    fetchWorkerMonthSummary(workerId, year, month)
      .then((result) => { if (!cancelled) { viewed.current.set(cacheKey, result); setSummary({ key: cacheKey, value: result }); } })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [cacheKey, workerId, year, month, retry]);
  return { summary: summary?.key === cacheKey ? summary.value : null, loading, error, retry: () => setRetry((n) => n + 1) };
}

/** 다른 팀 지원인력의 월 근무를 보는 읽기 전용 창. 담당·팀 밖 대상자는 서버가 이름을 빼고 보낸다. */
export function WorkerScheduleViewer({ workers, year: initialYear, month: initialMonth, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [period, setPeriod] = useState({ year: initialYear, month: initialMonth });
  const [shifts, setShifts] = useState<WorkerAxisShift[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const viewedMonths = useRef(new Map<string, WorkerAxisShift[]>());
  const [view, setView] = useState<"calendar" | "summary">("calendar");
  const clientSummary = useWorkerMonthSummary(workerId, period.year, period.month);
  // 근무 id → 대상자(색 번호·표시 이름). 현황을 아직 못 받았으면 비어 있어 기본 색으로 그린다.
  const clientByShift = useMemo(() => {
    const map = new Map<string, { index: number; name: string }>();
    clientSummary.summary?.clients.forEach((client, index) => {
      for (const id of client.shiftIds) map.set(id, { index, name: client.name });
    });
    return map;
  }, [clientSummary.summary]);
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
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-2 sm:p-5">
      {/* 바깥(어두운 바탕)을 누르면 닫는다. 바탕을 창과 나란히 둔 click이라(`Modal`과 같은 틀)
          ① iPhone(iOS Safari)에서도 탭이 닫는다 — 예전 바탕은 mousedown만 들어 탭을 받지 못했다(사용자 결정 2026-11-18, A6-072).
          ② 창 안에서 누른 채 바탕에서 뗀 것은 닫지 않는다 — click이 바탕이 아니라 둘을 품은 바깥 틀에 온다.
          ③ 누르는 순간(touchstart·pointerdown)이 아니라 뗄 때 닫아, 닫힌 뒤 같은 탭이 아래 근무표 단추를 누르지 않는다. */}
      <div data-testid="worker-schedule-backdrop" aria-hidden="true" className="absolute inset-0" onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-label="지원인력 근무표 열람" className="relative flex h-[min(92vh,900px)] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-background shadow-xl">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="font-semibold">지원인력 근무표 열람</h2>
            <p className="text-xs text-muted-foreground">다른 팀의 근무도 볼 수 있습니다. 담당·팀 밖 대상자는 이름 없이 표시합니다.</p>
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
              <div role="tablist" aria-label="보기" className="mb-3 flex justify-center gap-1 text-sm">
                {([["calendar", "달력"], ["summary", "대상자별 현황"]] as const).map(([key, label]) => (
                  <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)} className={`rounded px-3 py-1 ${view === key ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{label}</button>
                ))}
              </div>
              {view === "summary" ? <>
                {clientSummary.loading && <p role="status" className="pb-2 text-center text-sm text-muted-foreground">현황을 불러오는 중입니다.</p>}
                {clientSummary.error && <p role="alert" className="pb-2 text-center text-sm text-destructive">현황을 불러오지 못했습니다. <button type="button" onClick={clientSummary.retry} className="underline">다시 시도</button></p>}
                {clientSummary.summary && <WorkerMonthSummaryView summary={clientSummary.summary} />}
              </> : <>
              {loading && <p role="status" className="pb-2 text-center text-sm text-muted-foreground">근무표를 불러오는 중입니다.</p>}
              {error && <p role="alert" className="pb-2 text-center text-sm text-destructive">근무표를 불러오지 못했습니다. <button type="button" onClick={() => setRetry((n) => n + 1)} className="underline">다시 시도</button></p>}
              {!loading && !error && shifts.length === 0 && <p className="pb-2 text-center text-sm text-muted-foreground">이번 달 근무가 없습니다.</p>}
              {clientSummary.summary && clientSummary.summary.clients.length > 0 && (
                <ul aria-label="대상자 색 구분" className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {clientSummary.summary.clients.map((client, index) => (
                    <li key={client.key} className="flex items-center gap-1">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: workerSummaryClientColor(index).accent }} />
                      <span className={client.visible ? "text-foreground" : "text-muted-foreground"}>{client.name}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid grid-cols-7 border-l border-t border-border text-center text-xs sm:text-sm">
                {WEEKDAY_LABELS.map((day) => <div key={day} className="border-b border-r border-border bg-muted/50 py-2 font-medium">{day}</div>)}
                {Array.from({ length: firstWeekday }, (_, index) => <div key={`blank-${index}`} className="min-h-20 border-b border-r border-border bg-muted/20" />)}
                {Array.from({ length: daysInMonth }, (_, index) => {
                  const day = index + 1;
                  return <div key={day} className="min-h-20 border-b border-r border-border p-1 text-left sm:min-h-28">
                    <span className="font-medium">{day}</span>
                    {(byDay.get(day) ?? []).map((shift) => {
                      const client = clientByShift.get(shift.id);
                      const color = client ? workerSummaryClientColor(client.index) : null;
                      return <div key={shift.id} className={`mt-1 rounded border border-l-4 px-1 py-0.5 text-[10px] leading-tight sm:text-xs ${color ? `${color.bg} ${color.border}` : "border-primary/30 bg-primary/5"}`} style={color ? { borderLeftColor: color.accent } : undefined} title={`${client ? `${client.name} · ` : ""}${shift.service} ${shift.startTime}~${shift.endTime}`}>
                      <span className="block truncate">{shift.service}</span>
                      <span className="block">{shift.startTime}~{shift.endTime}</span>
                    </div>;
                    })}
                  </div>;
                })}
              </div>
              </>}
            </>}
          </div>
        </div>
      </section>
    </div>
  );
}
