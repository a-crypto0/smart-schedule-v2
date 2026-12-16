// src/features/calendar/components/MatrixTable.tsx
// 표 보기의 표 — 행=사람, 열=날짜. 스크롤 칸 하나가 가로·세로를 함께 넘기고, 날짜 머리줄(위)과 이름 칸(왼쪽)은 sticky로 고정한다.
// 바깥 칸(CalendarViews의 표 자리)은 넘기지 않는다 — 바깥이 넘기면 고정 머리줄이 함께 밀려 올라가고 보이는 범위도 셀 수 없다.
// 보이는 줄과 앞뒤 여유 줄만 그린다(`useMatrixRowWindow`) — 그리지 않는 줄은 위·아래 빈 줄이 높이만 채운다.
// 경계선은 칸마다 둔다(border-separate) — border-collapse면 줄의 잰 높이가 실제로 차지하는 높이와 어긋나 넘길 때 화면이 흔들리고
// sticky 칸의 경계선도 따라오지 않는다.
"use client";
import { memo, useMemo } from "react";
import { compactTimeRange, matrixColumnText, type MatrixAxis, type MatrixRow } from "@/features/calendar/components/helpers/matrix";
import { resolveScheduleCardColors, type WorkerColor } from "@/features/calendar/components/helpers/workerColors";
import { PairSupportBadge, pairSupportTitle } from "@/features/calendar/components/cards/PairSupportBadge";
import { rowHeightKey, useMatrixRowWindow } from "@/features/calendar/components/useMatrixRowWindow";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

export interface MatrixDay {
  date: string;
  dayNumber: number;
  label: string;
  colorClass: string;
}

interface CellProps {
  readOnly: boolean;
  workerColors?: Map<string, WorkerColor>;
  adjustedScheduleIds?: Set<string>;
  lonePairScheduleIds?: Set<string>;
  onScheduleClick: (s: Schedule) => void;
}

interface Props extends CellProps {
  axis: MatrixAxis;
  rows: readonly MatrixRow[];
  days: readonly MatrixDay[];
}

function MatrixShiftButton({ schedule: s, readOnly, workerColors, adjustedScheduleIds, lonePairScheduleIds, onScheduleClick }: CellProps & { schedule: Schedule }) {
  const isVacant = isVacantWorkerId(s.workerId);
  const colors = resolveScheduleCardColors(s.service, s.workerId, workerColors);
  const isAdjusted = adjustedScheduleIds?.has(s.id) ?? false;
  const pairAlone = lonePairScheduleIds?.has(s.id) ?? false;
  return (
    <button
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
}

/** 한 사람의 한 달 — 넘길 때 범위에 남은 줄은 다시 그리지 않는다. */
const MatrixRowView = memo(function MatrixRowView({ row, rowIndex, days, ...cell }: CellProps & { row: MatrixRow; rowIndex: number; days: readonly MatrixDay[] }) {
  return (
    <tr className="bg-card" aria-rowindex={rowIndex} data-row-height-key={rowHeightKey(row)} data-max-per-day={row.maxPerDay}>
      <td className="sticky left-0 z-10 bg-card px-3 py-1.5 font-medium text-foreground whitespace-nowrap border-b border-r border-border">
        {row.name}
      </td>
      {days.map((d) => (
        <td key={d.date} className="px-0.5 py-1 align-top text-center border-b border-border">
          {row.cells.get(d.date)?.map((s) => <MatrixShiftButton key={s.id} schedule={s} {...cell} />)}
        </td>
      ))}
      <td className="px-3 py-1.5 text-right font-semibold text-foreground whitespace-nowrap border-b border-l border-border">
        {row.totalHours}h
        <span className="ml-1 font-normal text-muted-foreground">({row.count}건)</span>
      </td>
    </tr>
  );
});

/** 그리지 않는 줄의 높이만 채우는 빈 줄 — 화면 읽기 프로그램에는 숨긴다(줄 번호는 `aria-rowindex`로 알린다). */
function SpacerRow({ height, columns }: { height: number; columns: number }) {
  if (height <= 0) return null;
  return (
    <tr aria-hidden="true">
      <td colSpan={columns} className="p-0" style={{ height }} />
    </tr>
  );
}

/**
 * 머리칸 최소 너비 — 모든 줄의 가장 긴 칸으로 정해 그린 줄이 바뀌어도 열이 옆으로 흔들리지 않게 한다(`matrixColumnText`).
 * 시간은 숫자 위주라 `ch`(숫자 0의 너비)로 넉넉히, 이름은 한글이라 `em`으로 센다. 더하는 값은 칸·단추 여백, 단추 왼쪽 띠, 2인 표시(≈2.5rem)다.
 */
function columnMinWidths(rows: readonly MatrixRow[], days: readonly MatrixDay[]) {
  const text = matrixColumnText(rows, days.map((d) => d.date));
  return {
    name: `max(7rem, calc(${text.name}em + 1.75rem))`,
    days: text.days.map((d) => `max(3.5rem, calc(${d.chars}ch + ${d.badge ? "3.75rem" : "1.25rem"}))`),
    total: `max(4.5rem, calc(${text.total}ch + 1em + 2.25rem))`,
  };
}

export function MatrixTable({ axis, rows, days, ...cell }: Props) {
  const { scrollRef, headRef, bodyRef, start, end, padTop, padBottom } = useMatrixRowWindow(rows);
  const widths = useMemo(() => columnMinWidths(rows, days), [rows, days]);
  const columns = days.length + 2;
  return (
    <div ref={scrollRef} data-testid="matrix-scroll" className="min-h-0 overflow-auto border border-border rounded-lg custom-scrollbar">
      <table className="text-xs border-separate border-spacing-0" aria-rowcount={rows.length + 1}>
        <thead ref={headRef}>
          <tr aria-rowindex={1}>
            <th style={{ minWidth: widths.name }} className="sticky left-0 top-0 z-30 bg-muted px-3 py-2 text-left font-medium text-muted-foreground border-b border-r border-border">
              {axis === "worker" ? "지원인력" : "대상자"}
            </th>
            {days.map((d, index) => (
              <th key={d.date} style={{ minWidth: widths.days[index] }} className={`sticky top-0 z-20 bg-muted px-1 py-1.5 font-medium text-center border-b border-border ${d.colorClass}`}>
                <div className="leading-tight">{d.dayNumber}</div>
                <div className="leading-tight font-normal">{d.label}</div>
              </th>
            ))}
            <th style={{ minWidth: widths.total }} className="sticky top-0 z-20 bg-muted px-3 py-2 text-right font-medium text-muted-foreground border-b border-l border-border">합계</th>
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          <SpacerRow height={padTop} columns={columns} />
          {rows.slice(start, end).map((row, i) => (
            <MatrixRowView key={row.key} row={row} rowIndex={start + i + 2} days={days} {...cell} />
          ))}
          <SpacerRow height={padBottom} columns={columns} />
        </tbody>
      </table>
    </div>
  );
}
