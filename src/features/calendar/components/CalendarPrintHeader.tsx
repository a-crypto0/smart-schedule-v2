// src/features/calendar/components/CalendarPrintHeader.tsx
// 인쇄 전용 헤더 — 왼쪽에 제목("2026년 7월 근무표 (이름)"), 오른쪽 위에 지원인력 본인 근무 요약을 작게.
// 근무 일정이 지면의 주역이므로 요약은 헤더 우측의 작은 별도 공간에만 둔다(달력 표를 밀지 않음).
"use client";
import { useMemo } from "react";
import { fmt } from "@/features/calendar/components/summary/summaryShared";
import { aggregateWorkerByService, type WorkerSummary } from "@/domain/schedule/summaryAggregation";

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
  const byService = useMemo(
    () => (workerSummary ? aggregateWorkerByService(workerSummary.summary) : []),
    [workerSummary],
  );

  return (
    <div className="calendar-print-header hidden border-b py-2 print:block" data-pdf-show="true">
      <div className="flex items-start justify-between gap-4">
        <div className="calendar-print-title text-lg font-bold">
          {year}년 {month}월 근무표{titleName ? ` (${titleName})` : ""}
        </div>

        {workerSummary && (
          <div className="calendar-print-status shrink-0 rounded border border-slate-400 px-1.5 py-1 leading-tight">
            <div className="calendar-print-status-name mb-0.5 text-right font-bold">
              {workerSummary.workerName} · {workerSummary.summary.totalCount}건
            </div>
            {/* 바우처별 실근무·가산·사용 — 본인 근무에 해당하는 바우처만.
                열 이름은 현황 패널(summaryShared VoucherTable)과 같은 어휘를 쓴다. */}
            <table className="calendar-print-status-table tabular-nums">
              <thead>
                <tr>
                  <th className="pr-1.5 text-left font-semibold">바우처</th>
                  <th className="px-1 text-right font-semibold">실근무</th>
                  <th className="px-1 text-right font-semibold">가산</th>
                  <th className="pl-1 text-right font-semibold">사용</th>
                </tr>
              </thead>
              <tbody>
                {byService.map((row) => (
                  <tr key={row.service}>
                    <td className="pr-1.5 text-left">{row.service}</td>
                    <td className="px-1 text-right">{fmt(row.hours)}</td>
                    <td className="px-1 text-right">{row.bonus > 0 ? fmt(row.bonus) : "-"}</td>
                    <td className="pl-1 text-right font-bold">{fmt(row.total)}</td>
                  </tr>
                ))}
                <tr className="calendar-print-status-total font-bold">
                  <td className="pr-1.5 text-left">합계</td>
                  <td className="px-1 text-right">{fmt(workerSummary.summary.totalHours)}</td>
                  <td className="px-1 text-right">
                    {workerSummary.summary.totalBonus > 0 ? fmt(workerSummary.summary.totalBonus) : "-"}
                  </td>
                  <td className="pl-1 text-right">{fmt(workerSummary.summary.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
