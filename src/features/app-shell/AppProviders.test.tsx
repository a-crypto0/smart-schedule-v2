// @vitest-environment jsdom
// src/features/app-shell/AppProviders.test.tsx
// 루트 틀이 읽히기만 하면 ① 로그아웃·비활성 계정 끊기가 그 사람의 달력 대상자-월 캐시를 지우고(A4-006)
// ② 구독 실패가 한 줄 토스트로 보이고 — lib·utils가 services·UI 라이브러리를 import하지 않게 뒤집은 뒤에도(A4-024) —
// ③ 끝난 세션(로그인 만료·계정 사용 중지)이 안내 한 번 뒤 로그아웃·로그인 화면으로 이어진다(사용자 결정 2026-11-18).
// 캐시는 진짜 모듈(`services/client-month-cache`)을 쓴다 — jsdom에는 IndexedDB가 없어 메모리 캐시다.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` }),
  getDoc: mocks.getDoc,
}));
vi.mock("@/lib/firebase", () => ({
  auth: { get currentUser() { return mocks.currentUser; } },
  db: {},
  clearFirestoreCache: vi.fn(async () => {}),
}));
vi.mock("react-hot-toast", () => ({ default: { error: mocks.toastError } }));

import { useAuth } from "@/lib/auth-context";
import { notifySessionEnded } from "@/lib/session-end";
import { readCachedClientMonths, writeCachedClientMonth } from "@/services/client-month-cache";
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

beforeEach(async () => {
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

  it("비활성 계정을 끊을 때도 지워진다 — 열어 둔 세션이면 '사용 중지'도 알린다", async () => {
    expect(await cachedFor("u1")).toBe(1);
    await signIn("u1", false);
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(await cachedFor("u1")).toBe(0);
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
