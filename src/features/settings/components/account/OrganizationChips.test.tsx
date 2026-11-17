// @vitest-environment jsdom
// src/features/settings/components/account/OrganizationChips.test.tsx
// 소속(제공기관) 칩 입력 — 관리자 '계정 수정' 창과 홈 '담당 지원인력' 편집 창이 같은 입력을 복사해 두던 것(B2-011).
// 앞뒤 공백을 떼고, 빈 값·이미 있는 값은 더하지 않으며, Enter나 '추가'로 더하고 칩의 ×로 뺀다. 저장은 칩 목록 그대로다.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Worker } from "@/types";

const mocks = vi.hoisted(() => ({ updateAccount: vi.fn(async (_uid: string, _data: Record<string, unknown>) => {}) }));

vi.mock("@/services/account.service", () => ({
  updateAccount: mocks.updateAccount,
  resetAccountPassword: vi.fn(),
}));
vi.mock("@/services/client.service", () => ({ saveClientsBatch: vi.fn(async () => {}) }));
vi.mock("@/features/settings/hooks/useTeamConfig", () => ({ useTeamConfig: () => [] }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import { EditAccountModal } from "@/features/settings/components/account/EditAccountModal";
import { EditWorkerProfileModal } from "@/features/dashboard/components/EditWorkerProfileModal";

const ACCOUNT: AppUser = {
  uid: "w1", loginId: "worker1", name: "김가순", role: "worker", roles: ["worker"],
  email: "worker1@center.local", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
  organizations: ["가나센터"],
};
const WORKER: Worker = {
  id: "w1", name: "김가순", role: "worker", roles: ["worker"], isActive: true, createdAt: "", organizations: ["가나센터"],
};

const CASES = [
  {
    name: "계정 수정 창",
    render: () => render(<EditAccountModal account={ACCOUNT} clients={[]} orgSuggestions={["다라센터"]} onClose={vi.fn()} onResetPassword={vi.fn()} />),
    inputClass: "settings-input",
  },
  {
    name: "담당 지원인력 편집 창",
    render: () => render(<EditWorkerProfileModal worker={WORKER} orgSuggestions={["다라센터"]} onClose={vi.fn()} />),
    inputClass: "form-input",
  },
] as const;

const input = () => screen.getByLabelText("소속 기관 추가") as HTMLInputElement;
const chips = () => screen.queryAllByRole("button", { name: /삭제$/ }).map((b) => b.getAttribute("aria-label")!.replace(/ 삭제$/, ""));

beforeEach(() => mocks.updateAccount.mockClear());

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
