// src/features/calendar/components/ScenarioBanner.tsx
// 시나리오 편집 모드 배너 — 지금 보는 달력이 실제 근무표가 아니라 시나리오(복사본)임을 명확히 알린다.
"use client";
import { Button } from "@/components/ui/Button";
import type { ScenarioSaveStatus } from "@/features/calendar/components/useScenarioEditor";

const STATUS_LABEL: Record<ScenarioSaveStatus, string> = {
  idle: "",
  saving: "저장 중…",
  saved: "저장됨",
  error: "저장 실패 — 다시 시도됩니다",
};

export function ScenarioBanner({
  name,
  year,
  month,
  status,
  canPromote,
  onCompare,
  onPromote,
  onExit,
}: {
  name: string;
  year: number;
  month: number;
  status: ScenarioSaveStatus;
  canPromote: boolean;
  onCompare: () => void;
  onPromote: () => void;
  onExit: () => void;
}) {
  return (
    <div className="no-print flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
      <span className="text-base" aria-hidden>🧪</span>
      <span className="font-semibold">
        시나리오: {year}년 {month}월 · {name}
      </span>
      <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-xs font-medium">
        실제 근무표 아님 (초안)
      </span>
      {status !== "idle" && (
        <span className={`text-xs ${status === "error" ? "text-red-600" : "text-amber-700"}`}>
          {STATUS_LABEL[status]}
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={onCompare}>원본과 비교</Button>
        {canPromote && (
          <Button variant="primary" size="sm" onClick={onPromote}>실제로 적용</Button>
        )}
        <Button variant="secondary" size="sm" onClick={onExit}>편집 종료</Button>
      </div>
    </div>
  );
}
