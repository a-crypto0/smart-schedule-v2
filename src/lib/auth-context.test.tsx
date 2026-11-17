// @vitest-environment jsdom
// src/lib/auth-context.test.tsx
// 로그인 상태 확정 — 사용자 문서(`users/{uid}`)를 못 읽거나 없을 때 막다른 화면이 되지 않는지(A4-001).
//
// Firebase Auth는 **같은 uid로 다시 로그인하면 onAuthStateChanged를 다시 부르지 않는다**
// (lastNotifiedUid가 같으면 알리지 않는다). 그래서 앱 시작 때 문서 로드가 한 번 실패하면 user가
// null로 남고, 로그인 화면에서 다시 로그인해도 리스너가 오지 않아 /login ↔ /dashboard를 오갔다.
// 여기 mock의 signIn은 리스너를 부르지 않는다 — 그 상황 그대로다.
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
  clearClientMonthCache: vi.fn(),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: FakeFirebaseUser | null) => Promise<void> | void) => {
    mocks.listener = cb;
    return () => { mocks.listener = null; };
  },
  signInWithEmailAndPassword: mocks.signIn,
  signOut: mocks.signOut,
}));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` }),
  getDoc: mocks.getDoc,
}));
vi.mock("@/lib/firebase", () => ({
  auth: { get currentUser() { return mocks.currentUser; } },
  db: {},
  clearFirestoreCache: mocks.clearFirestoreCache,
}));

import { AuthProfileLoadError, AuthProvider, PROFILE_RETRY_DELAYS_MS, registerLogoutCleanup, useAuth } from "./auth-context";

// 앱은 루트 틀(`features/app-shell/AppProviders`)이 대상자-월 캐시 정리를 등록한다 — 여기서는 같은 모양으로 흉내 낸다.
registerLogoutCleanup(({ uid }) => mocks.clearClientMonthCache({ uid }));

const RETRY_WINDOW_MS = PROFILE_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0) + 10;

function profileSnap(data: Record<string, unknown> | null) {
  return { exists: () => data !== null, data: () => data };
}

const ACTIVE = { name: "김지원", role: "worker", roles: ["worker"], isActive: true };

let api: ReturnType<typeof useAuth> | null = null;

function Probe() {
  api = useAuth();
  const { user, loading, authError } = api;
  return <p data-testid="state">{loading ? "loading" : user ? `user:${user.uid}` : `none:${authError ?? "-"}`}</p>;
}

function state() {
  return screen.getByTestId("state").textContent;
}

async function fireAuthState(user: FakeFirebaseUser | null) {
  mocks.currentUser = user;
  await act(async () => {
    const pending = mocks.listener?.(user);
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS);
    await pending;
  });
}

describe("AuthProvider — 사용자 문서 로드", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    mocks.listener = null;
    mocks.currentUser = null;
    mocks.signOut.mockResolvedValue(undefined);
    mocks.clearFirestoreCache.mockResolvedValue(undefined);
    mocks.clearClientMonthCache.mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<AuthProvider><Probe /></AuthProvider>);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    api = null;
  });

  it("문서가 있으면 로그인 상태가 된다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState({ uid: "u1" });
    expect(state()).toBe("user:u1");
  });

  it("일시 오류는 다시 읽어 회복한다(첫 시도 + 재시도)", async () => {
    mocks.getDoc
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState({ uid: "u1" });
    expect(state()).toBe("user:u1");
    expect(mocks.getDoc).toHaveBeenCalledTimes(2);
  });

  it("끝내 못 읽으면 user를 비우지만 이유를 남긴다 — 로그인 화면으로 무조건 보내지 않게", async () => {
    mocks.getDoc.mockRejectedValue(new Error("offline"));
    await fireAuthState({ uid: "u1" });
    expect(state()).toBe("none:profile-load-failed");
    expect(mocks.getDoc).toHaveBeenCalledTimes(PROFILE_RETRY_DELAYS_MS.length + 1);
    // 세션은 끊지 않는다 — '다시 시도'로 같은 세션에서 회복할 수 있어야 한다.
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("문서가 없으면 '없음'을 이유로 남긴다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(null));
    await fireAuthState({ uid: "u1" });
    expect(state()).toBe("none:profile-missing");
    expect(mocks.getDoc).toHaveBeenCalledTimes(1); // 없는 문서는 재시도해도 같다
  });

  it("비활성 계정은 세션을 끊고 이유를 남기지 않는다(종전 동작)", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));
    await fireAuthState({ uid: "u1" });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(state()).toBe("none:-");
  });

  it("로드 실패 뒤 '다시 시도'가 같은 세션에서 사용자를 불러온다", async () => {
    mocks.getDoc.mockRejectedValue(new Error("offline"));
    await fireAuthState({ uid: "u1" });
    expect(state()).toBe("none:profile-load-failed");

    mocks.getDoc.mockReset();
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await act(async () => { await api!.retryProfile(); });
    expect(state()).toBe("user:u1");
  });

  it("로드 실패 뒤 같은 uid로 다시 로그인하면 리스너 없이도 사용자를 불러온다", async () => {
    mocks.getDoc.mockRejectedValue(new Error("offline"));
    await fireAuthState({ uid: "u1" });
    expect(state()).toBe("none:profile-load-failed");

    // 같은 uid라 Firebase는 리스너를 다시 부르지 않는다(mock signIn도 부르지 않는다).
    mocks.getDoc.mockReset();
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    mocks.signIn.mockResolvedValue({ user: { uid: "u1" } });
    await act(async () => { await api!.login("worker1", "pw"); });

    expect(mocks.signIn).toHaveBeenCalledWith(expect.anything(), "worker1@center.local", "pw");
    expect(state()).toBe("user:u1");
  });

  it("로그인 직후 문서를 못 읽으면 login()이 이유를 실어 실패한다 — 화면이 /dashboard로 넘어가지 않게", async () => {
    await fireAuthState(null);
    mocks.signIn.mockResolvedValue({ user: { uid: "u2" } });
    mocks.getDoc.mockResolvedValue(profileSnap(null));

    let failure: unknown;
    await act(async () => {
      await api!.login("ghost", "pw").catch((error: unknown) => { failure = error; });
    });
    expect(failure).toBeInstanceOf(AuthProfileLoadError);
    expect((failure as AuthProfileLoadError).reason).toBe("profile-missing");
    expect(state()).toBe("none:profile-missing");
  });

  it("비활성 계정으로 로그인하면 세션을 끊고 '사용 중지'로 실패한다", async () => {
    await fireAuthState(null);
    mocks.signIn.mockResolvedValue({ user: { uid: "u3" } });
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));

    let failure: unknown;
    await act(async () => {
      await api!.login("off", "pw").catch((error: unknown) => { failure = error; });
    });
    expect((failure as AuthProfileLoadError).reason).toBe("inactive");
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  it("로그인 때 리스너와 login()이 함께 읽어도 사용자 문서는 1번만 읽는다(읽기 예산)", async () => {
    await fireAuthState(null);
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    // 새 세션이면 Firebase가 리스너도 부른다 — signIn 도중에 리스너가 도는 경우.
    mocks.signIn.mockImplementation(async () => {
      mocks.currentUser = { uid: "u4" };
      void mocks.listener?.({ uid: "u4" });
      return { user: { uid: "u4" } };
    });
    await act(async () => { await api!.login("new", "pw"); });
    expect(state()).toBe("user:u4");
    expect(mocks.getDoc).toHaveBeenCalledTimes(1);
  });

  it("로그아웃하면 세션을 끊은 뒤 두 브라우저 캐시를 비운다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState({ uid: "u1" });
    const order: string[] = [];
    mocks.signOut.mockImplementation(async () => { order.push("signOut"); });
    mocks.clearFirestoreCache.mockImplementation(async () => { order.push("clearFirestore"); });
    mocks.clearClientMonthCache.mockImplementation(async () => { order.push("clearClientMonth"); });

    // 마지막의 window.location.replace("/login")은 jsdom이 구현하지 않는다(콘솔 경고만).
    await act(async () => { await api!.logout(); });
    expect(order[0]).toBe("signOut");
    expect(order.slice(1).sort()).toEqual(["clearClientMonth", "clearFirestore"]);
    // 로그아웃한 사람의 대상자-월 캐시는 공유 PC 정책과 무관하게 지운다(A4-006) — uid를 넘겨야 지운다.
    expect(mocks.clearClientMonthCache).toHaveBeenCalledWith({ uid: "u1" });
    expect(state()).toBe("none:-");
  });

  it("비활성 계정을 끊을 때도 그 사람의 대상자-월 캐시를 지운다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));
    await fireAuthState({ uid: "u9" });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.clearClientMonthCache).toHaveBeenCalledWith({ uid: "u9" });
  });

  it("등록한 정리는 모두 돌고, 해지한 정리는 돌지 않는다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState({ uid: "u1" });
    const kept = vi.fn();
    const removed = vi.fn();
    const stopKept = registerLogoutCleanup(kept);
    registerLogoutCleanup(removed)();
    await act(async () => { await api!.logout(); });
    stopKept();
    expect(kept).toHaveBeenCalledWith({ uid: "u1" });
    expect(removed).not.toHaveBeenCalled();
    expect(mocks.clearClientMonthCache).toHaveBeenCalledWith({ uid: "u1" });
  });

  it("세션 중 비활성화가 확인되면(refreshUser) 끊으면서 캐시를 지운다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState({ uid: "u1" });
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));
    await act(async () => { await api!.refreshUser(); });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.clearClientMonthCache).toHaveBeenCalledWith({ uid: "u1" });
    expect(state()).toBe("none:-");
  });
});
