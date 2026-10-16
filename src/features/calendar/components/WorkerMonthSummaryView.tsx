// src/features/calendar/components/WorkerMonthSummaryView.tsx
// 지원인력 근무표 열람의 "대상자별 현황" 표. 집계는 서버(/api/schedules/worker-summary)가 하고
// 여기서는 그리기만 한다 — 담당·팀 밖 대상자는 이미 익명 라벨로 와 있다.
"use client";
import { SERVICE_COLORS } from "@/constants";
import { fmt } from "@/features/calendar/components/summary/summaryShared";
import { CLIENT_COLORS } from "@/features/calendar/components/cards/TodoCard";
import type { WorkerMonthSummary } from "@/types";

/** 현황의 n번째 대상자 색 — 열람 달력의 근무 색과 같은 번호를 쓴다. */
export function workerSummaryClientColor(index: number) {
  return CLIENT_COLORS[index % CLIENT_COLORS.length];
}

function won(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

function HoursText({ hours, bonus }: { hours: number; bonus: number }) {
  return (
    <>
      <b className="text-foreground">{fmt(hours + bonus)}h</b>
      {bonus > 0 && <span className="text-amber-600"> (실근무 {fmt(hours)} · 가산 {fmt(bonus)})</span>}
    </>
  );
}

export function WorkerMonthSummaryView({ summary }: { summary: WorkerMonthSummary }) {
  if (summary.clients.length === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">이번 달 근무가 없습니다.</p>;
  }
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-muted-foreground">이번 달 총 근무</span>
          <span><HoursText hours={summary.totalHours} bonus={summary.totalBonus} /> · {summary.totalCount}건</span>
        </div>
        {summary.totalAmount !== undefined && (
          <div className="mt-1 flex justify-between text-xs text-muted-foreground">
            <span>장기요양 금액</span>
            <b className="text-foreground">{won(summary.totalAmount)}</b>
          </div>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          근무 시작일 기준으로 집계합니다. 시간은 실근무와 가산을 합한 값입니다.
        </p>
      </div>
      {summary.missingUnitPrice && (
        <p role="alert" className="text-xs text-amber-700">
          장기요양 단가가 등록되지 않은 근무가 있어 일부 금액이 0원으로 잡혔습니다. 설정의 단가표를 확인해주세요.
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {summary.clients.map((client, index) => (
          <section key={client.key} className="overflow-hidden rounded-lg border border-border bg-card" aria-label={client.name}>
            <header className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2 text-xs">
              <span className={`flex items-center gap-1.5 font-semibold ${client.visible ? "text-foreground" : "text-muted-foreground"}`}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: workerSummaryClientColor(index).accent }} />
                {client.name}
              </span>
              <span className="text-muted-foreground"><HoursText hours={client.hours} bonus={client.bonus} /> · {client.count}건</span>
            </header>
            <ul className="space-y-1 px-3 py-2 text-xs">
              {client.services.map((row) => (
                <li key={row.service} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-foreground">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: SERVICE_COLORS[row.service] ?? "#6B7280" }} />
                    {row.service}
                  </span>
                  <span className="text-right text-muted-foreground">
                    <HoursText hours={row.hours} bonus={row.bonus} /> · {row.count}건
                    {row.amount !== undefined && <> · <b className="text-foreground">{won(row.amount)}</b></>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
