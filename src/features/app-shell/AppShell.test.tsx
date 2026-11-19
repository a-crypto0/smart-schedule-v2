// @vitest-environment jsdom
// src/features/app-shell/AppShell.test.tsx
// 앱 틀의 로그인 상태 분기 — 사용자 문서를 못 읽은 세션을 로그인 화면으로 무조건 보내지 않는다(A4-001).
//
// 세션이 살아 있는 채 로그인 화면으로 보내면 같은 uid의 재로그인에 Firebase 리스너가 다시 불리지
// 않아 /login ↔ /dashboard를 오갔다. 이유를 말하고 '다시 시도'·'로그아웃' 두 길을 줘야 한다.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthProfileError } from "@/lib/auth-context";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  retryProfile: vi.fn(),
  logout: vi.fn(),
  preloadFirestore: vi.fn(),
  auth: {} as { user: null; loading: boolean; authError: AuthProfileError | null },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => "/dashboard",
}));
vi.mock("@/lib/auth-context", () => ({
  preloadFirestore: mocks.preloadFirestore,
  useAuth: () => ({
    ...mocks.auth,
    retryProfile: mocks.retryProfile,
    logout: mocks.logout,
    isAdmin: () => false,
    isStaff: () => false,
  }),
}));

import { AppShell } from "./AppShell";

describe("AppShell — 로그인 상태를 확정하지 못한 세션", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.retryProfile.mockResolvedValue(undefined);
    mocks.logout.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("사용자 문서를 못 읽었으면 로그인 화면으로 보내지 않고 다시 시도·로그아웃을 보인다", () => {
    mocks.auth = { user: null, loading: false, authError: "profile-load-failed" };
    render(<AppShell><p>본문</p></AppShell>);

    expect(screen.getByRole("alert").textContent).toContain("계정 정보를 불러오지 못했습니다");
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.queryByText("본문")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(mocks.retryProfile).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "로그아웃하고 다시 로그인" }));
    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });

  it("문서가 없는 계정은 관리자 문의를 안내한다", () => {
    mocks.auth = { user: null, loading: false, authError: "profile-missing" };
    render(<AppShell><p>본문</p></AppShell>);

    expect(screen.getByRole("alert").textContent).toContain("계정 정보를 찾을 수 없습니다");
    expect(screen.getByRole("alert").textContent).toContain("관리자에게 문의");
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("로그아웃 상태(이유 없음)는 종전처럼 로그인 화면으로 보낸다", async () => {
    mocks.auth = { user: null, loading: false, authError: null };
    render(<AppShell><p>본문</p></AppShell>);

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("상태를 확인하는 동안에는 오류 대신 준비 화면이다", () => {
    mocks.auth = { user: null, loading: true, authError: null };
    render(<AppShell><p>본문</p></AppShell>);

    expect(screen.getByText("업무 공간을 준비하고 있습니다")).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("인증을 복원하는 동안 사용자 문서를 읽을 Firestore를 미리 받는다(U01)", () => {
    mocks.auth = { user: null, loading: true, authError: null };
    render(<AppShell><p>본문</p></AppShell>);
    expect(mocks.preloadFirestore).toHaveBeenCalledTimes(1);
  });
});
