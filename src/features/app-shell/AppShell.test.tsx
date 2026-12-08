// src/features/app-shell/AppShell.test.tsx
// @vitest-environment jsdom
// 앱 틀의 로그인 상태 분기 — 사용자 문서를 못 읽은 세션을 로그인 화면으로 무조건 보내지 않는다(A4-001).
//
// 세션이 살아 있는 채 로그인 화면으로 보내면 같은 uid의 재로그인에 Firebase 리스너가 다시 불리지
// 않아 /login ↔ /dashboard를 오갔다. 이유를 말하고 '다시 시도'·'로그아웃' 두 길을 줘야 한다.
// 로그인 상태를 모르는 동안의 첫 그림(뼈대 / 가운데 준비 표시)은 세션 표시로 고른다(사용자 결정 2026-11-24 — lib/session-hint).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthProfileError } from "@/lib/auth-context";
import { SESSION_HINT_BOOT_SCRIPT, SESSION_HINT_STORAGE_KEY } from "@/lib/session-hint";
import type { AppUser } from "@/types";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  retryProfile: vi.fn(),
  logout: vi.fn(),
  preloadFirestore: vi.fn(),
  auth: {} as { user: AppUser | null; loading: boolean; authError: AuthProfileError | null },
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
import { SessionHintBoot } from "./SessionHintBoot";

/**
 * 루트 레이아웃처럼 부트(CSS·스크립트)를 앱 틀 앞에 두고 그린다. jsdom은 React가 넣은 스크립트를 돌리지 않으므로 부트 스크립트는
 * 여기서 직접 돈다 — 브라우저에서는 첫 페인트 전에 돈다.
 */
function renderBooted(hint: boolean) {
  if (hint) localStorage.setItem(SESSION_HINT_STORAGE_KEY, "1");
  else localStorage.removeItem(SESSION_HINT_STORAGE_KEY);
  document.documentElement.removeAttribute("data-session-hint");
  new Function(SESSION_HINT_BOOT_SCRIPT)();
  return render(<><SessionHintBoot /><AppShell><p>본문</p></AppShell></>);
}

/** 요소와 조상 어디에도 display:none이 없다 — jsdom이 부트 CSS를 계산한다. */
function isDisplayed(element: Element | null): boolean {
  for (let node = element; node; node = node.parentElement) {
    if (getComputedStyle(node).display === "none") return false;
  }
  return element !== null;
}

const skeletonAside = (container: HTMLElement) => container.querySelector("aside[aria-hidden]");

function resetBoot() {
  localStorage.removeItem(SESSION_HINT_STORAGE_KEY);
  document.documentElement.removeAttribute("data-session-hint");
}

