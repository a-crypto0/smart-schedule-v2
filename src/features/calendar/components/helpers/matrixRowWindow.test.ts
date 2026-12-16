// src/features/calendar/components/helpers/matrixRowWindow.test.ts
import { describe, expect, it } from "vitest";
import {
  MATRIX_ROW_BASE_PX,
  MATRIX_ROW_EXTRA_SHIFT_PX,
  estimateMatrixRowHeight,
  rowOffsets,
  rowRangeAt,
  rowRangePadding,
} from "@/features/calendar/components/helpers/matrixRowWindow";

describe("estimateMatrixRowHeight", () => {
  it("grows by one shift button per extra shift on the busiest day", () => {
    expect(estimateMatrixRowHeight(1)).toBe(MATRIX_ROW_BASE_PX);
    expect(estimateMatrixRowHeight(3)).toBe(MATRIX_ROW_BASE_PX + 2 * MATRIX_ROW_EXTRA_SHIFT_PX);
    expect(estimateMatrixRowHeight(0)).toBe(MATRIX_ROW_BASE_PX);
  });
});

describe("rowOffsets", () => {
  it("stacks heights and ends with the total height", () => {
    expect(rowOffsets([10, 20, 30])).toEqual([0, 10, 30, 60]);
    expect(rowOffsets([])).toEqual([0]);
  });
});

describe("rowRangeAt", () => {
  const offsets = rowOffsets(Array.from({ length: 100 }, () => 10)); // 100줄 × 10px

  it("covers the rows in view plus overscan on each side", () => {
    // 본문 205~305px → 줄 20(200~210)부터 30(300~310)까지 보인다
    expect(rowRangeAt(offsets, 205, 100, 0)).toEqual({ start: 20, end: 31 });
    expect(rowRangeAt(offsets, 205, 100, 5)).toEqual({ start: 15, end: 36 });
  });

  it("does not include a row that starts exactly at the bottom edge", () => {
    // 200~300px → 줄 20~29, 줄 30은 300px에서 시작해 보이지 않는다
    expect(rowRangeAt(offsets, 200, 100, 0)).toEqual({ start: 20, end: 30 });
  });

  it("clamps at the top and bottom of the table", () => {
    expect(rowRangeAt(offsets, 0, 50, 8)).toEqual({ start: 0, end: 13 });
    expect(rowRangeAt(offsets, 980, 100, 8)).toEqual({ start: 90, end: 100 });
  });

  it("keeps the last rows when the view is past the end (rows just shrank)", () => {
    expect(rowRangeAt(offsets, 5_000, 100, 2)).toEqual({ start: 97, end: 100 });
  });

  it("handles rows of different heights", () => {
    const mixed = rowOffsets([29, 51, 29, 73, 29]); // 0, 29, 80, 109, 182, 211
    expect(rowRangeAt(mixed, 85, 30, 0)).toEqual({ start: 2, end: 4 });
  });

  it("returns an empty range for an empty table", () => {
    expect(rowRangeAt([0], 0, 500, 8)).toEqual({ start: 0, end: 0 });
  });
});

describe("rowRangePadding", () => {
  const offsets = rowOffsets([10, 20, 30, 40]); // 0, 10, 30, 60, 100

  it("fills the rows not drawn above and below", () => {
    expect(rowRangePadding(offsets, { start: 1, end: 3 })).toEqual({ start: 1, end: 3, padTop: 10, padBottom: 40 });
    expect(rowRangePadding(offsets, { start: 0, end: 4 })).toEqual({ start: 0, end: 4, padTop: 0, padBottom: 0 });
  });

  it("clamps a stale range to the current row count", () => {
    expect(rowRangePadding(offsets, { start: 0, end: 40 })).toEqual({ start: 0, end: 4, padTop: 0, padBottom: 0 });
    expect(rowRangePadding(offsets, { start: 30, end: 40 })).toEqual({ start: 4, end: 4, padTop: 100, padBottom: 0 });
  });
});
