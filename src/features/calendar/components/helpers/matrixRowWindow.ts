// src/features/calendar/components/helpers/matrixRowWindow.ts
// 표 보기 줄 가상화의 셈(남은 과제 2 — 설계 D7-07) — 줄마다의 높이로 위치를 쌓고, 보이는 범위에 여유 줄을 더해 그릴 줄만 고른다.
// 그리지 않는 줄은 위·아래 빈 줄(padTop·padBottom) 하나씩으로 높이만 채워 스크롤 막대가 전체 길이를 그대로 보인다.
// 그리는 쪽은 `useMatrixRowWindow`(features/calendar/components/useMatrixRowWindow.ts) — 여기는 DOM 없이 시험하는 순수 셈만 둔다.

/**
 * 근무 1건짜리 줄의 높이(px)와 같은 날 근무가 1건 늘 때 더해지는 높이 — `MatrixTable`의 칸 여백(py-1)·근무 단추(text-xs 한 줄 + py-0.5)·
 * 아래 경계선(1px)·단추 사이 간격(mb-0.5)에서 나온 값이다. 추정일 뿐이고, 그린 줄은 실제로 잰 높이로 바꾼다(`useMatrixRowWindow`).
 */
export const MATRIX_ROW_BASE_PX = 29;
export const MATRIX_ROW_EXTRA_SHIFT_PX = 22;

/** 아직 그려 보지 않은 줄의 높이 추정 — 한 날짜에 가장 많이 겹친 근무 수(`MatrixRow.maxPerDay`)로 정해진다(칸 글자는 줄바꿈하지 않는다). */
export function estimateMatrixRowHeight(maxPerDay: number): number {
  return MATRIX_ROW_BASE_PX + MATRIX_ROW_EXTRA_SHIFT_PX * Math.max(0, maxPerDay - 1);
}

/** 줄 i의 위쪽 위치 = 앞 줄 높이의 합. 길이는 줄 수 + 1이고 마지막 값이 전체 높이다. */
export function rowOffsets(heights: readonly number[]): number[] {
  const offsets = new Array<number>(heights.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < heights.length; i += 1) offsets[i + 1] = offsets[i] + heights[i];
  return offsets;
}

/** 오름차순 `offsets`에서 값이 `y`보다 큰(`orEqual`이면 같거나 큰) 첫 위치 — 없으면 `offsets.length`. */
function firstOffsetAbove(offsets: readonly number[], y: number, orEqual: boolean): number {
  let low = 0;
  let high = offsets.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (offsets[mid] > y || (orEqual && offsets[mid] === y)) high = mid;
    else low = mid + 1;
  }
  return low;
}

export interface RowRange {
  /** 그릴 첫 줄(포함) */
  start: number;
  /** 그릴 마지막 줄 다음(제외) */
  end: number;
}

/**
 * 표 본문 좌표 `[viewTop, viewTop + viewHeight)`에 걸치는 줄과 앞뒤로 `overscan`줄씩 — 빠르게 넘겨도 빈 칸이 덜 보이게 여유를 둔다.
 * 화면이 표 끝을 넘어 있어도(줄이 줄어든 직후) 마지막 줄까지의 범위를 준다.
 */
export function rowRangeAt(offsets: readonly number[], viewTop: number, viewHeight: number, overscan: number): RowRange {
  const rowCount = offsets.length - 1;
  if (rowCount <= 0) return { start: 0, end: 0 };
  const firstVisible = Math.min(rowCount - 1, Math.max(0, firstOffsetAbove(offsets, viewTop, false) - 1));
  const endVisible = Math.min(rowCount, Math.max(firstVisible + 1, firstOffsetAbove(offsets, viewTop + viewHeight, true)));
  return {
    start: Math.max(0, firstVisible - overscan),
    end: Math.min(rowCount, endVisible + overscan),
  };
}

/** 그리지 않는 앞·뒤 줄의 높이 합 — 위·아래 빈 줄의 높이. 범위는 줄 수 안으로 줄여 쓴다(줄이 줄어든 직후의 낡은 범위). */
export function rowRangePadding(offsets: readonly number[], range: RowRange): RowRange & { padTop: number; padBottom: number } {
  const rowCount = offsets.length - 1;
  const end = Math.max(0, Math.min(range.end, rowCount));
  const start = Math.max(0, Math.min(range.start, end));
  return { start, end, padTop: offsets[start], padBottom: offsets[rowCount] - offsets[end] };
}
