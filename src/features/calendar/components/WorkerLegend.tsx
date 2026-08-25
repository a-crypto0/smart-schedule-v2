// src/features/calendar/components/WorkerLegend.tsx
// 지원인력 색 범례 — 카드 색을 "인력별"로 볼 때만 나온다(서비스별은 ServiceLegend).
// UnifiedCalendar 인라인 JSX에서 분리(동작 불변).
"use client";
import { getWorkerColor, type WorkerColor } from "@/features/calendar/components/helpers/workerColors";

interface Props {
  /** 이번 달에 실제로 근무가 있는 지원인력만 (id·이름만 쓴다) */
  workers: Array<{ id: string; name: string }>;
  workerColorMap: Map<string, WorkerColor>;
}

export function WorkerLegend({ workers, workerColorMap }: Props) {
  return (
    <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 bg-muted/40 border-b border-border text-xs">
      <span className="font-medium text-muted-foreground">지원인력</span>
      {workers.length === 0 && (
        <span className="text-muted-foreground">표시할 근무가 없습니다</span>
      )}
      {workers.map((w) => (
        <span key={w.id} className="flex items-center gap-1.5">
          <span
            className="w-3 h-3 rounded-sm shrink-0"
            style={{ backgroundColor: getWorkerColor(w.id, workerColorMap).solid }}
          />
          <span className="text-foreground">{w.name}</span>
        </span>
      ))}
    </div>
  );
}
