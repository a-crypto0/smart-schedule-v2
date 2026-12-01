// src/features/calendar/components/useCalendarSelection.test.tsx
// @vitest-environment jsdom
// 다중 선택은 "무엇이 저장될지"를 결정한다 — 선택이 조용히 남거나 넓어지면 사용자가 의도하지
// 않은 근무가 대량으로 생긴다. 그래서 범위 판정·정리 시점·Ctrl+Enter 억제 조건을 고정한다.
import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useCalendarSelection } from "@/features/calendar/components/useCalendarSelection";

type Hook = ReturnType<typeof useCalendarSelection>;

interface Options {
  year?: number;
  month?: number;
  enabled?: boolean;
  isAnyModalOpen?: boolean;
  onBulkShortcut?: () => void;
}

function renderSelection(options: Options = {}) {
  const captured = { current: null as Hook | null };
  function Probe(props: Options) {
    captured.current = useCalendarSelection({
      year: props.year ?? 2026,
      month: props.month ?? 6,
      enabled: props.enabled ?? true,
      isAnyModalOpen: props.isAnyModalOpen ?? false,
      onBulkShortcut: props.onBulkShortcut ?? (() => {}),
    });
    return null;
  }
  const view = render(<Probe {...options} />);
  const rerender = (next: Options) => view.rerender(<Probe {...{ ...options, ...next }} />);
  return { captured, rerender };
}

const pressCtrlEnter = () => {
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
  });
};

describe("useCalendarSelection — 클릭 판정", () => {
  it("leaves a plain click to the date action menu", () => {
    const { captured } = renderSelection();
    let outcome = "";
    act(() => { outcome = captured.current!.pickDate("2026-06-03", { shiftKey: false }); });

    expect(outcome).toBe("menu");
    expect(captured.current!.selectedDates).toEqual([]);
  });

  it("selects a range on shift+click using the previously clicked date as the anchor", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: false }); });
    act(() => { captured.current!.pickDate("2026-06-06", { shiftKey: true }); });

    expect(captured.current!.selectedDates).toEqual([
      "2026-06-03", "2026-06-04", "2026-06-05", "2026-06-06",
    ]);
  });

  it("selects a single date on shift+click when there is no anchor yet", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    expect(captured.current!.selectedDates).toEqual(["2026-06-03"]);
  });

  it("extends from the original anchor, not from the last shift+click (엑셀과 같다)", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.pickDate("2026-06-01", { shiftKey: true }); });
    act(() => { captured.current!.pickDate("2026-06-05", { shiftKey: true }); });
    // 기준점이 6/1에 그대로 있으므로 6/3을 shift+클릭해도 구간이 줄지 않는다.
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    expect(captured.current!.selectedDates).toEqual([
      "2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05",
    ]);
  });

  it("stitches disjoint stretches in 범위 선택 mode (엑셀의 ctrl+클릭 자리)", () => {
    // 떨어진 구간을 이어 붙이려면 새 기준점이 필요하다. 범위 선택 모드의 평소 클릭이 그 역할을 한다.
    const { captured } = renderSelection();
    act(() => { captured.current!.toggleSelectionMode(); });
    act(() => { captured.current!.pickDate("2026-06-01", { shiftKey: false }); });
    act(() => { captured.current!.pickDate("2026-06-02", { shiftKey: true }); });
    act(() => { captured.current!.pickDate("2026-06-10", { shiftKey: false }); });
    act(() => { captured.current!.pickDate("2026-06-11", { shiftKey: true }); });

    expect(captured.current!.selectedDates).toEqual([
      "2026-06-01", "2026-06-02", "2026-06-10", "2026-06-11",
    ]);
  });

  it("accumulates plain clicks while 범위 선택 is on and toggles a date back off", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.toggleSelectionMode(); });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: false }); });
    act(() => { captured.current!.pickDate("2026-06-05", { shiftKey: false }); });

    expect(captured.current!.selectionMode).toBe(true);
    expect(captured.current!.selectedDates).toEqual(["2026-06-03", "2026-06-05"]);

    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: false }); });
    expect(captured.current!.selectedDates).toEqual(["2026-06-05"]);
  });

  it("exposes the selection as a Set for cell lookups", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    expect(captured.current!.selectedDateSet.has("2026-06-03")).toBe(true);
    expect(captured.current!.selectedDateSet.has("2026-06-04")).toBe(false);
  });
});

