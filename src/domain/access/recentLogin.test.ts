// src/domain/access/recentLogin.test.ts
import { describe, expect, it } from "vitest";
import { isRecentLogin, RECENT_LOGIN_MAX_AGE_MINUTES } from "./recentLogin";

const NOW = Date.parse("2026-11-10T03:00:00.000Z");
const seconds = (ms: number) => Math.floor(ms / 1000);

describe("isRecentLogin", () => {
  it("문턱 안이면 참, 넘으면 거짓", () => {
    const limit = RECENT_LOGIN_MAX_AGE_MINUTES * 60 * 1000;
    expect(isRecentLogin(seconds(NOW - 60_000), NOW)).toBe(true);
    expect(isRecentLogin(seconds(NOW - limit), NOW)).toBe(true);
    expect(isRecentLogin(seconds(NOW - limit) - 1, NOW)).toBe(false);
    expect(isRecentLogin(seconds(NOW - 24 * 60 * 60 * 1000), NOW)).toBe(false);
  });

  it("문턱은 5~10분 사이다(Firebase 기준 5분, 고령 사용자 입력 시간을 위해 넓힘)", () => {
    expect(RECENT_LOGIN_MAX_AGE_MINUTES).toBeGreaterThanOrEqual(5);
    expect(RECENT_LOGIN_MAX_AGE_MINUTES).toBeLessThanOrEqual(10);
  });

  it("시계 차이로 조금 미래인 토큰은 허용하고, 크게 미래면 막는다", () => {
    expect(isRecentLogin(seconds(NOW + 30_000), NOW)).toBe(true);
    expect(isRecentLogin(seconds(NOW + 10 * 60_000), NOW)).toBe(false);
  });

  it("값이 없거나 숫자가 아니면 최근이 아니다(확인할 수 없으면 막는다)", () => {
    for (const value of [undefined, null, "1762000000", Number.NaN]) {
      expect(isRecentLogin(value, NOW)).toBe(false);
    }
  });
});
