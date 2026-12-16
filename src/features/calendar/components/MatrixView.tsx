// src/features/calendar/components/MatrixView.tsx
// 매트릭스(표) 뷰 — 행=사람(지원인력/대상자), 열=날짜. 엑셀 근무표와 같은 배치.
// 보기 축(지원인력별·대상자별)과 빈 상태만 여기서, 표 자체(고정 머리줄·이름 칸, 보이는 줄만 그리기)는 `MatrixTable`. 셀의 근무를 누르면 편집 모달이 열린다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { buildScheduleMatrix, type MatrixAxis } from "@/features/calendar/components/helpers/matrix";
import type { WorkerColor } from "@/features/calendar/components/helpers/workerColors";
import { MatrixTable, type MatrixDay } from "@/features/calendar/components/MatrixTable";
import type { Schedule } from "@/types";
import { WEEKDAY_LABELS } from "@/constants";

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
    (): MatrixDay[] =>
      matrix.dates.map((date) => {
        const dow = new Date(`${date}T00:00:00`).getDay();
        const isHoliday = holidaySet.has(date);
        return {
          date,
          dayNumber: Number(date.slice(-2)),
          label: WEEKDAY_LABELS[dow],
          colorClass: isHoliday || dow === 0 ? "text-red-500" : dow === 6 ? "text-blue-500" : "text-muted-foreground",
        };
      }),
    [matrix.dates, holidaySet],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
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
        <MatrixTable
          axis={axis}
          rows={matrix.rows}
          days={dayMeta}
          readOnly={readOnly}
          workerColors={workerColors}
          adjustedScheduleIds={adjustedScheduleIds}
          lonePairScheduleIds={lonePairScheduleIds}
          onScheduleClick={onScheduleClick}
        />
      )}
    </div>
  );
}
