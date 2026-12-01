// src/components/ui/InfoTip.test.tsx
// @vitest-environment jsdom
// "?" 도움말 두 계열(용어집 항목·자유 문구)의 동작을 고정한다. 둘은 한 컴포넌트지만 모양과 클릭 처리가 다르다
// (묶기 전 HelpTip·InfoTip 각각의 동작을 그대로 옮긴 것이다 — A6-072). 닫는 방법은 같다 — 바깥 클릭·바깥 터치·Esc.
// 예전에는 용어집이 바깥 터치를 듣지 않아 iPhone에서 바깥을 눌러도 닫히지 않았다(사용자 결정 2026-11-18).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InfoTip } from "@/components/ui/InfoTip";

afterEach(cleanup);

function renderTextTip(onParentClick = vi.fn()) {
  render(
    <div onClick={onParentClick}>
      <span data-testid="outside">바깥</span>
      <InfoTip label="가산 도움말" text="가산 설명 문구" />
    </div>,
  );
  return { onParentClick, button: screen.getByRole("button", { name: "가산 도움말" }) };
}

function renderTermTip(onParentClick = vi.fn()) {
  render(
    <div onClick={onParentClick}>
      <span data-testid="outside">바깥</span>
      <InfoTip termKey="이월" className="ml-1" />
    </div>,
  );
  return { onParentClick, button: screen.getByRole("button", { name: "이월 설명" }) };
}

describe("InfoTip — 자유 문구(text)", () => {
  it("누르면 문구가 열리고, 단추 클릭은 부모로 퍼지지 않는다", () => {
    const { onParentClick, button } = renderTextTip();
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole("tooltip").textContent).toBe("가산 설명 문구");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("바깥 mousedown·바깥 touchstart·Esc로 닫히고 안쪽 mousedown·touchstart로는 닫히지 않는다", () => {
    const { button } = renderTextTip();
    const outside = screen.getByTestId("outside");

    fireEvent.click(button);
    fireEvent.mouseDown(button);
    fireEvent.touchStart(screen.getByRole("tooltip"));
    expect(screen.queryByRole("tooltip")).not.toBeNull();
    fireEvent.mouseDown(outside);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.click(button);
    fireEvent.touchStart(outside);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.click(button);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("인쇄에서 빠지고 단추는 작은(20px) 모양 + 열린 동안 강조한다", () => {
    const { button } = renderTextTip();
    expect(button.parentElement!.className).toContain("no-print");
    expect(button.className).toContain("w-5 h-5");
    expect(button.className).not.toContain("bg-primary text-primary-foreground");
    fireEvent.click(button);
    expect(button.className).toContain("bg-primary text-primary-foreground");
    expect(screen.getByRole("tooltip").className).toContain("left-1/2 -translate-x-1/2");
  });

  it("말풍선 안 클릭은 부모로 퍼진다(예전 HelpTip 그대로)", () => {
    const { onParentClick, button } = renderTextTip();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("tooltip"));
    expect(onParentClick).toHaveBeenCalledTimes(1);
  });
});

describe("InfoTip — 용어집(termKey)", () => {
  it("용어 이름과 정의를 보이고, 단추·말풍선 클릭 모두 부모로 퍼지지 않는다", () => {
    const { onParentClick, button } = renderTermTip();
    fireEvent.click(button);
    const bubble = screen.getByRole("tooltip");
    expect(bubble.textContent).toContain("이월");
    expect(button.getAttribute("aria-controls")).toBe(bubble.id);
    fireEvent.click(bubble);
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("바깥 mousedown·바깥 touchstart(iPhone 탭)·Esc로 닫히고, 안쪽 touchstart로는 닫히지 않는다", () => {
    const { button } = renderTermTip();
    const outside = screen.getByTestId("outside");

    fireEvent.click(button);
    fireEvent.touchStart(screen.getByRole("tooltip"));
    fireEvent.touchStart(button);
    expect(screen.queryByRole("tooltip")).not.toBeNull();
    fireEvent.touchStart(outside);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.click(button);
    fireEvent.mouseDown(outside);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.click(button);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("className을 바깥 틀에 붙이고, 단추는 24px 모양이며 인쇄 제외 표시는 없다", () => {
    const { button } = renderTermTip();
    expect(button.parentElement!.className).toContain("ml-1");
    expect(button.parentElement!.className).not.toContain("no-print");
    expect(button.className).toContain("w-6 h-6");
  });

  it("모르는 용어 키면 아무것도 그리지 않는다", () => {
    const { container } = render(<InfoTip termKey="없는-용어" />);
    expect(container.innerHTML).toBe("");
  });
});
