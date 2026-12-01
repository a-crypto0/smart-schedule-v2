// src/lib/auth-context.test.tsx
// @vitest-environment jsdom
// 로그인 상태 확정 — 사용자 문서(`users/{uid}`)를 못 읽거나 없을 때 막다른 화면이 되지 않는지(A4-001).
//
// Firebase Auth는 **같은 uid로 다시 로그인하면 onAuthStateChanged를 다시 부르지 않는다**
// (lastNotifiedUid가 같으면 알리지 않는다). 그래서 앱 시작 때 문서 로드가 한 번 실패하면 user가
// null로 남고, 로그인 화면에서 다시 로그인해도 리스너가 오지 않아 /login ↔ /dashboard를 오갔다.
// 여기 mock의 signIn은 리스너를 부르지 않는다 — 그 상황 그대로다.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type FakeFirebaseUser = { uid: string; getIdToken?: (forceRefresh?: boolean) => Promise<string> };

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
vi.mock("@/lib/firebase", () => ({
  auth: { get currentUser() { return mocks.currentUser; } },
}));
// Firestore는 auth-context가 쓸 때 `import()`로 부른다(U01 — 언제 부르는지는 auth-context.lazyFirestore.test,
// 받지 못할 때는 auth-context.lazyFirestoreFailure.test).
vi.mock("@/lib/firestore", () => ({
  getUserDocument: (uid: string) => mocks.getDoc({ path: `users/${uid}` }),
  clearFirestoreCache: mocks.clearFirestoreCache,
}));

import { AuthProfileLoadError, AuthProvider, endSession, PROFILE_RETRY_DELAYS_MS, registerLogoutCleanup, useAuth } from "./auth-context";
import { onSessionEnded } from "./session-end";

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

