// src/features/settings/components/account/EditAccountModal.test.tsx
// @vitest-environment jsdom
// '계정 수정' 창의 소속(제공기관) 칩 입력 — 홈 '담당 지원인력' 편집 창(dashboard)과 같은 입력을 복사해 두던 것(B2-011).
// 같은 동작을 dashboard 쪽 EditWorkerProfileModal.test가 그 창에서 고정한다(슬라이스끼리는 테스트도 import하지 않는다).
// 앞뒤 공백을 떼고, 빈 값·이미 있는 값은 더하지 않으며, Enter나 '추가'로 더하고 칩의 ×로 뺀다. 저장은 칩 목록 그대로다.
// 역할을 빼거나 사회복지사·지원인력을 더하면 창 안에서 건수를 보이고 확인한 뒤 저장한다 — 사용 중지 계정은 남은 키를 비운다(설계 D4-02).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

const mocks = vi.hoisted(() => ({
  updateAccount: vi.fn(async (_uid: string, _data: Record<string, unknown>) => {}),
  countAccountFollowUps: vi.fn(async (): Promise<Record<string, number>> => ({})),
  clearAccountLeftovers: vi.fn(async () => {}),
}));

vi.mock("@/services/account.service", () => ({
  updateAccount: mocks.updateAccount,
  resetAccountPassword: vi.fn(),
}));
vi.mock("@/services/client.service", () => ({ saveClientsBatch: vi.fn(async () => {}) }));
vi.mock("@/features/settings/hooks/useTeamConfig", () => ({ useTeamConfig: () => [] }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/account-followups.service", () => ({
  countAccountFollowUps: mocks.countAccountFollowUps,
  loadAccountLeftovers: vi.fn(),
  clearAccountLeftovers: mocks.clearAccountLeftovers,
}));

import { EditAccountModal } from "@/features/settings/components/account/EditAccountModal";

const ACCOUNT: AppUser = {
  uid: "w1", loginId: "worker1", name: "김가순", role: "worker", roles: ["worker"],
  email: "worker1@center.local", isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
  organizations: ["가나센터"],
};

const CASES = [
  {
    name: "계정 수정 창",
    render: () => render(<EditAccountModal account={ACCOUNT} clients={[]} orgSuggestions={["다라센터"]} onClose={vi.fn()} onResetPassword={vi.fn()} />),
    inputClass: "settings-input",
  },
] as const;

const input = () => screen.getByLabelText("소속 기관 추가") as HTMLInputElement;
const chips = () => screen.queryAllByRole("button", { name: /삭제$/ }).map((b) => b.getAttribute("aria-label")!.replace(/ 삭제$/, ""));

beforeEach(() => {
  mocks.updateAccount.mockClear();
  mocks.countAccountFollowUps.mockClear();
  mocks.clearAccountLeftovers.mockClear();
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

describe("계정 수정 창 — 역할 변경 확인·남은 키 비우기(설계 D4-02)", () => {
  const open = (account: AppUser = ACCOUNT) =>
    render(<EditAccountModal account={account} clients={[]} onClose={vi.fn()} onResetPassword={vi.fn()} />);

  it("지원인력 역할을 빼면 내일부터의 근무 건수를 보이고, 확인해야 저장한다", async () => {
    mocks.countAccountFollowUps.mockResolvedValueOnce({ schedules: 3 });
    open();
    fireEvent.click(screen.getByRole("button", { name: "주거코치" }));
    fireEvent.click(screen.getByRole("button", { name: "지원인력" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText(/부터의 근무 3건 — 다시 저장할 수 없습니다/)).toBeTruthy();
    expect(mocks.countAccountFollowUps).toHaveBeenCalledWith("w1", expect.any(String), { schedules: true, coachShifts: false, assignedClients: true });
    expect(mocks.updateAccount).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "역할 바꾸기" }));
    await waitFor(() => expect(mocks.updateAccount).toHaveBeenCalledTimes(1));
    expect(mocks.updateAccount.mock.calls[0][1]).toMatchObject({ roles: ["coach"] });
  });

  it("확인을 취소하면 저장하지 않고 창의 단추로 돌아온다", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "관리자" }));
    fireEvent.click(screen.getByRole("button", { name: "지원인력" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    fireEvent.click(await screen.findByRole("button", { name: "취소" }));
    expect(screen.getByRole("button", { name: "저장" })).toBeTruthy();
    expect(mocks.updateAccount).not.toHaveBeenCalled();
  });

  it("역할을 더하기만(주거코치) 하면 묻지 않고 저장한다", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "주거코치" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(mocks.updateAccount).toHaveBeenCalledTimes(1));
    expect(mocks.countAccountFollowUps).not.toHaveBeenCalled();
  });

  it("사용 중지된 계정에만 '남은 … 비우기'가 있고, 확인하면 역할에 맞는 키를 비운다", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { unmount } = open();
    expect(screen.queryByRole("button", { name: /비우기$/ })).toBeNull();
    unmount();
    open({ ...ACCOUNT, isActive: false });
    fireEvent.click(screen.getByRole("button", { name: "🧹 남은 상시 근무 불가 시간 비우기" }));
    await waitFor(() => expect(mocks.clearAccountLeftovers).toHaveBeenCalledWith("w1", { availability: true, entitlement: false }));
  });
});
