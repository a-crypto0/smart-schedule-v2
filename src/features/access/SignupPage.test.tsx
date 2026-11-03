// @vitest-environment jsdom
// src/features/access/SignupPage.test.tsx
// 가입 화면의 서버 거부 안내 — 대기·일일 상한(429)을 "잠시 후 다시" 일반 문구가 아니라 할 일로 알린다.
import { fireEvent, render, screen } from "@testing-library/react";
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
    ["signup-paused", "승인을 기다리는 가입 신청이 많아 지금은 받지 않습니다. 센터 관리자에게 문의해주세요."],
    ["signup-daily-limit", "오늘은 가입 신청을 더 받을 수 없습니다. 내일 다시 시도하거나 센터 관리자에게 문의해주세요."],
    ["rate-limit-exceeded", "요청이 너무 많습니다. 잠시 후 다시 시도해주세요."],
  ])("%s를 한국어 안내로 바꾼다", async (code, message) => {
    requestSignup.mockRejectedValue(new Error(code));
    submitValidForm();

    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(requestSignup).toHaveBeenCalledWith({ loginId: "newbie1", password: "secret12", name: "홍길동" });
  });
});
