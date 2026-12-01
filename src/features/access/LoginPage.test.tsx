// src/features/access/LoginPage.test.tsx
// @vitest-environment jsdom
// 로그인 화면의 틀(로고·제목·카드·바닥 링크)과 제출 흐름 — 가입·비밀번호 변경 화면과 같은 틀(AuthShell)로 묶기 전 동작 고정(A6-076).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ login: vi.fn(), replace: vi.fn(), preloadFirestore: vi.fn() }));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: null, login: mocks.login }),
  preloadFirestore: mocks.preloadFirestore,
  AuthProfileLoadError: class AuthProfileLoadError extends Error {
    constructor(public reason: string) { super(reason); }
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));

const { LoginPage } = await import("./LoginPage");

beforeEach(() => {
  mocks.login.mockReset();
  mocks.replace.mockReset();
  mocks.preloadFirestore.mockReset();
});

describe("LoginPage", () => {
  it("제목·부제와 가입 링크를 보인다", () => {
    render(<LoginPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("근무표 관리");
    expect(screen.getByText("스마트 스케줄 시스템")).toBeTruthy();
    expect(screen.getByRole("link", { name: "회원가입" }).getAttribute("href")).toBe("/signup");
  });

  it("그린 뒤 Firestore를 미리 받아 둔다 — 첫 로드에는 싣지 않고 로그인 직후 사용자 문서 읽기를 기다리지 않게(U01)", () => {
    render(<LoginPage />);
    expect(mocks.preloadFirestore).toHaveBeenCalledTimes(1);
  });

  it("빈 칸으로 내면 칸마다 안내하고 로그인하지 않는다", () => {
    render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    expect(screen.getByText("아이디를 입력해주세요.")).toBeTruthy();
    expect(screen.getByText("비밀번호를 입력해주세요.")).toBeTruthy();
    expect(mocks.login).not.toHaveBeenCalled();
  });

  it("로그인하는 동안 단추가 막히고 '로그인 중...'이며, 실패하면 경고 띠를 보인다", async () => {
    let reject!: (error: Error) => void;
    mocks.login.mockImplementation(() => new Promise((_resolve, rej) => { reject = rej; }));
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText("아이디"), { target: { value: "worker1" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "secret12" } });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    const busy = screen.getByRole("button", { name: /로그인 중/ }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.querySelector(".animate-spin")).not.toBeNull();

    await act(async () => { reject(Object.assign(new Error("x"), { code: "auth/invalid-credential" })); });
    expect(screen.getByRole("alert").textContent).toBe("아이디 또는 비밀번호가 올바르지 않습니다. 아이디는 영문과 숫자로만 되어 있습니다.");
    expect((screen.getByRole("button", { name: "로그인" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

// 로그인이 끝나(만료·사용 중지) 앱이 이 화면으로 보냈으면 이유를 보인다 — 주소 `?session=…`(사용자 결정 2026-11-18, A4-012).
// 예전에는 말없이 이 화면으로 넘어와 왜 로그인해야 하는지 알 수 없었다.
describe("LoginPage — 끝난 세션 안내", () => {
  afterEach(() => { window.history.replaceState(null, "", "/"); });

  it.each([
    ["expired", "로그인이 만료되었습니다. 다시 로그인해 주세요."],
    ["inactive", "계정이 사용 중지되었습니다. 관리자에게 문의하세요."],
  ])("?session=%s면 안내 띠를 보인다", (reason, message) => {
    window.history.replaceState(null, "", `/login?session=${reason}`);
    render(<LoginPage />);
    expect(screen.getByRole("status").textContent).toBe(message);
  });

  it("이유가 없거나 모르는 값이면 띠가 없다", () => {
    window.history.replaceState(null, "", "/login?session=other");
    render(<LoginPage />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("다시 로그인을 누르면 안내 띠를 거두고 결과(오류 띠)만 보인다", async () => {
    window.history.replaceState(null, "", "/login?session=expired");
    mocks.login.mockRejectedValue(Object.assign(new Error("x"), { code: "auth/invalid-credential" }));
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText("아이디"), { target: { value: "worker1" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "secret12" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "로그인" })); });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("아이디 또는 비밀번호가 올바르지 않습니다.");
  });
});
