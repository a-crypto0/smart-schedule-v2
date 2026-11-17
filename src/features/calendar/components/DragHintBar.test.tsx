// @vitest-environment jsdom
// src/features/calendar/components/DragHintBar.test.tsx
// 끌어 옮기기 안내 — 데스크톱(md 이상)에서만 보이는 띠라 휴대폰 조작을 말하지 않는다(A5-055).
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DragHintBar } from "@/features/calendar/components/DragHintBar";

describe("DragHintBar", () => {
  it("데스크톱 전용 띠이고 휴대폰 조작은 안내하지 않는다", () => {
    const onDismiss = vi.fn();
    const { container } = render(<DragHintBar onDismiss={onDismiss} />);
    const bar = container.firstElementChild!;
    expect(bar.className).toContain("hidden md:flex");
    expect(bar.textContent).toContain("근무 카드를 다른 날짜로 끌어 옮길 수 있어요.");
    expect(bar.textContent).toContain("‘끌어서’에서 ‘복사’");
    expect(bar.textContent).not.toMatch(/휴대폰|길게 누른/);
    fireEvent.click(screen.getByRole("button", { name: "안내 닫기" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