describe("AppShell — 로그인 상태를 확정하지 못한 세션", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.retryProfile.mockResolvedValue(undefined);
    mocks.logout.mockResolvedValue(undefined);
  });
  afterEach(() => {
    cleanup();
    resetBoot();
  });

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

  it("로그아웃 상태(이유 없음)는 종전처럼 로그인 화면으로 보낸다 — 넘어가는 동안 앱 틀 없이 가운데 준비 표시만", async () => {
    mocks.auth = { user: null, loading: false, authError: null };
    // 표시가 남아 있어도(다른 탭에서 로그아웃·앱이 닫힌 동안 끝난 세션) 세션 없음이 확인됐으면 뼈대를 그리지 않는다.
    const { container } = renderBooted(true);

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("업무 공간을 준비하고 있습니다");
    expect(container.querySelector("aside")).toBeNull();
    expect(container.querySelector("header")).toBeNull();
    expect(screen.queryByText("본문")).toBeNull();
  });

  it("상태를 확인하는 동안에는 오류 대신 준비 화면이다", () => {
    mocks.auth = { user: null, loading: true, authError: null };
    renderBooted(false);

    expect(screen.getByRole("status").textContent).toContain("업무 공간을 준비하고 있습니다");
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  // 사용자 결정 2026-11-24 — 로그아웃한 브라우저가 (main) 주소를 열면 로그인 화면으로 넘어가기 전에 앱 틀이 보이지 않게.
  it("세션 표시가 없으면(로그아웃한 브라우저) 확인하는 동안 앱 틀 뼈대 없이 가운데 준비 표시만 보인다", () => {
    mocks.auth = { user: null, loading: true, authError: null };
    const { container } = renderBooted(false);

    expect(document.documentElement.hasAttribute("data-session-hint")).toBe(false);
    expect(isDisplayed(skeletonAside(container))).toBe(false);
    expect(isDisplayed(container.querySelector("header"))).toBe(false);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(isDisplayed(screen.getByRole("status"))).toBe(true);
    expect(screen.queryByText("본문")).toBeNull();
  });

  // U07 — 인증 복원 → 사용자 문서 → 역할 확정 동안 앱 틀 자리를 먼저 그린다(세션이 있을 것 같을 때). 역할을 모르는 동안이라
  // 메뉴 항목·이름·하단 탭·화면 본문(구독을 거는 children)은 그리지 않는다.
  it("세션 표시가 있으면 확인하는 동안 앱 틀 뼈대(왼쪽 메뉴·머리줄 자리)를 그리되 메뉴·본문은 그리지 않는다(U07)", () => {
    mocks.auth = { user: null, loading: true, authError: null };
    const { container } = renderBooted(true);

    expect(document.documentElement.hasAttribute("data-session-hint")).toBe(true);
    expect(isDisplayed(skeletonAside(container))).toBe(true);
    expect(container.querySelector("header")).not.toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status").closest("main")).not.toBeNull();
    expect(screen.queryByText("본문")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "로그아웃" })).toBeNull();
  });

  it("뼈대도 접어 둔 왼쪽 메뉴 폭을 따른다 — 틀이 그려질 때 메뉴 폭이 튀지 않게", async () => {
    localStorage.setItem("smart-schedule:sidebar-collapsed", "true");
    mocks.auth = { user: null, loading: true, authError: null };
    const { container } = renderBooted(true);
    await waitFor(() => expect(container.querySelector('[data-session-pending="skeleton"]')?.className)
      .toContain("md:grid-cols-[4.75rem_minmax(0,1fr)]"));
    localStorage.removeItem("smart-schedule:sidebar-collapsed");
  });

  it("임시 비밀번호 계정은 비밀번호 변경 화면으로 넘어가는 동안 뼈대다 — 메뉴·본문 없이", async () => {
    mocks.auth = {
      user: { uid: "u1", name: "김지원", role: "worker", roles: ["worker"], isActive: true, mustChangePassword: true } as AppUser,
      loading: false,
      authError: null,
    };
    const { container } = renderBooted(false);

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/change-password"));
    expect(container.querySelector("aside[aria-hidden]")).not.toBeNull();
    expect(screen.queryByText("본문")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("인증을 복원하는 동안 사용자 문서를 읽을 Firestore를 미리 받는다(U01)", () => {
    mocks.auth = { user: null, loading: true, authError: null };
    render(<AppShell><p>본문</p></AppShell>);
    expect(mocks.preloadFirestore).toHaveBeenCalledTimes(1);
  });
});

// 첫 그림은 렌더에서 저장소를 읽지 않는다 — 서버는 표시를 모르므로, 렌더가 표시로 갈리면 하이드레이션이 어긋난다.
describe("AppShell — 서버 그림과 첫 클라이언트 그림", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth = { user: null, loading: true, authError: null };
  });
  afterEach(resetBoot);

  it.each([
    ["세션 표시가 있는 브라우저", true],
    ["세션 표시가 없는 브라우저", false],
  ])("%s에서도 하이드레이션이 어긋나지 않는다", async (_label, hint) => {
    resetBoot();
    const serverHtml = renderToString(<AppShell><p>본문</p></AppShell>);
    // 브라우저: 부트 스크립트가 첫 페인트 전에 표시를 <html>로 옮긴 뒤 하이드레이트한다.
    if (hint) localStorage.setItem(SESSION_HINT_STORAGE_KEY, "1");
    new Function(SESSION_HINT_BOOT_SCRIPT)();
    const container = document.createElement("div");
    container.innerHTML = serverHtml;
    document.body.appendChild(container);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    const root = await act(async () => hydrateRoot(container, <AppShell><p>본문</p></AppShell>, { onRecoverableError }));

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(container.querySelector('[data-session-pending="skeleton"]')).not.toBeNull();
    expect(container.querySelector('[data-session-pending="neutral"]')).not.toBeNull();
    act(() => root.unmount());
    container.remove();
    consoleError.mockRestore();
  });
});
