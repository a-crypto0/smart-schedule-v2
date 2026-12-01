// src/lib/auth-context.sessionHint.test.tsx
// @vitest-environment jsdom
// 세션 표시(lib/session-hint, 사용자 결정 2026-11-24) — 로그인 사용자가 확인되면 남기고, 세션 없음·로그아웃·끝난 세션이면 지운다.
// 다음 첫 로드에서 앱 틀이 뼈대(세션이 있을 것 같음)와 가운데 준비 표시(로그아웃한 브라우저) 중 무엇을 보일지 이 값이 정한다.
// mock 구성은 auth-context.test.tsx와 같다 — signIn은 리스너를 부르지 않는다(같은 uid 재로그인 그대로).
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type FakeFirebaseUser = { uid: string };

const mocks = vi.hoisted(() => ({
  listener: null as null | ((user: FakeFirebaseUser | null) => Promise<void> | void),
  currentUser: null as FakeFirebaseUser | null,
  getDoc: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  clearFirestoreCache: vi.fn(),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: FakeFirebaseUser | null) => Promise<void> | void) => {
    mocks.listener = cb;
    return () => { mocks.listener = null; };
  },
  signInWithEmailAndPassword: mocks.signIn,
  signOut: mocks.signOut,
}));
vi.mock("@/lib/firebase", () => ({
  auth: { get currentUser() { return mocks.currentUser; } },
}));
vi.mock("@/lib/firestore", () => ({
  getUserDocument: (uid: string) => mocks.getDoc({ path: `users/${uid}` }),
  clearFirestoreCache: mocks.clearFirestoreCache,
}));

import { AuthProvider, endSession, useAuth } from "./auth-context";
import { SESSION_HINT_STORAGE_KEY } from "./session-hint";

const ACTIVE = { name: "김지원", role: "worker", roles: ["worker"], isActive: true };
const profileSnap = (data: Record<string, unknown> | null) => ({ exists: () => data !== null, data: () => data });
const hint = () => localStorage.getItem(SESSION_HINT_STORAGE_KEY);

let api: ReturnType<typeof useAuth> | null = null;

function Probe() {
  api = useAuth();
  const { user, loading } = api;
  return <p data-testid="state">{loading ? "loading" : user ? `user:${user.uid}` : "none"}</p>;
}

async function fireAuthState(user: FakeFirebaseUser | null) {
  mocks.currentUser = user;
  await act(async () => { await mocks.listener?.(user); });
}

describe("AuthProvider — 세션 표시", () => {
  const originalLocation = window.location;
  let location: { pathname: string; search: string; replace: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    mocks.listener = null;
    mocks.currentUser = null;
    mocks.signOut.mockImplementation(async () => { mocks.currentUser = null; });
    mocks.clearFirestoreCache.mockResolvedValue(undefined);
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    location = { pathname: "/dashboard", search: "", replace: vi.fn() };
    Object.defineProperty(window, "location", { value: location, configurable: true });
    render(<AuthProvider><Probe /></AuthProvider>);
  });
  afterEach(() => {
    cleanup();
    Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
    vi.restoreAllMocks();
    localStorage.clear();
    api = null;
  });

  it("로그인된 세션이 복원되면 표시를 남긴다 — 다음 첫 로드는 앱 틀 뼈대", async () => {
    await fireAuthState({ uid: "u1" });
    expect(screen.getByTestId("state").textContent).toBe("user:u1");
    expect(hint()).toBe("1");
  });

  it("세션이 없다고 확인되면 남아 있던 표시를 지운다 — 앱이 닫힌 동안 끝난 세션·다른 탭의 로그아웃", async () => {
    localStorage.setItem(SESSION_HINT_STORAGE_KEY, "1");
    await fireAuthState(null);
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(hint()).toBeNull();
  });

  it("로그아웃하면 세션을 끊은 뒤 표시를 지운다", async () => {
    await fireAuthState({ uid: "u1" });
    let hintAtSignOut: string | null = "unread";
    mocks.signOut.mockImplementation(async () => { hintAtSignOut = hint(); });

    await act(async () => { await api!.logout(); });
    // 세션을 끊기 전에는 남겨 둔다 — 끊기가 실패하면 세션이 그대로라 표시도 맞다.
    expect(hintAtSignOut).toBe("1");
    expect(hint()).toBeNull();
    expect(location.replace).toHaveBeenCalledWith("/login");
  });

  it("끝난 세션(endSession)도 표시를 지운 뒤 로그인 화면으로 보낸다", async () => {
    await fireAuthState({ uid: "u1" });
    await act(async () => { await endSession("expired"); });
    expect(hint()).toBeNull();
    expect(location.replace).toHaveBeenCalledWith("/login?session=expired");
  });

  it("같은 uid로 다시 로그인해 리스너가 오지 않아도 표시를 남긴다", async () => {
    await fireAuthState({ uid: "u1" });
    localStorage.removeItem(SESSION_HINT_STORAGE_KEY);
    mocks.signIn.mockResolvedValue({ user: { uid: "u1" } });

    await act(async () => { await api!.login("kim", "pw"); });
    expect(mocks.listener).not.toBeNull();
    expect(hint()).toBe("1");
  });

  it("저장소를 못 써도(사생활 보호 모드) 로그인 상태 확정과 로그아웃은 그대로다", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new DOMException("denied", "SecurityError"); });

    await fireAuthState({ uid: "u1" });
    expect(screen.getByTestId("state").textContent).toBe("user:u1");
    await act(async () => { await api!.logout(); });
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(location.replace).toHaveBeenCalledWith("/login");
  });
});
