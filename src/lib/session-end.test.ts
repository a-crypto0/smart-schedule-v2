// src/lib/session-end.test.ts
// 끝난 세션 통로 — 알림 등록(`onSessionEnded`)과 "정말 끝났나" 확인(`probeSessionEnd`).
// 서버의 401 `invalid-token`은 서버 쪽 실패(공개키·사용자 조회)에도 나므로, 토큰을 새로 받아 웹 SDK가 거부할 때만 끝난 세션이다
// (사용자 결정 2026-11-18, A4-012).
import { afterEach, describe, expect, it, vi } from "vitest";
import { notifySessionEnded, onSessionEnded, probeSessionEnd } from "./session-end";

const sdkError = (code: string) => Object.assign(new Error(`Firebase: Error (${code}).`), { code });

describe("onSessionEnded · notifySessionEnded", () => {
  let stop: () => void = () => {};
  afterEach(() => { stop(); });

  it("등록한 안내 하나에 이유를 넘긴다 — 다시 등록하면 바뀐다", () => {
    const first = vi.fn();
    const second = vi.fn();
    stop = onSessionEnded(first);
    notifySessionEnded("expired");
    stop = onSessionEnded(second);
    notifySessionEnded("inactive");
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith("expired");
    expect(second).toHaveBeenCalledWith("inactive");
  });

  it("해지하면 더는 받지 않는다. 등록이 없으면 조용히 지나간다", () => {
    const listener = vi.fn();
    onSessionEnded(listener)();
    expect(() => notifySessionEnded("expired")).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });

  it("옛 등록의 해지 함수는 새 등록을 지우지 않는다", () => {
    const stale = onSessionEnded(vi.fn());
    const current = vi.fn();
    stop = onSessionEnded(current);
    stale();
    notifySessionEnded("expired");
    expect(current).toHaveBeenCalledWith("expired");
  });
});

describe("probeSessionEnd", () => {
  it("토큰을 강제로 새로 받아 보고, 받아지면 세션은 살아 있다(null)", async () => {
    const getIdToken = vi.fn(async () => "fresh");
    await expect(probeSessionEnd({ getIdToken })).resolves.toBeNull();
    expect(getIdToken).toHaveBeenCalledTimes(1);
    expect(getIdToken).toHaveBeenCalledWith(true);
  });

  it.each([
    ["auth/user-token-expired", "expired"],
    ["auth/invalid-user-token", "expired"],
    ["auth/user-disabled", "inactive"],
    ["auth/network-request-failed", null],
    ["auth/internal-error", null],
  ] as const)("웹 SDK가 %s로 거부하면 %s", async (code, reason) => {
    const getIdToken = vi.fn(async () => { throw sdkError(code); });
    await expect(probeSessionEnd({ getIdToken })).resolves.toBe(reason);
  });

  it("코드 없는 실패도 끝났다고 보지 않는다 — 던지지 않는다", async () => {
    const getIdToken = vi.fn(async () => { throw new Error("offline"); });
    await expect(probeSessionEnd({ getIdToken })).resolves.toBeNull();
  });
});
