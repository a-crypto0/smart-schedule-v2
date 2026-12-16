// src/components/ui/useDiscardConfirm.test.tsx
// @vitest-environment jsdom
// 입력 중 닫기 확인(A6-046) — 창·서랍 안에서 입력을 바꾼 뒤 바탕 누름·Esc로 닫으면 먼저 묻고, 닫기 단추(×)는 묻지 않는다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawer } from "@/components/ui/Drawer";
import { Modal } from "@/components/ui/Modal";
import { DISCARD_INPUT_MESSAGE } from "@/components/ui/useDiscardConfirm";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function answer(ok: boolean) {
  return vi.spyOn(window, "confirm").mockReturnValue(ok);
}

function ModalPage({ dirty, filled = "" }: { dirty?: boolean; filled?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>창 열기</button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="할 일 추가" dirty={dirty}>
        <input aria-label="내용" defaultValue={filled} />
        <input type="checkbox" aria-label="지원인력에게도 보이기" />
      </Modal>
    </div>
  );
}

function openModal() {
  fireEvent.click(screen.getByRole("button", { name: "창 열기" }));
  return screen.getByRole("dialog", { name: "할 일 추가" });
}

/** Modal의 바탕은 창 바로 앞의 형제다(이름 없는 어두운 칸). */
function clickModalBackdrop() {
  const backdrop = screen.getByRole("dialog").previousElementSibling;
  if (!backdrop) throw new Error("바탕이 없다");
  fireEvent.click(backdrop);
}

function typeInto(name: string, value: string) {
  fireEvent.input(screen.getByRole("textbox", { name }), { target: { value } });
}

describe("Modal — 입력 중 닫기 확인", () => {
  it("입력을 바꾸지 않았으면 바탕·Esc로 묻지 않고 닫는다 — 화면이 미리 채운 값은 바꾼 것이 아니다", () => {
    const confirm = answer(false);
    render(<ModalPage filled="이미 적힌 내용" />);
    openModal();
    clickModalBackdrop();
    expect(screen.queryByRole("dialog")).toBeNull();
    openModal();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([
    ["바탕", clickModalBackdrop],
    ["Esc", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
  ])("입력한 뒤 %s로 닫으려 하면 묻고, '취소'면 입력을 그대로 둔다", (_, dismiss) => {
    const confirm = answer(false);
    render(<ModalPage />);
    openModal();
    typeInto("내용", "주간보호 상담");
    dismiss();
    expect(confirm).toHaveBeenCalledWith(DISCARD_INPUT_MESSAGE);
    expect(screen.getByRole("dialog", { name: "할 일 추가" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "내용" })).toHaveProperty("value", "주간보호 상담");
  });

  it("'확인'을 누르면 닫고, 다시 열면 처음부터 센다", () => {
    const confirm = answer(true);
    render(<ModalPage />);
    openModal();
    fireEvent.click(screen.getByRole("checkbox", { name: "지원인력에게도 보이기" }));
    clickModalBackdrop();
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();

    openModal();
    clickModalBackdrop();
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("닫기 단추(×)는 입력이 있어도 묻지 않는다", () => {
    const confirm = answer(false);
    render(<ModalPage />);
    openModal();
    typeInto("내용", "메모");
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("dirty={false}(확인 창의 체크 칸)면 바꿔도 묻지 않는다", () => {
    const confirm = answer(false);
    render(<ModalPage dirty={false} />);
    openModal();
    fireEvent.click(screen.getByRole("checkbox", { name: "지원인력에게도 보이기" }));
    clickModalBackdrop();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });
});

function DrawerPage({ busy = false, dirty }: { busy?: boolean; dirty?: boolean }) {
  const [open, setOpen] = useState(true);
  if (!open) return <p>닫힘</p>;
  return (
    <Drawer title="일괄 작성" backdropLabel="일괄 작업 패널 닫기" widthClassName="w-80" onClose={() => setOpen(false)} busy={busy} dirty={dirty}>
      <div className="flex-1 p-4">
        <input aria-label="메모" />
        <button type="button" onClick={() => setOpen(false)}>취소</button>
      </div>
    </Drawer>
  );
}

const clickDrawerBackdrop = () => fireEvent.click(screen.getByRole("button", { name: "일괄 작업 패널 닫기" }));

describe("Drawer — 입력 중 닫기 확인", () => {
  it("입력한 뒤 바탕·Esc는 묻고, 닫기 단추·취소는 묻지 않는다", () => {
    const confirm = answer(false);
    const { unmount } = render(<DrawerPage />);
    typeInto("메모", "오전만");
    clickDrawerBackdrop();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", { name: "일괄 작성" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.getByText("닫힘")).toBeTruthy();
    unmount();

    render(<DrawerPage />);
    typeInto("메모", "오전만");
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.getByText("닫힘")).toBeTruthy();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("저장 중에는 묻지도 닫지도 않는다", () => {
    const confirm = answer(true);
    render(<DrawerPage busy />);
    typeInto("메모", "오전만");
    clickDrawerBackdrop();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "일괄 작성" })).toBeTruthy();
  });

  it("dirty를 넘기면 입력 이벤트 대신 그 값을 쓴다", () => {
    const confirm = answer(false);
    const { unmount } = render(<DrawerPage dirty />);
    clickDrawerBackdrop();
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog", { name: "일괄 작성" })).toBeTruthy();
    unmount();

    render(<DrawerPage dirty={false} />);
    typeInto("메모", "만든 뒤 남은 입력 없음");
    clickDrawerBackdrop();
    expect(screen.getByText("닫힘")).toBeTruthy();
    expect(confirm).toHaveBeenCalledOnce();
  });
});
