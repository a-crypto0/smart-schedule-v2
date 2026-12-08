// src/lib/auth-context.lazyFirestoreFailure.test.tsx
// @vitest-environment jsdom
// Firestore 조각을 **받지 못했을 때**(U01 · B4-007 리뷰). 지연 로드 전에는 페이지가 떴으면 Firestore도 있었다 — 이제는
// `loadFirestore()`가 실행 중에 조각을 받으므로, 불안정한 모바일 망이나 배포로 조각 이름이 바뀐 탭에서 받기가 실패할 수 있다.
// 지키는 것 셋:
//   ① 실패한 약속을 버린다(`firestoreModule = null`) — 그래야 사용자 문서 재시도·'다시 시도'(retryProfile)·다시 로그인이
//      조각을 새로 받는다. 버리지 않으면 탭이 새로 고침 전까지 'profile-load-failed'에 갇힌다.
//   ② 로그아웃·세션 끝내기는 조각을 못 받아도 끝까지 간다(`clearFirestoreCacheLazily`가 삼킨다) — 세션 끊기·등록된 정리·
//      로그인 화면 이동.
//   ③ 미리 받기(`preloadFirestore` — 로그인 화면·앱 틀)의 실패는 삼킨다 — 처리 안 된 거부를 남기지 않는다.
// 모듈 대역의 factory가 던지면 vitest는 다음 `import()`에서 factory를 다시 부른다 — 그것이 "다시 받기"다.
// 받은 모듈은 auth-context 모듈 상태에 남고 대역 결과도 남으므로, 테스트마다 모듈 등록부를 비우고 대역을 다시 건 뒤
// auth-context를 새로 불러온다(`vi.doMock` — 호이스팅되는 `vi.mock`과 달리 그때 건다).
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type FakeFirebaseUser = { uid: string };

const mocks = vi.hoisted(() => ({
  listener: null as null | ((user: FakeFirebaseUser | null) => Promise<void> | void),
  currentUser: null as FakeFirebaseUser | null,
  /** 이 수만큼 조각 받기가 실패한다(factory가 던진다). */
  failingLoads: 0,
  loadAttempts: 0,
  readUserDocument: vi.fn(),
  clearFirestoreCache: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: FakeFirebaseUser | null) => Promise<void> | void) => {
    mocks.listener = cb;
    return () => { mocks.listener = null; };
  },
  signInWithEmailAndPassword: mocks.signIn,
  signOut: mocks.signOut,
}));
vi.mock("@/lib/firebase", () => ({ auth: { get currentUser() { return mocks.currentUser; } } }));
/** Firestore 조각 대역 — 받을 때마다 불린다. 앞의 `failingLoads`번은 받기가 실패한다(망 오류·바뀐 조각 이름). */
function firestoreChunk() {
  mocks.loadAttempts += 1;
  if (mocks.failingLoads > 0) {
    mocks.failingLoads -= 1;
    throw new TypeError("Failed to fetch dynamically imported module");
  }
  return { getUserDocument: mocks.readUserDocument, clearFirestoreCache: mocks.clearFirestoreCache };
}

type AuthModule = typeof import("./auth-context");

const ACTIVE = { exists: () => true, data: () => ({ name: "김지원", roles: ["worker"], isActive: true }) };

let authModule: AuthModule;
let api: ReturnType<AuthModule["useAuth"]> | null = null;
let location: { pathname: string; search: string; replace: ReturnType<typeof vi.fn> };
const originalLocation = window.location;

function Probe() {
  api = authModule.useAuth();
  const { user, loading, authError } = api;
  return <p data-testid="state">{loading ? "loading" : user ? `user:${user.uid}` : `none:${authError ?? "-"}`}</p>;
}

const state = () => screen.getByTestId("state").textContent;

/** 재시도 간격(첫 시도 + 2회)을 다 흘려보낸다. */
async function settleRetries<T>(pending: Promise<T> | T): Promise<T> {
  const retryWindowMs = authModule.PROFILE_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0) + 10;
  await vi.advanceTimersByTimeAsync(retryWindowMs);
  return pending;
}

async function restoreSession(uid: string) {
  mocks.currentUser = { uid };
  await act(async () => { await settleRetries(mocks.listener?.({ uid })); });
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  mocks.listener = null;
  mocks.currentUser = null;
  mocks.failingLoads = 0;
  mocks.loadAttempts = 0;
  mocks.signOut.mockResolvedValue(undefined);
  mocks.clearFirestoreCache.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  location = { pathname: "/dashboard", search: "", replace: vi.fn() };
  Object.defineProperty(window, "location", { value: location, configurable: true });
  // 받은(또는 받다 실패한) Firestore 약속은 auth-context 모듈 상태다 — 테스트마다 새 모듈로 시작한다.
  // 대역도 다시 건다 — 한 번 받은 대역 결과는 모듈 등록부를 비워도 남는다.
  vi.resetModules();
  vi.doMock("@/lib/firestore", firestoreChunk);
  authModule = await import("./auth-context");
  render(<authModule.AuthProvider><Probe /></authModule.AuthProvider>);
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
  vi.useRealTimers();
  vi.restoreAllMocks();
  api = null;
});

