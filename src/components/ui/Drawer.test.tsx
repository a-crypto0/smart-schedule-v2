// src/components/ui/Drawer.test.tsx
// @vitest-environment jsdom
// 서랍 패널 껍데기 — 이름 있는 dialog, 열면 서랍으로 포커스, 바탕·×·Esc로 닫고 연 단추로 돌아온다. 저장 중(busy)에는 셋 다 닫지 않는다(A5-041).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Drawer } from "@/components/ui/Drawer";

afterEach(cleanup);

function Page({ busy = false }: { busy?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>가져오기</button>
      {open && (
        <Drawer title="근무 CSV 가져오기" backdropLabel="가져오기 패널 닫기" widthClassName="w-80" onClose={() => setOpen(false)} busy={busy}>
          <div className="flex-1 overflow-y-auto p-4">
            <input aria-label="파일" />
          </div>
          <div className="border-t px-4 py-3">
            <button type="button">등록</button>
          </div>
        </Drawer>
      )}
    </div>
  );
}

function openDrawer() {
  const opener = screen.getByRole("button", { name: "가져오기" });
  opener.focus();
  fireEvent.click(opener);
  return { opener, drawer: screen.getByRole("dialog", { name: "근무 CSV 가져오기" }) };
}

describe("Drawer", () => {
  it("화면을 덮는 dialog로 그리고 열면 서랍으로 포커스가 가며 뒤 화면 스크롤을 막는다", () => {
    render(<Page />);
    const { drawer } = openDrawer();
    expect(drawer.getAttribute("aria-modal")).toBe("true");
    expect(drawer.className).toContain("no-print");
    expect(document.activeElement).toBe(drawer);
    expect(document.body.style.overflow).toBe("hidden");
  });

  it.each([
    ["닫기 단추", () => fireEvent.click(screen.getByRole("button", { name: "닫기" }))],
    ["바탕", () => fireEvent.click(screen.getByRole("button", { name: "가져오기 패널 닫기" }))],
    ["Esc", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
  ])("%s로 닫으면 연 단추로 돌아오고 스크롤 잠금이 풀린다", (_, close) => {
    render(<Page />);
    const { opener } = openDrawer();
    close();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe("");
  });

  it("Tab은 서랍 안을 돈다 — 마지막 칸 다음은 첫 칸(닫기 단추)", () => {
    render(<Page />);
    openDrawer();
    screen.getByRole("button", { name: "등록" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "닫기" }));
  });

  it("저장 중에는 바탕·닫기 단추·Esc로 닫히지 않는다", () => {
    render(<Page busy />);
    openDrawer();
    const close = screen.getByRole("button", { name: "닫기" });
    expect(close).toHaveProperty("disabled", true);
    fireEvent.click(close);
    fireEvent.click(screen.getByRole("button", { name: "가져오기 패널 닫기" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "근무 CSV 가져오기" })).toBeTruthy();
  });
});
