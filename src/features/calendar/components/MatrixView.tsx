// src/features/calendar/components/MatrixView.tsx
// 매트릭스(표) 뷰 — 행=사람(지원인력/대상자), 열=날짜. 엑셀 근무표와 같은 배치.
// 첫 열은 sticky로 고정하고 가로 스크롤한다. 셀의 근무를 누르면 편집 모달이 열린다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { buildScheduleMatrix, compactTimeRange, type MatrixAxis } from "@/features/calendar/components/helpers/matrix";
import { resolveScheduleCardColors, type WorkerColor } from "@/features/calendar/components/helpers/workerColors";
import { PairSupportBadge, pairSupportTitle } from "@/features/calendar/components/cards/PairSupportBadge";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

interface Props {
  year: number;
  month: number;
  schedules: Schedule[]; // 이번 달 + 현재 필터
  holidaySet: Set<string>;
  readOnly: boolean;
  isLoading: boolean;
  workerColors?: Map<string, WorkerColor>;
  adjustedScheduleIds?: Set<string>;
  lonePairScheduleIds?: Set<string>;
  onScheduleClick: (s: Schedule) => void;
}

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;
const AXIS_STORAGE_KEY = "calendarMatrixAxis";

export function MatrixView({ year, month, schedules, holidaySet, readOnly, isLoading, workerColors, adjustedScheduleIds, lonePairScheduleIds, onScheduleClick }: Props) {
  const [axis, setAxis] = useState<MatrixAxis>("worker");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(AXIS_STORAGE_KEY);
      if (saved === "worker" || saved === "client") setAxis(saved);
    } catch { /* storage 불가 환경 무시 */ }
  }, []);

  const changeAxis = (next: MatrixAxis) => {
    setAxis(next);
    try { localStorage.setItem(AXIS_STORAGE_KEY, next); } catch { /* storage 불가 환경 무시 */ }
  };

  const matrix = useMemo(
    () => buildScheduleMatrix(schedules, axis, year, month),
    [schedules, axis, year, month],
  );

  const dayMeta = useMemo(
    () =>
      matrix.dates.map((date) => {
        const dow = new Date(`${date}T00:00:00`).getDay();
        const isHoliday = holidaySet.has(date);
        return {
          date,
          dayNumber: Number(date.slice(-2)),
          label: DAY_LABELS[dow],
          colorClass: isHoliday || dow === 0 ? "text-red-500" : dow === 6 ? "text-blue-500" : "text-muted-foreground",
        };
      }),
    [matrix.dates, holidaySet],
  );

  return (
    <div className="p-3 space-y-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center bg-secondary rounded-lg p-0.5">
          <button
            onClick={() => changeAxis("worker")}
            className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${
              axis === "worker" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            지원인력별
          </button>
          <button
            onClick={() => changeAxis("client")}
            className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${
              axis === "client" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            대상자별
          </button>
        </div>
        <p className="text-xs text-muted-foreground">한 줄이 한 사람의 한 달입니다. 시간을 누르면 수정할 수 있습니다.</p>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground text-center py-12">불러오는 중...</p>
      ) : matrix.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-12">
          표시할 근무가 없습니다. 대상자 필터를 확인해주세요.
        </p>
      ) : (
        <div className="overflow-x-auto border border-border rounded-lg">
          <table className="text-xs border-collapse">
            <thead>
              <tr className="bg-muted">
                <th className="sticky left-0 z-10 bg-muted px-3 py-2 text-left font-medium text-muted-foreground min-w-[7rem] border-b border-r border-border">
                  {axis === "worker" ? "지원인력" : "대상자"}
                </th>
                {dayMeta.map((d) => (
                  <th key={d.date} className={`px-1 py-1.5 font-medium text-center min-w-[3.5rem] border-b border-border ${d.colorClass}`}>
                    <div className="leading-tight">{d.dayNumber}</div>
                    <div className="leading-tight font-normal">{d.label}</div>
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium text-muted-foreground min-w-[4.5rem] border-b border-l border-border">합계</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {matrix.rows.map((row) => (
                <tr key={row.key} className="bg-card">
                  <td className="sticky left-0 z-10 bg-card px-3 py-1.5 font-medium text-foreground whitespace-nowrap border-r border-border">
                    {row.name}
                  </td>
                  {dayMeta.map((d) => {
                    const bucket = row.cells.get(d.date);
                    return (
                      <td key={d.date} className="px-0.5 py-1 align-top text-center">
                        {bucket?.map((s) => {
                          const isVacant = isVacantWorkerId(s.workerId);
                          const colors = resolveScheduleCardColors(s.service, s.workerId, workerColors);
                          const isAdjusted = adjustedScheduleIds?.has(s.id) ?? false;
                          const pairAlone = lonePairScheduleIds?.has(s.id) ?? false;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              disabled={readOnly}
                              onClick={readOnly ? undefined : () => onScheduleClick(s)}
                              title={`${s.clientName} · ${s.service} · ${s.workerName}${isVacant ? "(미배정)" : ""} · ${s.startTime}-${s.endTime}${isAdjusted ? " · 조정됨(패턴과 다름)" : ""}${pairSupportTitle(s.pairSupport, pairAlone)}`}
                              className={`block w-full rounded px-1 py-0.5 mb-0.5 last:mb-0 whitespace-nowrap ${isAdjusted ? "border-2 border-slate-800" : ""} ${isVacant ? "border border-dashed border-warning bg-warning/10" : colors.cardClassName} ${readOnly ? "" : "hover:brightness-95"}`}
                              style={isVacant
                                ? { borderLeft: "3px solid hsl(var(--warning))" }
                                : {
                                    ...colors.cardStyle,
                                    ...(isAdjusted ? { borderColor: "hsl(var(--foreground))" } : {}),
                                    borderLeft: `3px solid ${colors.accent}`,
                                  }}
                            >
                              {compactTimeRange(s.startTime, s.endTime, s.isOvernightEnd)}
                              {s.pairSupport && <PairSupportBadge alone={pairAlone} className="ml-0.5 text-[10px]" />}
                            </button>
                          );
                        })}
                      </td>
                    );
                  })}
                  <td className="px-3 py-1.5 text-right font-semibold text-foreground whitespace-nowrap border-l border-border">
                    {row.totalHours}h
                    <span className="ml-1 font-normal text-muted-foreground">({row.count}건)</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