// 끝난 세션(로그인 만료·폐기, 계정 사용 중지)을 알린다 — 화면이 안내 뒤 로그아웃시킨다(사용자 결정 2026-11-18, A4-012).
// 예전에는 웹 SDK가 스스로 로그아웃하거나 열어 둔 세션이 사용 중지된 계정이면 말없이 로그인 화면으로 넘어갔다.
describe("AuthProvider — 끝난 세션 알림", () => {
  const ended = vi.fn();
  let stopListening: () => void = () => {};
  const originalLocation = window.location;
  let location: { pathname: string; search: string; replace: ReturnType<typeof vi.fn> };

  function sdkUser(uid: string, refresh: () => Promise<string>): FakeFirebaseUser {
    return { uid, getIdToken: vi.fn(refresh) };
  }
  const authError = (code: string) => Object.assign(new Error(`Firebase: Error (${code}).`), { code });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    mocks.listener = null;
    mocks.currentUser = null;
    mocks.signOut.mockResolvedValue(undefined);
    mocks.clearFirestoreCache.mockResolvedValue(undefined);
    mocks.clearClientMonthCache.mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    stopListening = onSessionEnded(ended);
    location = { pathname: "/dashboard", search: "", replace: vi.fn() };
    Object.defineProperty(window, "location", { value: location, configurable: true });
    render(<AuthProvider><Probe /></AuthProvider>);
  });
  afterEach(() => {
    cleanup();
    stopListening();
    Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
    vi.useRealTimers();
    vi.restoreAllMocks();
    api = null;
  });

  it.each([
    ["auth/user-token-expired", "expired"],
    ["auth/user-disabled", "inactive"],
  ] as const)("웹 SDK가 스스로 로그아웃하면(%s) 끝난 사용자에게 이유를 물어 %s를 올린다", async (code, reason) => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    const user = sdkUser("u1", async () => { throw authError(code); });
    await fireAuthState(user);
    await fireAuthState(null);
    expect(user.getIdToken).toHaveBeenCalledWith(true);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith(reason);
    expect(state()).toBe("none:-");
  });

  it("끝난 사용자의 토큰이 멀쩡하면(다른 탭에서 로그아웃) 알리지 않는다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    const user = sdkUser("u1", async () => "fresh");
    await fireAuthState(user);
    await fireAuthState(null);
    expect(user.getIdToken).toHaveBeenCalledTimes(1);
    expect(ended).not.toHaveBeenCalled();
  });

  // 비밀번호 변경 화면은 바꾼 뒤 **같은 uid로 다시 로그인**한다(리스너가 다시 불리지 않는다). 웹 SDK는 새 사용자 객체를 만들고,
  // 옛 객체의 토큰은 비밀번호 변경으로 폐기됐다. 옛 객체에 이유를 물으면 다른 탭의 로그아웃도 '만료'로 잘못 알렸다.
  it.each<[string, () => Promise<string>, "inactive" | null]>([
    ["다른 탭에서 로그아웃", async () => "fresh", null],
    ["웹 SDK가 사용 중지를 알아챔", async () => { throw authError("auth/user-disabled"); }, "inactive"],
  ])("같은 uid로 다시 로그인한 뒤 끝나면(%s) 새 사용자의 토큰으로 묻는다", async (_case, refresh, reason) => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    const before = sdkUser("u1", async () => { throw authError("auth/user-token-expired"); });
    await fireAuthState(before);

    const after = sdkUser("u1", refresh);
    mocks.signIn.mockImplementation(async () => {
      mocks.currentUser = after; // 같은 uid라 리스너는 불리지 않는다
      return { user: after };
    });
    await act(async () => { await api!.login("worker1", "new-pw"); });
    expect(state()).toBe("user:u1");

    await fireAuthState(null);
    expect(before.getIdToken).not.toHaveBeenCalled();
    expect(after.getIdToken).toHaveBeenCalledWith(true);
    if (reason) {
      expect(ended).toHaveBeenCalledTimes(1);
      expect(ended).toHaveBeenCalledWith(reason);
    } else {
      expect(ended).not.toHaveBeenCalled();
    }
  });

  it("이 탭에서 로그아웃하면 묻지도 알리지도 않는다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    const user = sdkUser("u1", async () => { throw authError("auth/user-token-expired"); });
    await fireAuthState(user);
    await act(async () => { await api!.logout(); });
    await fireAuthState(null);
    expect(user.getIdToken).not.toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
    expect(location.replace).toHaveBeenCalledWith("/login");
  });

  it("열어 둔 세션이 사용 중지된 계정이면 끊고 '사용 중지'를 올린다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));
    const user = sdkUser("u9", async () => "still-valid");
    await fireAuthState(user);
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith("inactive");
    // 끊은 뒤의 '로그아웃됨'은 이 탭이 한 것이다 — 다시 묻지 않는다.
    await fireAuthState(null);
    expect(user.getIdToken).not.toHaveBeenCalled();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("로그인하다 사용 중지된 계정이면 알리지 않는다 — 로그인 화면의 오류 띠가 맡는다", async () => {
    await fireAuthState(null);
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));
    mocks.signIn.mockImplementation(async () => {
      mocks.currentUser = { uid: "u3" };
      void mocks.listener?.({ uid: "u3" });
      return { user: { uid: "u3" } };
    });
    await act(async () => { await api!.login("off", "pw").catch(() => {}); });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(ended).not.toHaveBeenCalled();
  });

  it("'다시 시도'에서 사용 중지된 계정이 확인돼도 '사용 중지'를 올린다", async () => {
    mocks.getDoc.mockRejectedValue(new Error("offline"));
    await fireAuthState({ uid: "u1" });
    expect(state()).toBe("none:profile-load-failed");
    mocks.getDoc.mockReset();
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));
    await act(async () => { await api!.retryProfile(); });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith("inactive");
  });

  it("쓰는 도중 사용 중지가 확인되면(refreshUser) '사용 중지'를 올린다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState({ uid: "u1" });
    mocks.getDoc.mockResolvedValue(profileSnap({ ...ACTIVE, isActive: false }));
    await act(async () => { await api!.refreshUser(); });
    expect(ended).toHaveBeenCalledWith("inactive");
  });

  it("endSession: 로그아웃 → 그 사람의 캐시 정리 → 이유를 실은 로그인 화면", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState({ uid: "u1" });
    const order: string[] = [];
    mocks.signOut.mockImplementation(async () => { order.push("signOut"); });
    mocks.clearClientMonthCache.mockImplementation(async () => { order.push("clearClientMonth"); });
    location.replace.mockImplementation(() => { order.push("replace"); });

    await act(async () => { await endSession("expired"); });
    expect(order).toEqual(["signOut", "clearClientMonth", "replace"]);
    expect(mocks.clearClientMonthCache).toHaveBeenCalledWith({ uid: "u1" });
    expect(mocks.clearFirestoreCache).toHaveBeenCalledTimes(1);
    expect(location.replace).toHaveBeenCalledWith("/login?session=expired");
  });

  it("endSession: 웹 SDK가 이미 로그아웃했어도 마지막 사람의 캐시를 지운다", async () => {
    mocks.getDoc.mockResolvedValue(profileSnap(ACTIVE));
    await fireAuthState(sdkUser("u7", async () => { throw authError("auth/user-disabled"); }));
    await fireAuthState(null);
    expect(mocks.currentUser).toBeNull();
    await act(async () => { await endSession("inactive"); });
    expect(mocks.clearClientMonthCache).toHaveBeenCalledWith({ uid: "u7" });
    expect(location.replace).toHaveBeenCalledWith("/login?session=inactive");
  });

  it("endSession: 이미 같은 안내를 띄운 로그인 화면이면 다시 옮기지 않는다(되풀이 이동 방지)", async () => {
    location.pathname = "/login";
    location.search = "?session=expired";
    await act(async () => { await endSession("expired"); });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(location.replace).not.toHaveBeenCalled();

    // 이유가 다르면 옮긴다.
    await act(async () => { await endSession("inactive"); });
    expect(location.replace).toHaveBeenCalledWith("/login?session=inactive");
  });
});
