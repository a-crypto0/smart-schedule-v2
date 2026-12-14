// src/features/calendar/components/summary/WorkerStatsSection.tsx
// 현황 패널의 '근무자별 실적' — 시작일 달 귀속(급여와 같다), 서비스별 시간·건수와 홈 '담당 지원인력' 카드와 같은 메모.
"use client";
import type { buildWorkerMonthStats } from "@/domain/schedule/workerMonthStats";
import { fmt } from "./summaryShared";

export function WorkerStatsSection({ stats }: { stats: ReturnType<typeof buildWorkerMonthStats> }) {
  if (stats.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-3 py-2 bg-muted/50 border-b border-border">
        <span className="text-xs font-semibold text-foreground">근무자별 실적</span>
      </div>
      <div className="px-3 py-2 space-y-2">
        {stats.map(({ id, name, total, byService, countByService, memo }) => {
          const svcEntries = Object.entries(byService).sort((a, b) => b[1] - a[1]);
          return (
            <div key={id}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-foreground">{name}</span>
                <span className="text-xs text-muted-foreground">{fmt(total)}h</span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {/* 건수는 요양급여(방문당 청구)에서 특히 필요해 표 라벨에서 여기로 옮겼다. */}
                {svcEntries
                  .map(([svc, h]) => `${svc} ${fmt(h)}h (${countByService[svc] ?? 0}회)`)
                  .join(" · ")}
              </p>
              {memo && (
                <p className="text-xs text-amber-700 whitespace-pre-wrap leading-5 mt-0.5">📝 {memo}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
