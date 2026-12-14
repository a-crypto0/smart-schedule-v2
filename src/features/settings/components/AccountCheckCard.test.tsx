// src/features/settings/components/AccountCheckCard.test.tsx
// @vitest-environment jsdom
// 관리 › 데이터 '계정 점검'(설계 D9-04) — 누를 때만 점검하고(화면을 열 때 읽지 않는다), 어긋난 사람마다 무엇이 문제이고
// 어디서 고치는지 알린다.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@/services/account.service", () => ({ checkAccountConsistency: mocks.check }));

const { AccountCheckCard } = await import("./AccountCheckCard");

beforeEach(() => {
  mocks.check.mockReset();
});
afterEach(() => {
  cleanup();
});

describe("AccountCheckCard", () => {
  it("화면을 열 때는 점검하지 않는다 — 단추를 누를 때만 모든 계정을 읽는다", () => {
    render(<AccountCheckCard />);
    expect(mocks.check).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "계정 점검" })).toBeTruthy();
  });

  it("어긋난 것이 없으면 모두 맞다고 말한다", async () => {
    mocks.check.mockResolvedValue({ consistent: true, issues: [] });
    render(<AccountCheckCard />);
    fireEvent.click(screen.getByRole("button", { name: "계정 점검" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("모든 계정이 맞습니다."));
    expect(mocks.check).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "다시 점검" })).toBeTruthy();
  });

  it("어긋난 사람마다 이름·문제·고치는 곳을 보인다", async () => {
    mocks.check.mockResolvedValue({
      consistent: false,
      issues: [
        { kind: "missing-firestore", uid: "u1", name: "가입만" },
        { kind: "missing-auth", uid: "u2", name: "문서만" },
        { kind: "active-mismatch", uid: "u3", name: "상태다름" },
        { kind: "name-mismatch", uid: "u4", name: "새이름", authName: "옛이름" },
        { kind: "missing-auth", uid: "u5" },
      ],
    });
    render(<AccountCheckCard />);
    fireEvent.click(screen.getByRole("button", { name: "계정 점검" }));
    const list = await screen.findByRole("list");
    const rows = Array.from(list.querySelectorAll("li")).map((row) => row.textContent ?? "");
    expect(screen.getByText("어긋난 곳 5건")).toBeTruthy();
    expect(rows[0]).toContain("가입만");
    expect(rows[0]).toContain("Firebase 콘솔 › Authentication");
    expect(rows[1]).toContain("로그인할 수 없습니다");
    expect(rows[1]).toContain("관리 › 계정에서 이 계정을 사용 중지");
    expect(rows[2]).toContain("사용 스위치");
    expect(rows[3]).toContain("새이름");
    expect(rows[3]).toContain("로그인 계정 이름: 옛이름");
    expect(rows[3]).toContain("그대로 저장");
    expect(rows[4]).toContain("이름 없는 계정");
    expect(rows[4]).toContain("계정 번호 u5");
  });

  it("점검이 실패하면 다시 누르라고 알린다", async () => {
    mocks.check.mockRejectedValue(new Error("account-check-failed"));
    render(<AccountCheckCard />);
    fireEvent.click(screen.getByRole("button", { name: "계정 점검" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("계정을 점검하지 못했습니다"));
    expect(screen.getByRole("button", { name: "계정 점검" })).toBeTruthy();
  });
});
