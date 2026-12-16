// src/components/ui/useModalDialog.test.tsx
// @vitest-environment jsdom
// 화면을 덮는 창의 포커스·Tab·Esc·스크롤 잠금 — `Modal`과 직접 그린 창(근무표 열람·비밀번호 재설정)이 같은 훅을 쓴다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Modal } from "@/components/ui/Modal";
import { useModalDialog } from "@/components/ui/useModalDialog";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function tab(shift = false) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", shiftKey: shift });
}

function Page({ autoFocusName = false, children }: { autoFocusName?: boolean; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>창 열기</button>
      <button type="button">바깥 단추</button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="근무 추가">
        <input aria-label="이름" autoFocus={autoFocusName} />
        <button type="button">저장</button>
        {children}
      </Modal>
    </div>
  );
}

function openFrom(name: string) {
  const opener = screen.getByRole("button", { name });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe("Modal 포커스", () => {
  it("열면 창으로 포커스가 가고, 닫으면 연 단추로 돌아온다", () => {
    render(<Page />);
    const opener = openFrom("창 열기");
    const dialog = screen.getByRole("dialog", { name: "근무 추가" });
    expect(document.activeElement).toBe(dialog);
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("안의 칸이 autoFocus면 그 칸을 그대로 두고, 닫을 때는 연 단추로 돌아온다", () => {
    render(<Page autoFocusName />);
    const opener = openFrom("창 열기");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "이름" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("한글 조합 중의 Esc로는 닫지 않는다", () => {
    render(<Page autoFocusName />);
    openFrom("창 열기");
    fireEvent.keyDown(document.activeElement!, { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog", { name: "근무 추가" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Tab은 창 안을 돈다 — 끝에서 처음으로, 처음(또는 창 자체)에서 Shift+Tab은 끝으로", () => {
    render(<Page />);
    openFrom("창 열기");
    const close = screen.getByRole("button", { name: "닫기" });
    const save = screen.getByRole("button", { name: "저장" });
    tab(true);
    expect(document.activeElement).toBe(save);
    tab();
    expect(document.activeElement).toBe(close);
    tab(true);
    expect(document.activeElement).toBe(save);
  });

  it("창 밖으로 나간 포커스에서 Tab을 누르면 창 안으로 돌아온다", () => {
    render(<Page />);
    openFrom("창 열기");
    const outside = screen.getByRole("button", { name: "바깥 단추", hidden: true });
    outside.focus();
    tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "닫기" }));
    outside.focus();
    tab(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "저장" }));
  });

  it("열려 있는 동안 뒤 화면 스크롤을 막고, 닫으면 원래대로 돌린다", () => {
    document.body.style.overflow = "auto";
    render(<Page />);
    openFrom("창 열기");
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(document.body.style.overflow).toBe("auto");
    document.body.style.overflow = "";
  });

  it("창이 열린 채로 화면에서 빠져도(페이지 이동) 스크롤 잠금이 풀린다", () => {
    const view = render(<Page />);
    openFrom("창 열기");
    view.unmount();
    expect(document.body.style.overflow).toBe("");
  });
});

function Dialog({ label, onEscape, children }: { label: string; onEscape?: () => void; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalDialog(ref, true, { onEscape });
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
      <button type="button">{label} 단추</button>
      {children}
    </div>
  );
}

describe("겹친 창", () => {
  it("맨 위 창만 Esc·Tab을 받고, 스크롤 잠금은 마지막 창이 닫힐 때 풀린다", () => {
    const outerEscape = vi.fn();
    function Nested() {
      const [inner, setInner] = useState(true);
      return (
        <Dialog label="바깥 창" onEscape={outerEscape}>
          {inner && <Dialog label="안쪽 창" onEscape={() => setInner(false)} />}
        </Dialog>
      );
    }
    const view = render(<Nested />);
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "안쪽 창" }));
    const innerButton = screen.getByRole("button", { name: "안쪽 창 단추" });
    innerButton.focus();
    tab();
    expect(document.activeElement).toBe(innerButton);
    tab(true);
    expect(document.activeElement).toBe(innerButton);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "안쪽 창" })).toBeNull();
    expect(outerEscape).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe("hidden");
    // 연 것이 없던 안쪽 창(처음부터 열림)이 닫히면 남은 창으로 포커스가 간다.
    expect(screen.getByRole("dialog", { name: "바깥 창" }).contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(outerEscape).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(document.body.style.overflow).toBe("");
  });

  it("안에 누를 것이 없으면 Tab이 창에 머문다", () => {
    function Empty() {
      const ref = useRef<HTMLDivElement>(null);
      useModalDialog(ref, true);
      return <div ref={ref} role="dialog" aria-label="빈 창" tabIndex={-1}>내용</div>;
    }
    render(<Empty />);
    const dialog = screen.getByRole("dialog", { name: "빈 창" });
    tab();
    expect(document.activeElement).toBe(dialog);
  });
});
