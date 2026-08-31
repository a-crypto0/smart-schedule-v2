// src/server/ai/anthropicClient.ts
// Claude API 클라이언트 — **서버 전용 경계**.
//
// ⚠️ `ANTHROPIC_API_KEY`는 절대 브라우저로 나가면 안 된다. Next.js에서 클라이언트로 새는
// 유일한 경로는 `NEXT_PUBLIC_` 접두사이므로, 이 키에는 그 접두사를 쓰지 않는다.
// 이 모듈을 `@/features`나 `@/components`에서 import하면 그 순간 번들에 들어간다 —
// 아키텍처 경계 테스트가 server→features 방향을 막고 있어 구조적으로도 걸린다.
//
// ⚠️ 키가 없으면 **크래시가 아니라 기능 없음**이다. 자연어 해석은 편의 기능이고,
// 근무표 자동 생성 자체는 이것 없이 완전히 동작한다. 키를 안 넣은 센터에서 앱이
// 죽거나 화면이 깨지면 안 된다.

import Anthropic from "@anthropic-ai/sdk";

/** 해석에 쓰는 모델. 값이 틀리면 런타임 400이라 상수로 못 박는다. */
export const PARSE_MODEL = "claude-opus-5";

let cached: Anthropic | null = null;

/** 키가 설정돼 있는가 — 화면이 기능을 보여줄지 정하는 신호. */
export function isAiConfigured(): boolean {
  return (process.env.ANTHROPIC_API_KEY ?? "").trim().length > 0;
}

/**
 * 클라이언트를 돌려준다. 키가 없으면 `ai-not-configured`를 던진다(500이 아니라 안내).
 * 인스턴스를 캐시하는 이유는 커넥션 재사용뿐이다 — 상태를 들고 있지 않다.
 */
export function getAnthropicClient(): Anthropic {
  const apiKey = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  if (apiKey.length === 0) throw new Error("ai-not-configured");
  cached ??= new Anthropic({ apiKey });
  return cached;
}

/** 테스트에서 캐시를 비운다. */
export function resetAnthropicClientForTest(): void {
  cached = null;
}
