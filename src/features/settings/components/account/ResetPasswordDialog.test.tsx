// src/features/settings/components/account/ResetPasswordDialog.test.tsx
// @vitest-environment jsdom
// 비밀번호 재설정 창 — 화면을 덮는 창(포커스·스크롤 잠금)이지만 Esc·바탕으로는 닫지 않는다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordDialog } from "@/features/settings/components/account/ResetPasswordDialog";

afterEach(() => {
  cleanup();
});

describe("ResetPasswordDialog", () => {
  it("임시 비밀번호 창은 Esc로 닫지 않는다 — 닫으면 다시 볼 수 없다", () => {
    const onClose = vi.fn();
    render(
      <ResetPasswordDialog
        state={{ isOpen: true, selectedUid: "u1", selectedName: "김하나", newPassword: "Temp-1234", isLoading: false }}
        onConfirm={vi.fn()}
        onCopy={vi.fn()}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "비밀번호 재설정 완료" });
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe("hidden");
  });
});
