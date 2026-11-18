// @vitest-environment jsdom
// src/components/ui/useDismissable.test.tsx
// "바깥을 누르면 닫기" 한 벌 — 바깥 마우스·바깥 터치로 닫고, 안쪽 누름으로는 닫지 않는다.
// iPhone(iOS Safari)은 누를 수 없는 곳을 탭하면 mousedown을 만들지 않는다 — 바깥 터치를 늘 들어야 닫힌다
// (사용자 결정 2026-11-18). 예전 훅은 `touch` 옵션을 켠 호출부만 터치를 들었다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDismissable } from "@/components/ui/useDismissable";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Popover({ open, onDismiss, escape }: { open: boolean; onDismiss: () => void; escape?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismissable(ref, open, onDismiss, { escape });
  return (
    <div>
      <span data-testid="outside">바깥</span>
      <div ref={ref} data-testid="inside">
        <button type="button">안쪽 단추</button>
      </div>
    </div>
  );
}

describe("useDismissable", () => {
  it("열려 있으면 바깥 mousedown·바깥 touchstart로 닫는다", () => {
    const onDismiss = vi.fn();
    render(<Popover open onDismiss={onDismiss} />);
    fireEvent.mouseDown(screen.getByTestId("outside"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    fireEvent.touchStart(screen.getByTestId("outside"));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it("안쪽 mousedown·touchstart로는 닫지 않는다 — 안의 단추를 누를 수 있다", () => {
    const onDismiss = vi.fn();
    render(<Popover open onDismiss={onDismiss} />);
    const button = screen.getByRole("button", { name: "안쪽 단추" });
    fireEvent.touchStart(button);
    fireEvent.mouseDown(button);
    fireEvent.touchStart(screen.getByTestId("inside"));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("닫혀 있으면 아무것도 듣지 않는다", () => {
    const onDismiss = vi.fn();
    render(<Popover open={false} onDismiss={onDismiss} escape />);
    fireEvent.mouseDown(screen.getByTestId("outside"));
    fireEvent.touchStart(screen.getByTestId("outside"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("Esc는 escape를 켠 곳만 닫는다", () => {
    const off = vi.fn();
    const { unmount } = render(<Popover open onDismiss={off} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(off).not.toHaveBeenCalled();
    unmount();

    const on = vi.fn();
    render(<Popover open onDismiss={on} escape />);
    fireEvent.keyDown(document, { key: "Enter" });
    expect(on).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(on).toHaveBeenCalledTimes(1);
  });

  it("터치는 화면 끌기를 막지 않게(passive) 듣고, 닫히면 듣기를 거둔다", () => {
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const onDismiss = vi.fn();
    const { rerender } = render(<Popover open onDismiss={onDismiss} />);
    expect(add).toHaveBeenCalledWith("touchstart", expect.any(Function), { passive: true });

    rerender(<Popover open={false} onDismiss={onDismiss} />);
    expect(remove).toHaveBeenCalledWith("touchstart", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("mousedown", expect.any(Function));
    fireEvent.touchStart(screen.getByTestId("outside"));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
