// src/features/calendar/components/MatrixView.test.tsx
// @vitest-environment jsdom
// 표 보기 — 보이는 줄만 그리기(남은 과제 2 — 설계 D7-07). jsdom에는 배치가 없어 처음에는 앞 줄 몇 개만 그리고(칸 크기를 모를 때),
// 스크롤 칸의 높이·위치를 직접 주면 그 범위만 그리는지, 맨 아래로 넘기면 마지막 줄까지 닿는지를 본다. 근무 단추 동작은 그대로다.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatrixView } from "@/features/calendar/components/MatrixView";
import { MATRIX_ROW_BASE_PX } from "@/features/calendar/components/helpers/matrixRowWindow";
import type { Schedule } from "@/types";

const pad = (n: number) => String(n).padStart(3, "0");

/** 대상자 `count`명 × 근무 1건(2026-12-01) — 대상자별 축에서 줄 `count`개. 이름 순서 = 번호 순서. */
function schedulesFor(count: number): Schedule[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `s${pad(i)}`,
    date: "2026-12-01",
    clientId: `c${pad(i)}`,
    clientName: `대상자${pad(i)}`,
    service: "활동지원",
    workerId: `w${pad(i)}`,
    workerName: `인력${pad(i)}`,
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdBy: "u",
    updatedBy: "u",
    createdAt: "",
    updatedAt: "",
  } as Schedule));
}

function renderMatrix(schedules: Schedule[], over: Partial<Parameters<typeof MatrixView>[0]> = {}) {
  localStorage.setItem("calendarMatrixAxis", "client");
  const onScheduleClick = vi.fn();
  const view = render(
    <MatrixView
      year={2026}
      month={12}
      schedules={schedules}
      holidaySet={new Set()}
      readOnly={false}
      isLoading={false}
      onScheduleClick={onScheduleClick}
      {...over}
    />,
  );
  return { ...view, onScheduleClick };
}

/** 그린 사람 줄의 `aria-rowindex`(머리줄 = 1이라 첫 사람 줄은 2). */
const drawnRowIndexes = () =>
  [...document.querySelectorAll("tbody tr[aria-rowindex]")].map((tr) => Number(tr.getAttribute("aria-rowindex")));

/** jsdom 스크롤 칸에 높이와 스크롤 위치를 준다(배치가 없어 0이다). */
function layoutScroller(clientHeight: number) {
  const scroller = screen.getByTestId("matrix-scroll");
  let scrollTop = 0;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => clientHeight });
  Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => scrollTop, set: (value: number) => { scrollTop = value; } });
  return {
    scrollTo(top: number) {
      act(() => {
        scrollTop = top;
        fireEvent.scroll(scroller);
      });
    },
  };
}

afterEach(() => localStorage.clear());

describe("MatrixView 줄 가상화", () => {
  it("칸 크기를 모르면 앞 24줄만 그리고 나머지는 빈 줄의 높이로 채운다", () => {
    renderMatrix(schedulesFor(150));
    const table = screen.getByRole("table");
    expect(table.getAttribute("aria-rowcount")).toBe("151");
    expect(drawnRowIndexes()).toEqual(Array.from({ length: 24 }, (_, i) => i + 2));
    const spacers = table.querySelectorAll('tbody tr[aria-hidden="true"] td');
    expect(spacers).toHaveLength(1);
    expect((spacers[0] as HTMLElement).style.height).toBe(`${126 * MATRIX_ROW_BASE_PX}px`);
  });

  it("줄이 적으면 전부 그리고 빈 줄이 없다", () => {
    renderMatrix(schedulesFor(12));
    expect(drawnRowIndexes()).toHaveLength(12);
    expect(document.querySelectorAll('tbody tr[aria-hidden="true"]')).toHaveLength(0);
  });

  it("스크롤 칸 높이를 알면 보이는 줄과 앞뒤 여유 줄만 그린다", () => {
    renderMatrix(schedulesFor(150));
    const scroller = layoutScroller(10 * MATRIX_ROW_BASE_PX);
    scroller.scrollTo(0);
    // 보이는 10줄 + 아래 여유 8줄
    expect(drawnRowIndexes()).toEqual(Array.from({ length: 18 }, (_, i) => i + 2));

    // 줄 50부터 보이게 넘기면 앞 여유 8줄(42~)부터 뒤 여유 8줄(~67)까지
    scroller.scrollTo(50 * MATRIX_ROW_BASE_PX);
    const drawn = drawnRowIndexes();
    expect(drawn[0]).toBe(42 + 2);
    expect(drawn.at(-1)).toBe(67 + 2);
    const spacers = [...document.querySelectorAll('tbody tr[aria-hidden="true"] td')] as HTMLElement[];
    expect(spacers.map((td) => td.style.height)).toEqual([`${42 * MATRIX_ROW_BASE_PX}px`, `${(150 - 68) * MATRIX_ROW_BASE_PX}px`]);
  });

  it("맨 아래로 넘기면 마지막 줄까지 그린다", () => {
    renderMatrix(schedulesFor(150));
    const scroller = layoutScroller(10 * MATRIX_ROW_BASE_PX);
    scroller.scrollTo(150 * MATRIX_ROW_BASE_PX);
    expect(drawnRowIndexes().at(-1)).toBe(151);
    expect(screen.getByText("대상자149")).toBeTruthy();
    expect(document.querySelectorAll('tbody tr[aria-hidden="true"]')).toHaveLength(1);
  });

  it("줄이 줄어들면 낡은 범위를 줄 수 안으로 줄여 그린다", () => {
    const { rerender, onScheduleClick } = renderMatrix(schedulesFor(150));
    const scroller = layoutScroller(10 * MATRIX_ROW_BASE_PX);
    scroller.scrollTo(140 * MATRIX_ROW_BASE_PX);
    rerender(
      <MatrixView year={2026} month={12} schedules={schedulesFor(5)} holidaySet={new Set()} readOnly={false} isLoading={false} onScheduleClick={onScheduleClick} />,
    );
    expect(drawnRowIndexes()).toEqual([2, 3, 4, 5, 6]);
  });
});

describe("MatrixView 근무 단추", () => {
  it("누르면 그 근무로 편집을 연다", () => {
    const { onScheduleClick } = renderMatrix(schedulesFor(3));
    const row = screen.getByText("대상자001").closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "9-12" }));
    expect(onScheduleClick).toHaveBeenCalledWith(expect.objectContaining({ id: "s001" }));
  });

  it("읽기 전용이면 누를 수 없다", () => {
    const { onScheduleClick } = renderMatrix(schedulesFor(3), { readOnly: true });
    const button = within(screen.getByText("대상자000").closest("tr")!).getByRole("button", { name: "9-12" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onScheduleClick).not.toHaveBeenCalled();
  });
});
