// src/features/app-shell/AppProviders.test.tsx
// @vitest-environment jsdom
// 루트 틀이 읽히기만 하면 ① 로그아웃·비활성 계정 끊기가 그 사람의 달력 대상자-월 캐시를 지우고(A4-006)
// ② 구독 실패가 한 줄 토스트로 보이고 — lib·utils가 services·UI 라이브러리를 import하지 않게 뒤집은 뒤에도(A4-024) —
// ③ 끝난 세션(로그인 만료·계정 사용 중지)이 안내 한 번 뒤 로그아웃·로그인 화면으로 이어진다(사용자 결정 2026-11-18).
// ④ 로그아웃하면 이 탭의 이월 요약(sessionStorage `historical-…`)도 지운다(설계 D8-06 · 실행 목록 E59 ④).
// 캐시는 진짜 모듈(`services/client-month-cache`)을 쓴다 — jsdom에는 IndexedDB가 없어 메모리 IndexedDB 대역
// (`services/fakeClientMonthIndexedDb`)을 끼우고, 디스크에 남은 항목을 직접 본다(메모리 층은 로그아웃 때 늘 비워져 uid를 빠뜨려도 0이 나온다).
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type FakeFirebaseUser = { uid: string };

const mocks = vi.hoisted(() => ({
  listener: null as null | ((user: FakeFirebaseUser | null) => Promise<void> | void),
  currentUser: null as FakeFirebaseUser | null,
  getDoc: vi.fn(),
  toastError: vi.fn(),
  signOut: vi.fn(async () => {}),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: FakeFirebaseUser | null) => Promise<void> | void) => {
    mocks.listener = cb;
    return () => { mocks.listener = null; };
  },
  signInWithEmailAndPassword: vi.fn(),
  signOut: mocks.signOut,
}));
vi.mock("@/lib/firebase", () => ({
  auth: { get currentUser() { return mocks.currentUser; } },
}));
vi.mock("@/lib/firestore", () => ({
  getUserDocument: (uid: string) => mocks.getDoc({ path: `users/${uid}` }),
  clearFirestoreCache: vi.fn(async () => {}),
}));
vi.mock("react-hot-toast", () => ({ default: { error: mocks.toastError } }));

import { useAuth } from "@/lib/auth-context";
import { notifySessionEnded } from "@/lib/session-end";
import { readCachedClientMonths, writeCachedClientMonth } from "@/services/client-month-cache";
import { installFakeClientMonthIndexedDb } from "@/services/fakeClientMonthIndexedDb";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { AppProviders } from "./AppProviders";

let api: ReturnType<typeof useAuth> | null = null;
function Probe() {
  api = useAuth();
  return <p data-testid="state">{api.user ? `user:${api.user.uid}` : "none"}</p>;
}

const profile = (isActive: boolean) => ({ exists: () => true, data: () => ({ name: "김지원", roles: ["worker"], isActive }) });

async function signIn(uid: string, isActive = true) {
  mocks.getDoc.mockResolvedValue(profile(isActive));
  mocks.currentUser = { uid };
  await act(async () => { await mocks.listener?.({ uid }); });
}

async function cachedFor(uid: string): Promise<number> {
  return (await readCachedClientMonths(uid, "2026-03", ["c1"])).size;
}

let disk: ReturnType<typeof installFakeClientMonthIndexedDb>;
beforeAll(() => {
  disk = installFakeClientMonthIndexedDb();
});

beforeEach(async () => {
  disk.rows.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await writeCachedClientMonth("u1", "c1", "2026-03", { stamp: "s", schedules: [] });
  render(<AppProviders><Probe /></AppProviders>);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mocks.toastError.mockReset();
  api = null;
});

