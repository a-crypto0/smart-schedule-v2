// src/features/access/SignupPage.test.tsx
// @vitest-environment jsdom
// 가입 화면의 서버 거부 안내 — 대기·일일 상한(429)을 "잠시 후 다시" 일반 문구가 아니라 할 일로 알린다.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestSignup = vi.fn<(input: unknown) => Promise<void>>();

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/services/signup.service", () => ({ requestSignup: (input: unknown) => requestSignup(input) }));

const { SignupPage } = await import("./SignupPage");

function submitValidForm() {
  render(<SignupPage />);
  fireEvent.change(screen.getByLabelText("이름"), { target: { value: "홍길동" } });
  fireEvent.change(screen.getByLabelText("아이디"), { target: { value: "newbie1" } });
  fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "secret12" } });
  fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "secret12" } });
  fireEvent.click(screen.getByRole("button", { name: "가입 신청" }));
}

beforeEach(() => {
  requestSignup.mockReset();
});

describe("SignupPage 서버 거부 안내", () => {
  it.each([
    ["signup-paused", "승인을 기다리는 가입 신청이 많아 지금은 받지 않습니다. 센터 관리자에게 문의해 주세요."],
    ["signup-daily-limit", "오늘은 가입 신청을 더 받을 수 없습니다. 내일 다시 시도하거나 센터 관리자에게 문의해 주세요."],
    ["rate-limit-exceeded", "요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요."],
  ])("%s를 한국어 안내로 바꾼다", async (code, message) => {
    requestSignup.mockRejectedValue(new Error(code));
    submitValidForm();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(requestSignup).toHaveBeenCalledWith({ loginId: "newbie1", password: "secret12", name: "홍길동" });
  });
});

// 가입 화면의 틀(제목·바닥 링크)·제출 중 표시·완료 화면 — AuthShell로 묶기 전 동작 고정(A6-076).
describe("SignupPage 틀과 완료 화면", () => {
  it("제목·부제와 로그인 링크를 보인다", () => {
    render(<SignupPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("회원가입");
    expect(screen.getByText("가입 신청 후 관리자 승인이 필요합니다")).toBeTruthy();
    expect(screen.getByRole("link", { name: "로그인" }).getAttribute("href")).toBe("/login");
  });

  it("신청하는 동안 '신청 중...'으로 막히고, 끝나면 완료 화면과 로그인 화면 링크를 보인다", async () => {
    let resolve!: () => void;
    requestSignup.mockImplementation(() => new Promise<void>((res) => { resolve = res; }));
    submitValidForm();
    const busy = screen.getByRole("button", { name: /신청 중/ }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    await act(async () => { resolve(); });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("가입 신청 완료");
    expect(screen.getByRole("link", { name: "로그인 화면으로" }).getAttribute("href")).toBe("/login");
  });

  it("비밀번호가 짧으면 최소 길이를 안내한다", () => {
    render(<SignupPage />);
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "12345" } });
    fireEvent.click(screen.getByRole("button", { name: "가입 신청" }));
    expect(screen.getByText("6자 이상 입력해주세요.")).toBeTruthy();
    expect((screen.getByLabelText("비밀번호") as HTMLInputElement).placeholder).toBe("6자 이상");
  });
});