describe("useCalendarSelection — 선택을 남기지 않는다", () => {
  it("clears the selection when the month changes", () => {
    // 지난달 날짜가 선택에 남으면 다음 일괄 저장 범위가 조용히 넓어진다.
    const { captured, rerender } = renderSelection();
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });
    expect(captured.current!.selectedDates).toHaveLength(1);

    act(() => { rerender({ month: 7 }); });
    expect(captured.current!.selectedDates).toEqual([]);
  });

  it("clears the selection and the mode when the user loses write access", () => {
    const { captured, rerender } = renderSelection();
    act(() => { captured.current!.toggleSelectionMode(); });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: false }); });

    act(() => { rerender({ enabled: false }); });
    expect(captured.current!.selectedDates).toEqual([]);
    expect(captured.current!.selectionMode).toBe(false);
  });

  it("empties the selection when 범위 선택 is switched off", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.toggleSelectionMode(); });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: false }); });
    act(() => { captured.current!.toggleSelectionMode(); });

    expect(captured.current!.selectionMode).toBe(false);
    expect(captured.current!.selectedDates).toEqual([]);
  });

  it("ignores clicks entirely when selection is not available", () => {
    const { captured } = renderSelection({ enabled: false });
    let outcome = "";
    act(() => { outcome = captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    expect(outcome).toBe("menu");
    expect(captured.current!.selectedDates).toEqual([]);
  });
});

describe("useCalendarSelection — Ctrl+Enter", () => {
  it("opens the bulk panel once dates are selected", () => {
    const onBulkShortcut = vi.fn();
    const { captured } = renderSelection({ onBulkShortcut });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    pressCtrlEnter();
    expect(onBulkShortcut).toHaveBeenCalledTimes(1);
  });

  it("does nothing when no date is selected", () => {
    const onBulkShortcut = vi.fn();
    renderSelection({ onBulkShortcut });

    pressCtrlEnter();
    expect(onBulkShortcut).not.toHaveBeenCalled();
  });

  it("stays quiet while a modal is open", () => {
    const onBulkShortcut = vi.fn();
    const { captured } = renderSelection({ onBulkShortcut, isAnyModalOpen: true });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    pressCtrlEnter();
    expect(onBulkShortcut).not.toHaveBeenCalled();
  });

  it("stays quiet while the focus is in a text input", () => {
    const onBulkShortcut = vi.fn();
    const { captured } = renderSelection({ onBulkShortcut });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    pressCtrlEnter();
    input.remove();

    expect(onBulkShortcut).not.toHaveBeenCalled();
  });

  it("ignores Ctrl+Shift+Enter so it never collides with other shortcuts", () => {
    const onBulkShortcut = vi.fn();
    const { captured } = renderSelection({ onBulkShortcut });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, shiftKey: true }));
    });
    expect(onBulkShortcut).not.toHaveBeenCalled();
  });

  it("still fires with ⌘Enter on macOS", () => {
    const onBulkShortcut = vi.fn();
    const { captured } = renderSelection({ onBulkShortcut });
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true }));
    });
    expect(onBulkShortcut).toHaveBeenCalledTimes(1);
  });
});

