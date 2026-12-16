// src/features/calendar/components/CalendarCommandMenus.test.tsx
// @vitest-environment jsdom
// 근무표 상단 메뉴의 항목은 메뉴와 함께 사라진다 — 포커스를 메뉴 단추로 돌려보내야, 그 항목이 연 서랍을 닫을 때도 그 단추로 돌아온다(A5-041).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawer } from "@/components/ui/Drawer";

vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

import { CommandMenu } from "@/features/calendar/components/CalendarCommandMenus";

afterEach(cleanup);

function Bar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-haspopup="menu" onClick={() => setMenuOpen((open) => !open)}>이달 채우기</button>
      {menuOpen && (
        <CommandMenu label="이달 채우기" align="left" width="w-60" onClose={() => setMenuOpen(false)}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setDrawerOpen(true);
            }}
          >
            지난달 복사
          </button>
        </CommandMenu>
      )}
      {drawerOpen && (
        <Drawer title="지난달 복사" backdropLabel="지난달 복사 패널 닫기" widthClassName="w-80" onClose={() => setDrawerOpen(false)}>
          <div className="flex-1" />
        </Drawer>
      )}
    </div>
  );
}

function openMenu() {
  const trigger = screen.getByRole("button", { name: "이달 채우기" });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

describe("CommandMenu 포커스", () => {
  it("항목으로 연 서랍을 닫으면 메뉴 단추로 돌아온다", () => {
    render(<Bar />);
    const trigger = openMenu();
    const item = screen.getByRole("menuitem", { name: "지난달 복사" });
    item.focus();
    fireEvent.click(item);
    const drawer = screen.getByRole("dialog", { name: "지난달 복사" });
    expect(document.activeElement).toBe(drawer);
    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("바깥을 눌러 메뉴를 닫아도 메뉴 단추로 돌아온다", () => {
    render(<Bar />);
    const trigger = openMenu();
    const outside = screen.getByRole("button", { name: "이달 채우기 닫기" });
    outside.focus();
    fireEvent.click(outside);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
