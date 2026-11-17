// @vitest-environment jsdom
// src/features/calendar/components/DateActionMenu.test.tsx
// 날짜 칸 메뉴 — 띄워져 있는 동안 바깥 mousedown으로 닫는다. 바깥 터치·Esc는 듣지 않는다(A6-072 묶기 전 동작 고정).
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DateActionMenu } from "@/features/calendar/components/DateActionMenu";

function renderMenu() {
  const onClose = vi.fn();
  const onSelect = vi.fn();
  render(
    <div>
      <span data-testid="outside">바깥</span>
      <DateActionMenu date="2026-11-17" x={10} y={10} onSelect={onSelect} onClose={onClose} />
    </div>,
  );
  return { onClose, onSelect, outside: screen.getByTestId("outside") };
}

describe("DateActionMenu 닫기", () => {
  it("바깥 mousedown이면 onClose를 부르고 안쪽 mousedown이면 부르지 않는다", () => {
    const { onClose, outside } = renderMenu();
    fireEvent.mouseDown(screen.getByText("근무 추가"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(outside);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("바깥 touchstart·Esc로는 닫지 않는다", () => {
    const { onClose, outside } = renderMenu();
    fireEvent.touchStart(outside);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("onClose가 바뀌어도 바깥 클릭은 최신 onClose를 부른다", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      <div>
        <span data-testid="outside2">바깥</span>
        <DateActionMenu date="2026-11-17" x={10} y={10} onSelect={vi.fn()} onClose={first} />
      </div>,
    );
    rerender(
      <div>
        <span data-testid="outside2">바깥</span>
        <DateActionMenu date="2026-11-17" x={10} y={10} onSelect={vi.fn()} onClose={second} />
      </div>,
    );
    fireEvent.mouseDown(screen.getByTestId("outside2"));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