describe("useCalendarSelection — 근무 카드 선택", () => {
  it("opens the editor on a plain card click", () => {
    const { captured } = renderSelection();
    let outcome = "";
    act(() => { outcome = captured.current!.pickSchedule("s1", { shiftKey: false, metaKey: false }); });

    expect(outcome).toBe("edit");
    expect(captured.current!.selectedScheduleIds).toEqual([]);
  });

  it("picks one schedule out of a day on shift+click", () => {
    // 이 기능의 목적 — 하루에 3건이 있어도 그중 1건만 고른다.
    const { captured } = renderSelection();
    act(() => { captured.current!.pickSchedule("s2", { shiftKey: true, metaKey: false }); });

    expect(captured.current!.selectedScheduleIds).toEqual(["s2"]);
    expect(captured.current!.selectedScheduleIdSet.has("s2")).toBe(true);
    expect(captured.current!.selectedScheduleIdSet.has("s1")).toBe(false);
  });

  it("also picks on ctrl/⌘+click", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.pickSchedule("s1", { shiftKey: false, metaKey: true }); });

    expect(captured.current!.selectedScheduleIds).toEqual(["s1"]);
  });

  it("toggles a picked schedule back off", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.pickSchedule("s1", { shiftKey: true, metaKey: false }); });
    act(() => { captured.current!.pickSchedule("s2", { shiftKey: true, metaKey: false }); });
    act(() => { captured.current!.pickSchedule("s1", { shiftKey: true, metaKey: false }); });

    expect(captured.current!.selectedScheduleIds).toEqual(["s2"]);
  });

  it("picks with a plain click while 범위 선택 is on", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.toggleSelectionMode(); });
    let outcome = "";
    act(() => { outcome = captured.current!.pickSchedule("s1", { shiftKey: false, metaKey: false }); });

    expect(outcome).toBe("selected");
    expect(captured.current!.selectedScheduleIds).toEqual(["s1"]);
  });

  it("always opens the editor when no modifiers are passed (아젠다·표 뷰)", () => {
    // 선택을 지원하지 않는 뷰는 modifiers 없이 호출한다 — 그쪽 클릭은 늘 편집이어야 한다.
    const { captured } = renderSelection();
    act(() => { captured.current!.toggleSelectionMode(); });
    let outcome = "";
    act(() => { outcome = captured.current!.pickSchedule("s1"); });

    expect(outcome).toBe("edit");
    expect(captured.current!.selectedScheduleIds).toEqual([]);
  });

  it("counts a picked schedule as a selection for Ctrl+Enter", () => {
    const onBulkShortcut = vi.fn();
    const { captured } = renderSelection({ onBulkShortcut });
    act(() => { captured.current!.pickSchedule("s1", { shiftKey: true, metaKey: false }); });

    expect(captured.current!.hasSelection).toBe(true);
    pressCtrlEnter();
    expect(onBulkShortcut).toHaveBeenCalledTimes(1);
  });

  it("clears picked schedules on 선택 해제, month change, and permission loss", () => {
    const { captured, rerender } = renderSelection();
    act(() => { captured.current!.pickSchedule("s1", { shiftKey: true, metaKey: false }); });
    act(() => { captured.current!.clearSelection(); });
    expect(captured.current!.selectedScheduleIds).toEqual([]);

    act(() => { captured.current!.pickSchedule("s2", { shiftKey: true, metaKey: false }); });
    act(() => { rerender({ month: 7 }); });
    expect(captured.current!.selectedScheduleIds).toEqual([]);

    act(() => { captured.current!.pickSchedule("s3", { shiftKey: true, metaKey: false }); });
    act(() => { rerender({ month: 7, enabled: false }); });
    expect(captured.current!.selectedScheduleIds).toEqual([]);
  });

  it("keeps date and schedule selections independent", () => {
    const { captured } = renderSelection();
    act(() => { captured.current!.pickDate("2026-06-03", { shiftKey: true }); });
    act(() => { captured.current!.pickSchedule("s1", { shiftKey: true, metaKey: false }); });

    expect(captured.current!.selectedDates).toEqual(["2026-06-03"]);
    expect(captured.current!.selectedScheduleIds).toEqual(["s1"]);
  });
});
