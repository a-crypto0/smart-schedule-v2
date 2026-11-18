// @vitest-environment jsdom
// src/features/calendar/components/DateActionMenu.test.tsx
// 날짜 칸 메뉴 — 띄워져 있는 동안 바깥 mousedown·바깥 터치로 닫는다(iPhone 바깥 탭 — 사용자 결정 2026-11-18,
// 예전에는 터치를 듣지 않았다). Esc는 듣지 않는다(A6-072 묶기 전 동작 그대로).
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

  it("바깥 touchstart(iPhone 탭)면 onClose를 부른다", () => {
    const { onClose, outside } = renderMenu();
    fireEvent.touchStart(outside);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("안쪽 touchstart로는 닫지 않고, 항목을 탭하면 그대로 고른다", () => {
    const { onClose, onSelect } = renderMenu();
    const item = screen.getByText("할 일 추가");
    fireEvent.touchStart(item);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(item);
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalledWith("todo");
  });

  it("문서 Esc로는 닫지 않는다", () => {
    const { onClose } = renderMenu();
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
