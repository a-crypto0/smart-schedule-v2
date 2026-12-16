// src/features/calendar/components/useMatrixRowWindow.ts
// 표 보기 줄 가상화(남은 과제 2 — 설계 D7-07) — 스크롤 칸에 보이는 줄과 앞뒤 여유 줄만 그린다. 대상자를 다 고르면 120~150줄 × 31칸에
// 근무 단추 ≈6,200개라 전부 그리면 첫 그리기가 0.5초를 넘었다(측정 `npm run measure:matrix-render`). 셈은 `helpers/matrixRowWindow.ts`.
// 그린 줄의 실제 높이를 재어 추정을 바꾸고(같은 '하루 최대 근무 수'의 안 그린 줄에도 그 값을 쓴다), 스크롤·칸 크기 변화마다 범위를 다시 고른다.
// 칸 크기를 모르는 동안(첫 그리기 전·jsdom·숨김)은 앞 `INITIAL_ROWS`줄을 그린다.
"use client";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MatrixRow } from "@/features/calendar/components/helpers/matrix";
import {
  estimateMatrixRowHeight,
  rowOffsets,
  rowRangeAt,
  rowRangePadding,
  type RowRange,
} from "@/features/calendar/components/helpers/matrixRowWindow";

/** 보이는 줄 앞뒤로 더 그리는 줄 수 — 빠르게 넘겨도 빈 칸이 덜 보인다. */
const OVERSCAN_ROWS = 8;
/**
 * 칸 크기를 모를 때 그리는 줄 수 — 노트북 화면 한 장쯤. 첫 그리기 뒤 화면에 보이기 전에(layout effect) 실제 범위로 늘리거나 줄이므로
 * 크게 잡으면 곧 지울 줄을 그리는 일만 는다.
 */
const INITIAL_ROWS = 24;

interface MeasuredHeights {
  /** `rowHeightKey(row)` → 잰 높이(px) */
  byRow: ReadonlyMap<string, number>;
  /** 하루 최대 근무 수 → 가장 최근에 잰 높이 — 아직 안 그린 줄의 추정 */
  byMaxPerDay: ReadonlyMap<number, number>;
}

/** 달·필터가 바뀌어 같은 사람 줄의 하루 최대 근무 수가 달라지면 예전에 잰 높이를 쓰지 않는다. */
export function rowHeightKey(row: Pick<MatrixRow, "key" | "maxPerDay">): string {
  return `${row.key}|${row.maxPerDay}`;
}

export function useMatrixRowWindow(rows: readonly MatrixRow[]) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const [heights, setHeights] = useState<MeasuredHeights>(() => ({ byRow: new Map(), byMaxPerDay: new Map() }));
  const [range, setRange] = useState<RowRange | null>(null);

  const offsets = useMemo(
    () => rowOffsets(rows.map((row) =>
      heights.byRow.get(rowHeightKey(row)) ?? heights.byMaxPerDay.get(row.maxPerDay) ?? estimateMatrixRowHeight(row.maxPerDay))),
    [rows, heights],
  );

  const updateRange = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller || scroller.clientHeight <= 0) return;
    // 머리줄은 sticky라 본문 0px은 스크롤 칸의 머리줄 높이에서 시작한다
    const headHeight = headRef.current?.getBoundingClientRect().height ?? 0;
    const next = rowRangeAt(offsets, Math.max(0, scroller.scrollTop - headHeight), scroller.clientHeight, OVERSCAN_ROWS);
    setRange((prev) => (prev && prev.start === next.start && prev.end === next.end ? prev : next));
  }, [offsets]);

  const drawn = rowRangePadding(offsets, range ?? { start: 0, end: INITIAL_ROWS });

  // 그린 줄을 잰다 — 그린 줄(줄·범위)이나 잰 높이가 바뀐 뒤마다. 바뀐 높이가 있을 때만 상태를 바꿔 다음 그리기에서 멈춘다.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    let next: { byRow: Map<string, number>; byMaxPerDay: Map<number, number> } | null = null;
    for (const tr of Array.from(body.querySelectorAll<HTMLTableRowElement>("tr[data-row-height-key]"))) {
      const height = tr.getBoundingClientRect().height;
      if (!(height > 0)) continue; // 레이아웃 없음(jsdom·숨김)
      const key = tr.dataset.rowHeightKey ?? "";
      if (Math.abs((heights.byRow.get(key) ?? -1) - height) < 0.5) continue;
      next ??= { byRow: new Map(heights.byRow), byMaxPerDay: new Map(heights.byMaxPerDay) };
      next.byRow.set(key, height);
      next.byMaxPerDay.set(Number(tr.dataset.maxPerDay), height);
    }
    if (next) setHeights(next);
  }, [heights, rows, drawn.start, drawn.end]);

  // 위치가 바뀌면(줄·잰 높이) 바로 다시 고르고, 스크롤·칸 크기 변화를 듣는다. 스크롤 이벤트는 브라우저가 그리기 한 번에 한 번만 보낸다.
  useLayoutEffect(() => {
    updateRange();
    const scroller = scrollRef.current;
    if (!scroller) return;
    scroller.addEventListener("scroll", updateRange, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateRange);
    resize?.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", updateRange);
      resize?.disconnect();
    };
  }, [updateRange]);

  return { scrollRef, headRef, bodyRef, ...drawn };
}
