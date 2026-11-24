// @vitest-environment jsdom
// src/lib/session-hint.test.ts
// 세션 표시(사용자 결정 2026-11-24) — 첫 페인트 전 부트 스크립트가 저장값을 <html> 속성으로 옮기고, 저장소를 못 쓰면 표시 없이(안전한 기본값) 넘어간다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSessionHint, markSessionHint, SESSION_HINT_BOOT_SCRIPT, SESSION_HINT_STORAGE_KEY, SESSION_HINT_STYLE } from "./session-hint";

/** 루트 레이아웃의 인라인 스크립트처럼 전역에서 돈다. */
const runBootScript = () => new Function(SESSION_HINT_BOOT_SCRIPT)();
const hinted = () => document.documentElement.hasAttribute("data-session-hint");

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute("data-session-hint");
});

describe("세션 표시 — 부트 스크립트", () => {
  it("로그인 사용자를 확인한 브라우저는 다음 첫 로드에 <html data-session-hint>가 붙는다", () => {
    markSessionHint();
    expect(localStorage.getItem(SESSION_HINT_STORAGE_KEY)).toBe("1");
    runBootScript();
    expect(hinted()).toBe(true);
  });

  it("표시가 없거나 지웠으면 붙지 않는다", () => {
    runBootScript();
    expect(hinted()).toBe(false);
    markSessionHint();
    clearSessionHint();
    runBootScript();
    expect(hinted()).toBe(false);
  });

  it("저장값이 '1'이 아니면 표시로 보지 않는다", () => {
    localStorage.setItem(SESSION_HINT_STORAGE_KEY, "true");
    runBootScript();
    expect(hinted()).toBe(false);
  });

  it("저장소를 못 쓰면(사생활 보호 모드·차단) 오류 없이 표시 없이 — 가운데 준비 표시가 기본값이다", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("denied", "SecurityError"); });
    expect(runBootScript).not.toThrow();
    expect(hinted()).toBe(false);
  });
});

describe("세션 표시 — 남기기·지우기", () => {
  it("저장소에 못 써도 로그인 흐름을 막지 않는다", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("quota", "QuotaExceededError"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new DOMException("denied", "SecurityError"); });
    expect(markSessionHint).not.toThrow();
    expect(clearSessionHint).not.toThrow();
  });

  it("CSS는 표시가 없으면 뼈대를, 있으면 준비 표시를 감춘다", () => {
    expect(SESSION_HINT_STYLE).toBe(
      'html:not([data-session-hint]) [data-session-pending="skeleton"],html[data-session-hint] [data-session-pending="neutral"]{display:none}',
    );
  });
});
