// src/domain/access/sessionEnd.test.ts
// 끝난 세션 판정표 — 다시 로그인해야만 풀리는 실패만 고르고, 보통 권한 거부·임시 비밀번호·최근 로그인은 고르지 않는다
// (사용자 결정 2026-11-18). 여기서 고른 것은 화면이 로그아웃까지 시키므로, 넓게 잡으면 일하던 사람을 쫓아낸다.
import { describe, expect, it } from "vitest";
import {
  apiCodeForSessionEnd,
  loginPathForSessionEnd,
  SESSION_END_MESSAGES,
  sessionEndReasonFromApi,
  sessionEndReasonFromAuthError,
  sessionEndReasonFromSearch,
} from "./sessionEnd";

describe("sessionEndReasonFromApi", () => {
  it.each([
    [401, "invalid-token", "expired"],
    [401, "missing-token", "expired"],
    [403, "active-user-required", "inactive"],
  ] as const)("%i %s → %s", (status, code, reason) => {
    expect(sessionEndReasonFromApi(status, code)).toBe(reason);
  });

  it.each([
    [403, "admin-required"],
    [403, "editor-required"],
    [403, "unassigned-client"],
    [403, "worker-required"],
    [403, "scenario-forbidden"],
    [403, "must-change-password"],
    [403, "recent-login-required"],
    [401, undefined],
    [401, "Internal server error"],
    [403, undefined],
    [500, "invalid-token"],
    [400, "active-user-required"],
    [409, "schedule-busy"],
    [429, "rate-limit-exceeded"],
  ])("%i %s → 세션은 살아 있다", (status, code) => {
    expect(sessionEndReasonFromApi(status, code)).toBeNull();
  });
});

describe("sessionEndReasonFromAuthError", () => {
  it.each([
    ["auth/user-token-expired", "expired"],
    ["auth/invalid-user-token", "expired"],
    ["auth/user-disabled", "inactive"],
  ] as const)("%s → %s", (code, reason) => {
    expect(sessionEndReasonFromAuthError(Object.assign(new Error(code), { code }))).toBe(reason);
  });

  it.each([
    ["auth/network-request-failed"],
    ["auth/too-many-requests"],
    ["auth/internal-error"],
  ])("%s → 세션이 끝났다고 볼 수 없다", (code) => {
    expect(sessionEndReasonFromAuthError(Object.assign(new Error(code), { code }))).toBeNull();
  });

  it("코드가 없는 오류·값은 null", () => {
    expect(sessionEndReasonFromAuthError(new Error("offline"))).toBeNull();
    expect(sessionEndReasonFromAuthError(null)).toBeNull();
    expect(sessionEndReasonFromAuthError("auth/user-disabled")).toBeNull();
  });
});

describe("안내·주소", () => {
  it("안내 문구는 짧고 할 일을 말한다", () => {
    expect(SESSION_END_MESSAGES.expired).toBe("로그인이 만료되었습니다. 다시 로그인해 주세요.");
    expect(SESSION_END_MESSAGES.inactive).toBe("계정이 사용 중지되었습니다. 관리자에게 문의하세요.");
  });

  it("화면 쪽 코드는 서버 코드와 같다 — 기존 오류 번역표가 그대로 읽는다", () => {
    expect(apiCodeForSessionEnd("expired")).toBe("invalid-token");
    expect(apiCodeForSessionEnd("inactive")).toBe("active-user-required");
  });

  it("로그인 화면 주소에 이유를 싣고 다시 읽는다", () => {
    expect(loginPathForSessionEnd("expired")).toBe("/login?session=expired");
    expect(loginPathForSessionEnd("inactive")).toBe("/login?session=inactive");
    expect(sessionEndReasonFromSearch("?session=expired")).toBe("expired");
    expect(sessionEndReasonFromSearch("?x=1&session=inactive")).toBe("inactive");
    expect(sessionEndReasonFromSearch("?session=hacked")).toBeNull();
    expect(sessionEndReasonFromSearch("")).toBeNull();
  });
});
