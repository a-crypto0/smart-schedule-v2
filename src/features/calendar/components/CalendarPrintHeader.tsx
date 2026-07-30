// src/features/calendar/components/CalendarPrintHeader.tsx
// 인쇄 전용 헤더 — 왼쪽에 제목("2026년 7월 근무표 (이름)"), 오른쪽 위에 지원인력 본인 근무 요약을 작게.
// 근무 일정이 지면의 주역이므로 요약은 헤더 우측의 작은 별도 공간에만 둔다(달력 표를 밀지 않음).
"use client";
import { fmt } from "@/features/calendar/components/summary/summaryShared";
import type { WorkerSummary } from "@/domain/schedule/summaryAggregation";

export interface PrintWorkerSummary {
  workerName: string;
  summary: WorkerSummary;
}

interface Props {
  year: number;
  month: number;
  /** 제목 괄호에 붙일 이름 — 대상자 1명이면 대상자명, 지원인력만 1명 선택했으면 지원인력명. */
  titleName?: string;
  /** 지원인력 본인(또는 1명만 선택된 인력)의 근무 요약. 없으면 요약 영역을 렌더하지 않는다. */
  workerSummary?: PrintWorkerSummary;
}

export function CalendarPrintHeader({ year, month, titleName, workerSummary }: Props) {
  return (
    <div className="calendar-print-header hidden border-b py-2 print:block" data-pdf-show="true">
      <div className="flex items-start justify-between gap-4">
        <div className="calendar-print-title text-lg font-bold">
          {year}년 {month}월 근무표{titleName ? ` (${titleName})` : ""}
        </div>

        {workerSummary && (
          <div className="calendar-print-status shrink-0 rounded border border-slate-400 px-2 py-1 text-right leading-tight">
            <div className="calendar-print-status-name font-bold">{workerSummary.workerName}</div>
            <div className="calendar-print-status-total font-bold">
              총 {fmt(workerSummary.summary.total)}h
            </div>
            <div className="calendar-print-status-sub">
              실근무 {fmt(workerSummary.summary.totalHours)}h
              {workerSummary.summary.totalBonus > 0 && <> · 추가 {fmt(workerSummary.summary.totalBonus)}h</>}
              {" · "}{workerSummary.summary.totalCount}건
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