describe("AppProviders — 로그아웃 정리 등록(A4-006·A4-024)", () => {
  it("로그아웃하면 그 사람의 대상자-월 캐시가 지워진다", async () => {
    await signIn("u1");
    expect(screen.getByTestId("state").textContent).toBe("user:u1");
    expect(await cachedFor("u1")).toBe(1);
    // 마지막의 window.location.replace("/login")은 jsdom이 구현하지 않는다(콘솔 경고만).
    await act(async () => { await api!.logout(); });
    expect(await cachedFor("u1")).toBe(0);
  });

  it("로그아웃 뒤 이 브라우저 디스크(IndexedDB)에 그 사람의 대상자-월 캐시가 0건이다 — 다른 사람 것은 남는다 (B5-009)", async () => {
    await writeCachedClientMonth("u2", "c1", "2026-03", { stamp: "s", schedules: [] });
    expect(disk.storedKeys()).toEqual(["u1:c1:2026-03", "u2:c1:2026-03"]);
    await signIn("u1");
    await act(async () => { await api!.logout(); });
    expect(disk.storedKeys()).toEqual(["u2:c1:2026-03"]);
  });

  it("로그아웃하면 이 탭의 이월 요약(historical-…)이 지워지고 다른 탭 저장값은 남는다", async () => {
    window.sessionStorage.setItem("historical-u1-worker-2026-03", "{}");
    window.sessionStorage.setItem("calendar-view", "month");
    await signIn("u1");
    await act(async () => { await api!.logout(); });
    expect(window.sessionStorage.getItem("historical-u1-worker-2026-03")).toBeNull();
    expect(window.sessionStorage.getItem("calendar-view")).toBe("month");
    window.sessionStorage.clear();
  });

  it("비활성 계정을 끊을 때도 지워진다(디스크까지) — 열어 둔 세션이면 '사용 중지'도 알린다", async () => {
    expect(await cachedFor("u1")).toBe(1);
    expect(disk.storedKeys()).toEqual(["u1:c1:2026-03"]);
    await signIn("u1", false);
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(await cachedFor("u1")).toBe(0);
    expect(disk.storedKeys()).toEqual([]);
    expect(mocks.toastError).toHaveBeenCalledWith("계정이 사용 중지되었습니다. 관리자에게 문의하세요.", { id: "session-ended" });
  });
});

describe("AppProviders — 구독 실패 안내 등록(A4-024)", () => {
  it("서비스가 올린 구독 실패를 고정 id 토스트 한 줄로 보인다(종전 문구 그대로)", () => {
    const err = new Error("denied");
    notifySubscriptionError("subscribeX", err);
    expect(console.error).toHaveBeenCalledWith("구독 오류(subscribeX):", err);
    expect(mocks.toastError).toHaveBeenCalledWith(
      "데이터를 실시간으로 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.",
      { id: "subscription-error" },
    );
  });
});

describe("AppProviders — 끝난 세션 안내 등록(A4-012)", () => {
  const originalLocation = window.location;
  let location: { pathname: string; search: string; replace: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    // 앞선 테스트가 띄운 안내와 떨어뜨린다(같은 모듈의 안내는 잠깐 동안 한 번만 보인다).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3_600_000);
    location = { pathname: "/dashboard", search: "", replace: vi.fn() };
    Object.defineProperty(window, "location", { value: location, configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
    vi.useRealTimers();
  });

  it("여러 요청이 한꺼번에 알려도 안내 한 번 → 로그아웃 → 그 사람의 캐시 정리 → 이유를 실은 로그인 화면", async () => {
    await signIn("u1");
    expect(await cachedFor("u1")).toBe(1);
    mocks.signOut.mockClear();

    await act(async () => {
      notifySessionEnded("expired");
      notifySessionEnded("expired");
      notifySessionEnded("inactive");
      await vi.waitFor(() => expect(location.replace).toHaveBeenCalled());
    });

    expect(mocks.toastError).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).toHaveBeenCalledWith("로그인이 만료되었습니다. 다시 로그인해 주세요.", { id: "session-ended" });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(await cachedFor("u1")).toBe(0);
    expect(location.replace).toHaveBeenCalledTimes(1);
    expect(location.replace).toHaveBeenCalledWith("/login?session=expired");
  });
});
