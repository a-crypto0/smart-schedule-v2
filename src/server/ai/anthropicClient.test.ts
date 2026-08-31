// src/server/ai/anthropicClient.test.ts
// 키가 없을 때 **크래시가 아니라 기능 없음**이어야 한다. 자연어 해석은 편의 기능이고,
// 근무표 자동 생성 자체는 이것 없이 완전히 동작한다. 키를 안 넣은 센터에서 앱이 죽으면 안 된다.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getAnthropicClient,
  isAiConfigured,
  resetAnthropicClientForTest,
} from "@/server/ai/anthropicClient";

const ORIGINAL = process.env.ANTHROPIC_API_KEY;

beforeEach(() => {
  resetAnthropicClientForTest();
});

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = ORIGINAL;
  resetAnthropicClientForTest();
});

describe("isAiConfigured", () => {
  it("키가 없으면 false", () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect(isAiConfigured()).toBe(false);
  });

  it("빈 문자열·공백은 미설정으로 본다 — .env에 키 이름만 남은 흔한 상태다", () => {
    process.env.ANTHROPIC_API_KEY = "";
    expect(isAiConfigured()).toBe(false);
    process.env.ANTHROPIC_API_KEY = "   ";
    expect(isAiConfigured()).toBe(false);
  });

  it("값이 있으면 true", () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    expect(isAiConfigured()).toBe(true);
  });
});

describe("getAnthropicClient", () => {
  it("키가 없으면 안내 가능한 오류를 던진다 — 알 수 없는 500이 아니다", () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect(() => getAnthropicClient()).toThrow("ai-not-configured");
  });

  it("키가 있으면 같은 인스턴스를 재사용한다", () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    expect(getAnthropicClient()).toBe(getAnthropicClient());
  });
});
