// src/features/app-shell/sessionEndNotice.test.ts
// 끝난 세션 안내 — 한꺼번에 실패한 요청이 각각 알려도 안내·로그아웃은 한 번(사용자 결정 2026-11-18, A4-012).
import { describe, expect, it, vi } from "vitest";

vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ endSession: vi.fn(async () => {}) }));

import { createSessionEndHandler, SESSION_END_QUIET_MS } from "./sessionEndNotice";

function setup() {
  let now = 1_000_000;
  const notice = vi.fn();
  const end = vi.fn(async () => {});
  const handle = createSessionEndHandler({ notice, end, now: () => now });
  return { notice, end, handle, advance: (ms: number) => { now += ms; } };
}

describe("createSessionEndHandler", () => {
  it("만료면 '로그인이 만료' 안내를 보이고 로그아웃(→ 로그인 화면)을 부른다", () => {
    const { notice, end, handle } = setup();
    handle("expired");
    expect(notice).toHaveBeenCalledWith("로그인이 만료되었습니다. 다시 로그인해 주세요.");
    expect(end).toHaveBeenCalledWith("expired");
  });

  it("사용 중지면 '관리자에게 문의' 안내", () => {
    const { notice, end, handle } = setup();
    handle("inactive");
    expect(notice).toHaveBeenCalledWith("계정이 사용 중지되었습니다. 관리자에게 문의하세요.");
    expect(end).toHaveBeenCalledWith("inactive");
  });

  it("동시에 여러 요청이 실패해 여러 번 알려도 안내·로그아웃은 한 번 — 처음 온 이유를 쓴다", () => {
    const { notice, end, handle } = setup();
    handle("expired");
    handle("expired");
    handle("inactive");
    handle("expired");
    expect(notice).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith("expired");
  });

  it("조용한 시간이 지나면 다시 알린다 — 같은 화면에서 다시 로그인한 뒤의 다음 만료", () => {
    const { notice, end, handle, advance } = setup();
    handle("expired");
    advance(SESSION_END_QUIET_MS - 1);
    handle("expired");
    expect(notice).toHaveBeenCalledTimes(1);
    advance(1);
    handle("inactive");
    expect(notice).toHaveBeenCalledTimes(2);
    expect(end).toHaveBeenLastCalledWith("inactive");
  });

  it("로그아웃이 실패해도 던지지 않고 남긴다 — 안내는 이미 보였다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const notice = vi.fn();
    const failure = new Error("signOut failed");
    const handle = createSessionEndHandler({ notice, end: async () => { throw failure; }, now: () => 0 });
    expect(() => handle("expired")).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(error).toHaveBeenCalledWith("끝난 세션 정리 실패:", failure);
    error.mockRestore();
  });
});
