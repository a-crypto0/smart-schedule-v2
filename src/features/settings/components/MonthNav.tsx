// src/features/settings/components/MonthNav.tsx
// 관리 화면 머리줄의 달 이동 — 이전 달 · YYYY.MM · 다음 달. 급여·자부담 명세서와 주거코치 근무표가 같은 줄을 복사해 두던 것(A6-074).
"use client";
import { Button } from "@/components/ui/Button";
import { pad2 } from "@/domain/shared/dateHelpers";

export function MonthNav({ year, month, onMove }: { year: number; month: number; onMove: (delta: -1 | 1) => void }) {
  return (
    <>
      <Button type="button" variant="ghost" size="icon" onClick={() => onMove(-1)} aria-label="이전 달">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
      </Button>
      <span className="w-24 text-center text-sm font-semibold text-foreground">
        {year}.{pad2(month)}
      </span>
      <Button type="button" variant="ghost" size="icon" onClick={() => onMove(1)} aria-label="다음 달">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
      </Button>
    </>
  );
}
