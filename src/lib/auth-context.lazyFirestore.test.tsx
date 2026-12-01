// src/lib/auth-context.lazyFirestore.test.tsx
// @vitest-environment jsdom
// Firestore를 **쓸 때** 불러오는가(U01 · B4-007). auth-context는 루트 틀이 모든 화면에서 읽는다 — 정적으로 import하면
// 로그인·가입·약관·설명서 첫 로드에도 Firestore SDK(≈110kB gzip)가 실렸다. 모듈 대역의 factory가 처음 불리는 순간이
// "불러온 때"다(vitest는 성공한 factory를 파일마다 한 번만 부른다 — 그래서 한 흐름으로 차례대로 본다. 받기 실패는
// auth-context.lazyFirestoreFailure.test).
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

type FakeFirebaseUser = { uid: string };

const mocks = vi.hoisted(() => ({
  listener: null as null | ((user: FakeFirebaseUser | null) => Promise<void> | void),
  currentUser: null as FakeFirebaseUser | null,
  firestoreLoads: 0,
  readUserDocument: vi.fn(),
  signIn: vi.fn(),
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: FakeFirebaseUser | null) => Promise<void> | void) => {
    mocks.listener = cb;
    return () => { mocks.listener = null; };
  },
  signInWithEmailAndPassword: mocks.signIn,
  signOut: vi.fn(async () => {}),
}));
vi.mock("@/lib/firebase", () => ({ auth: { get currentUser() { return mocks.currentUser; } } }));
vi.mock("@/lib/firestore", () => {
  mocks.firestoreLoads += 1;
  return { getUserDocument: mocks.readUserDocument, clearFirestoreCache: vi.fn(async () => {}) };
});

import { AuthProvider, useAuth } from "./auth-context";

let api: ReturnType<typeof useAuth> | null = null;
function Probe() {
  api = useAuth();
  return <p data-testid="state">{api.loading ? "loading" : api.user ? `user:${api.user.uid}` : "none"}</p>;
}

const ACTIVE = { exists: () => true, data: () => ({ name: "김지원", roles: ["worker"], isActive: true }) };

afterEach(() => { api = null; });

describe("auth-context — Firestore 지연 로드(U01)", () => {
  it("로그아웃 상태로 화면을 여는 동안은 Firestore를 불러오지 않고, 로그인할 때 불러와 사용자 문서 1건을 읽는다", async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    // 루트 틀만 그렸다 — 아직 아무것도 불러오지 않았다(정적 import였다면 이미 1).
    expect(mocks.firestoreLoads).toBe(0);

    // 세션이 없다고 확정돼도 마찬가지다(로그인·가입·약관 화면).
    await act(async () => { await mocks.listener?.(null); });
    expect(screen.getByTestId("state").textContent).toBe("none");
    expect(mocks.firestoreLoads).toBe(0);

    // 로그인 — 비밀번호 확인과 겹쳐 불러오고, 사용자 문서는 1번만 읽는다.
    mocks.readUserDocument.mockResolvedValue(ACTIVE);
    mocks.signIn.mockResolvedValue({ user: { uid: "u1" } });
    await act(async () => { await api!.login("worker1", "pw"); });
    expect(screen.getByTestId("state").textContent).toBe("user:u1");
    expect(mocks.firestoreLoads).toBe(1);
    expect(mocks.readUserDocument).toHaveBeenCalledTimes(1);
    expect(mocks.readUserDocument).toHaveBeenCalledWith("u1");
  });
});
