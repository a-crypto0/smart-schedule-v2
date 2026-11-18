// @vitest-environment jsdom
// src/components/ui/FontSizeMenu.test.tsx
// 모바일 머리줄의 글자 크기 메뉴 — 바깥 클릭·바깥 터치·Esc로 닫힌다(A6-072). 안쪽 터치로는 닫히지 않고 안의 단추가 눌린다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FontSizeMenu } from "@/components/ui/FontSizeMenu";

afterEach(cleanup);

function renderMenu() {
  render(
    <div>
      <span data-testid="outside">바깥</span>
      <FontSizeMenu />
    </div>,
  );
  return {
    button: screen.getByRole("button", { name: "화면 글자 크기 설정" }),
    outside: screen.getByTestId("outside"),
    dialog: () => screen.queryByRole("dialog", { name: "화면 글자 크기" }),
  };
}

describe("FontSizeMenu 닫기", () => {
  it("바깥 mousedown으로 닫히고 안쪽 mousedown으로는 닫히지 않는다", () => {
    const { button, outside, dialog } = renderMenu();
    fireEvent.click(button);
    fireEvent.mouseDown(dialog()!);
    expect(dialog()).not.toBeNull();
    fireEvent.mouseDown(outside);
    expect(dialog()).toBeNull();
  });

  it("바깥 touchstart와 Esc로도 닫힌다", () => {
    const { button, outside, dialog } = renderMenu();
    fireEvent.click(button);
    fireEvent.touchStart(outside);
    expect(dialog()).toBeNull();

    fireEvent.click(button);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(dialog()).toBeNull();
  });

  it("안쪽 touchstart로는 닫히지 않고 안의 글자 크기 단추가 그대로 눌린다(iPhone 탭)", () => {
    const { button, dialog } = renderMenu();
    fireEvent.click(button);
    const large = screen.getByRole("button", { name: /^가\s?크게$/ });
    fireEvent.touchStart(large);
    fireEvent.mouseDown(large);
    fireEvent.click(large);
    expect(dialog()).not.toBeNull();
    expect(large.getAttribute("aria-pressed")).toBe("true");
    delete document.documentElement.dataset.fontScale;
    localStorage.clear();
  });

  it("닫혀 있을 때는 바깥 클릭이 아무것도 바꾸지 않는다", () => {
    const { button, outside, dialog } = renderMenu();
    fireEvent.mouseDown(outside);
    expect(dialog()).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });
});
