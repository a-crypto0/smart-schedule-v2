// src/features/access/ChangePasswordPage.test.tsx
// @vitest-environment jsdom
// 강제 비밀번호 변경 화면 — 서버가 최근 로그인을 요구하면(B5-005) 막다른 화면이 되지 않게 다시 로그인할
// 길을 보이고, 바꾼 뒤에는 새 비밀번호로 다시 로그인해 폐기된 토큰을 새 토큰으로 바꾼다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RECENT_LOGIN_REQUIRED_MESSAGE } from "@/domain/access/recentLogin";

const mocks = vi.hoisted(() => ({
  changeOwnPassword: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  refreshUser: vi.fn(),
  replace: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({
    user: { uid: "u1", name: "김지원", loginId: "worker1", mustChangePassword: true },
    loading: false,
    login: mocks.login,
    logout: mocks.logout,
    refreshUser: mocks.refreshUser,
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("@/services/account.service", () => ({ changeOwnPassword: mocks.changeOwnPassword }));
vi.mock("react-hot-toast", () => ({ default: { error: mocks.toastError, success: mocks.toastSuccess } }));

const { ChangePasswordPage } = await import("./ChangePasswordPage");

function submit(password = "새비밀번호12") {
  render(<ChangePasswordPage />);
  fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경하고 시작하기" }));
}

describe("ChangePasswordPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.changeOwnPassword.mockResolvedValue(undefined);
    mocks.login.mockResolvedValue(undefined);
    mocks.refreshUser.mockResolvedValue(undefined);
    mocks.logout.mockResolvedValue(undefined);
  });
  afterEach(() => { cleanup(); });

  it("바꾼 뒤 새 비밀번호로 다시 로그인하고 앱으로 간다", async () => {
    submit();
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
    expect(mocks.changeOwnPassword).toHaveBeenCalledWith("새비밀번호12");
    expect(mocks.login).toHaveBeenCalledWith("worker1", "새비밀번호12");
    expect(mocks.login.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.changeOwnPassword.mock.invocationCallOrder[0]);
    expect(mocks.refreshUser).not.toHaveBeenCalled();
  });

  it("다시 로그인이 실패해도 변경은 끝났으므로 사용자 문서만 다시 읽고 넘어간다", async () => {
    mocks.login.mockRejectedValue(new Error("auth/network-request-failed"));
    submit();
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
    expect(mocks.refreshUser).toHaveBeenCalledTimes(1);
  });

  it("비밀번호는 바뀌고 기록만 실패하면(E69) 새 비밀번호로 다시 로그인하고 '바뀌었다'고 알린다", async () => {
    mocks.changeOwnPassword.mockRejectedValue(new Error("password-changed-record-failed"));
    submit();
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("비밀번호는 바뀌었습니다");
    expect(status.textContent).toContain("한 번 더 바꾸라고 나올 수 있습니다");
    expect(mocks.login).toHaveBeenCalledWith("worker1", "새비밀번호12");
    expect(mocks.toastSuccess).toHaveBeenCalledWith(expect.stringContaining("비밀번호는 바뀌었습니다"), { duration: 8000 });
    expect(mocks.toastError).not.toHaveBeenCalled();
    // 임시 표시가 남은 사용자(이 모의)는 이 화면에 남는다 — 앱으로 보냈다가 되돌아오지 않는다.
    expect(mocks.replace).not.toHaveBeenCalledWith("/dashboard");
    expect((screen.getByLabelText("새 비밀번호") as HTMLInputElement).value).toBe("");
  });

  it("오래된 로그인이면 안내와 '다시 로그인' 단추를 보인다 — 코드 문자열을 그대로 보이지 않는다", async () => {
    mocks.changeOwnPassword.mockRejectedValue(new Error("recent-login-required"));
    submit();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(RECENT_LOGIN_REQUIRED_MESSAGE);
    expect(mocks.toastError).toHaveBeenCalledWith(RECENT_LOGIN_REQUIRED_MESSAGE);
    expect(mocks.replace).not.toHaveBeenCalledWith("/dashboard");

    fireEvent.click(screen.getByRole("button", { name: "로그아웃하고 다시 로그인" }));
    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });

  it("그 밖의 거부는 한국어 안내만 띄우고 폼을 유지한다", async () => {
    mocks.changeOwnPassword.mockRejectedValue(new Error("rate-limit-exceeded"));
    submit();
    await vi.waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("변경 시도가 너무 잦습니다. 잠시 후 다시 시도해 주세요."));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

// 비밀번호 변경 화면의 틀(제목·바닥 로그아웃)·검증·저장 중 표시 — AuthShell로 묶기 전 동작 고정(A6-076).
describe("ChangePasswordPage 틀과 검증", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.logout.mockResolvedValue(undefined);
  });
  afterEach(() => { cleanup(); });

  it("제목·안내와 바닥의 로그아웃 단추를 보인다", async () => {
    render(<ChangePasswordPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("비밀번호 변경");
    expect(screen.getByText(/처음 로그인하셨습니다/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/login"));
    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });

  it("6자 미만·불일치를 칸마다 안내하고 바꾸지 않는다", () => {
    render(<ChangePasswordPage />);
    expect((screen.getByLabelText("새 비밀번호") as HTMLInputElement).placeholder).toBe("6자 이상");
    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: "12345" } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: "12346" } });
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경하고 시작하기" }));
    expect(screen.getByText("비밀번호는 6자 이상이어야 합니다.")).toBeTruthy();
    expect(screen.getByText("비밀번호가 일치하지 않습니다.")).toBeTruthy();
    expect(mocks.changeOwnPassword).not.toHaveBeenCalled();
  });

  it("서버가 길이를 거부하면 6~128자 안내를 띄운다", async () => {
    mocks.changeOwnPassword.mockRejectedValue(new Error("invalid-password"));
    submit();
    await vi.waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("비밀번호는 6자 이상 128자 이하로 입력해 주세요."));
  });

  it("바꾸는 동안 '변경 중...'으로 막힌다", () => {
    mocks.changeOwnPassword.mockImplementation(() => new Promise(() => {}));
    submit();
    expect((screen.getByRole("button", { name: /변경 중/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
