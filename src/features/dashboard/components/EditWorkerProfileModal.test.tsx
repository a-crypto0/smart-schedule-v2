// src/features/dashboard/components/EditWorkerProfileModal.test.tsx
// @vitest-environment jsdom
// 홈 '담당 지원인력' 편집 창의 소속(제공기관) 칩 입력 — 관리자 '계정 수정' 창(settings)과 같은 입력을 복사해 두던 것(B2-011).
// 같은 동작을 settings 쪽 EditAccountModal.test가 그 창에서 고정한다(슬라이스끼리는 테스트도 import하지 않는다).
// 앞뒤 공백을 떼고, 빈 값·이미 있는 값은 더하지 않으며, Enter나 '추가'로 더하고 칩의 ×로 뺀다. 저장은 칩 목록 그대로다.
// 서버의 `unassigned-client`(함께 맡은 활성 대상자가 없어짐 — 설계 D3-05)는 대상자가 아니라 지원인력 기준 문구로 보인다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Worker } from "@/types";

const mocks = vi.hoisted(() => ({
  updateAccount: vi.fn(async (_uid: string, _data: Record<string, unknown>) => {}),
  toastError: vi.fn(),
}));

vi.mock("@/services/account.service", () => ({
  updateAccount: mocks.updateAccount,
  resetAccountPassword: vi.fn(),
}));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: mocks.toastError } }));

import { EditWorkerProfileModal } from "@/features/dashboard/components/EditWorkerProfileModal";

const WORKER: Worker = {
  id: "w1", name: "김가순", role: "worker", roles: ["worker"], isActive: true, createdAt: "", organizations: ["가나센터"],
};

const CASES = [
  {
    name: "담당 지원인력 편집 창",
    render: () => render(<EditWorkerProfileModal worker={WORKER} orgSuggestions={["다라센터"]} onClose={vi.fn()} />),
    inputClass: "form-input",
  },
] as const;

const input = () => screen.getByLabelText("소속 기관 추가") as HTMLInputElement;
const chips = () => screen.queryAllByRole("button", { name: /삭제$/ }).map((b) => b.getAttribute("aria-label")!.replace(/ 삭제$/, ""));

beforeEach(() => {
  mocks.updateAccount.mockClear();
  mocks.toastError.mockClear();
});

describe("거부 문구", () => {
  it("함께 맡은 대상자가 없어져 서버가 막으면 지원인력 기준으로 알린다", async () => {
    mocks.updateAccount.mockRejectedValueOnce(new Error("unassigned-client"));
    render(<EditWorkerProfileModal worker={WORKER} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("지금 함께 맡은 대상자가 없는 지원인력입니다. 화면을 새로고침해 주세요."));
  });
});

describe.each(CASES)("$name 소속 칩", (c) => {
  it("기존 소속을 칩으로 보이고, 입력 칸은 안내·제안 목록을 단다", () => {
    c.render();
    expect(chips()).toEqual(["가나센터"]);
    expect(input().placeholder).toBe("기관명 입력 후 Enter (여러 개 가능)");
    expect(input().className).toContain(c.inputClass);
    const list = document.getElementById(input().getAttribute("list")!)!;
    expect([...list.querySelectorAll("option")].map((o) => o.value)).toEqual(["다라센터"]);
  });

  it("Enter·'추가'로 앞뒤 공백을 떼어 더하고, 빈 값·중복은 더하지 않으며 입력을 비운다", () => {
    c.render();
    fireEvent.change(input(), { target: { value: "  다라센터 " } });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(chips()).toEqual(["가나센터", "다라센터"]);
    expect(input().value).toBe("");

    fireEvent.change(input(), { target: { value: "가나센터" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(chips()).toEqual(["가나센터", "다라센터"]);
    expect(input().value).toBe("");

    fireEvent.change(input(), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(chips()).toEqual(["가나센터", "다라센터"]);
    expect(input().value).toBe("   ");
  });

  it("칩의 ×로 빼고, 저장하면 칩 목록 그대로 보낸다", async () => {
    c.render();
    fireEvent.change(input(), { target: { value: "마바센터" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "가나센터 삭제" }));
    expect(chips()).toEqual(["마바센터"]);
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(mocks.updateAccount).toHaveBeenCalled());
    expect(mocks.updateAccount.mock.calls[0][1]).toMatchObject({ organizations: ["마바센터"] });
  });
});