describe("auth-context — Firestore 조각을 받지 못할 때(U01 리뷰)", () => {
  it("조각을 한 번 못 받아도 사용자 문서 재시도가 조각을 새로 받아 회복한다", async () => {
    mocks.failingLoads = 1;
    mocks.readUserDocument.mockResolvedValue(ACTIVE);
    await restoreSession("u1");
    expect(state()).toBe("user:u1");
    expect(mocks.loadAttempts).toBe(2);
    expect(mocks.readUserDocument).toHaveBeenCalledTimes(1);
  });

  it("세 번 다 못 받으면 'profile-load-failed'로 남고, '다시 시도'가 조각을 새로 받아 사용자를 불러온다", async () => {
    mocks.failingLoads = authModule.PROFILE_RETRY_DELAYS_MS.length + 1;
    mocks.readUserDocument.mockResolvedValue(ACTIVE);
    await restoreSession("u1");
    expect(state()).toBe("none:profile-load-failed");
    expect(mocks.loadAttempts).toBe(authModule.PROFILE_RETRY_DELAYS_MS.length + 1);
    expect(mocks.readUserDocument).not.toHaveBeenCalled();
    // 세션은 살아 있다 — 끊지 않는다.
    expect(mocks.signOut).not.toHaveBeenCalled();

    // 망이 돌아왔다 — '다시 시도'(AppShellAuthError).
    await act(async () => { await api!.retryProfile(); });
    expect(state()).toBe("user:u1");
    expect(mocks.loadAttempts).toBe(authModule.PROFILE_RETRY_DELAYS_MS.length + 2);
    expect(mocks.readUserDocument).toHaveBeenCalledWith("u1");
  });

  it("로그인 중에 조각을 못 받으면 'profile-load-failed'로 실패하고, 다시 로그인하면 조각을 새로 받는다", async () => {
    await act(async () => { await mocks.listener?.(null); });
    mocks.failingLoads = Number.POSITIVE_INFINITY;
    mocks.signIn.mockResolvedValue({ user: { uid: "u2" } });
    mocks.readUserDocument.mockResolvedValue(ACTIVE);

    let failure: unknown;
    await act(async () => {
      await settleRetries(api!.login("worker2", "pw").catch((error: unknown) => { failure = error; }));
    });
    // 조각 오류가 그대로 새지 않고 로그인 화면이 아는 이유로 바뀐다(미리 받기 실패는 삼킨다 — 처리 안 된 거부 없음).
    expect(failure).toBeInstanceOf(authModule.AuthProfileLoadError);
    expect((failure as InstanceType<AuthModule["AuthProfileLoadError"]>).reason).toBe("profile-load-failed");
    expect(state()).toBe("none:profile-load-failed");

    mocks.failingLoads = 0;
    const attemptsBefore = mocks.loadAttempts;
    await act(async () => { await settleRetries(api!.login("worker2", "pw").catch(() => {})); });
    expect(state()).toBe("user:u2");
    expect(mocks.loadAttempts).toBe(attemptsBefore + 1);
  });

  it("로그인 화면이 미리 받다 실패해도 처리 안 된 거부를 남기지 않고, 로그인할 때 조각을 새로 받는다", async () => {
    await act(async () => { await mocks.listener?.(null); });
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    // 처리 안 된 거부는 마이크로태스크가 다 빈 뒤(태스크 사이)에 알려진다 — 이 구간만 진짜 시계로 태스크 두 번을 흘려보낸다.
    vi.useRealTimers();
    try {
      mocks.failingLoads = 1;
      authModule.preloadFirestore(); // LoginPage가 그린 뒤 부른다
      for (let i = 0; i < 2; i += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
      expect(mocks.loadAttempts).toBe(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
      vi.useFakeTimers();
    }

    mocks.signIn.mockResolvedValue({ user: { uid: "u5" } });
    mocks.readUserDocument.mockResolvedValue(ACTIVE);
    await act(async () => { await settleRetries(api!.login("worker5", "pw").catch(() => {})); });
    expect(state()).toBe("user:u5");
    expect(mocks.loadAttempts).toBe(2);
  });

  it("조각을 못 받는 채로 로그아웃해도 세션을 끊고, 등록된 정리를 돌리고, 로그인 화면으로 간다", async () => {
    mocks.failingLoads = Number.POSITIVE_INFINITY;
    await restoreSession("u3");
    expect(state()).toBe("none:profile-load-failed");
    const cleanupFn = vi.fn();
    const stop = authModule.registerLogoutCleanup(cleanupFn);

    // '로그아웃하고 다시 로그인'(AppShellAuthError) — 캐시 비우기가 조각을 다시 받다가 실패한다.
    const attemptsBefore = mocks.loadAttempts;
    await act(async () => { await api!.logout(); });
    stop();
    expect(mocks.loadAttempts).toBe(attemptsBefore + 1);
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(cleanupFn).toHaveBeenCalledWith({ uid: "u3" });
    expect(mocks.clearFirestoreCache).not.toHaveBeenCalled();
    expect(location.replace).toHaveBeenCalledWith("/login");
  });

  it("조각을 못 받는 채로 끝난 세션을 마무리해도(endSession) 끝까지 간다", async () => {
    mocks.failingLoads = Number.POSITIVE_INFINITY;
    await restoreSession("u4");
    const cleanupFn = vi.fn();
    const stop = authModule.registerLogoutCleanup(cleanupFn);

    await act(async () => { await authModule.endSession("expired"); });
    stop();
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(cleanupFn).toHaveBeenCalledWith({ uid: "u4" });
    expect(location.replace).toHaveBeenCalledWith("/login?session=expired");
  });
});
