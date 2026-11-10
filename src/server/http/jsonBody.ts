// src/server/http/jsonBody.ts
// API 요청 본문 읽기 — 크기 상한과 "JSON 객체" 확인.
import type { NextRequest } from "next/server";

export const MAX_API_REQUEST_BODY_BYTES = 512 * 1024;

export function assertApiRequestBodySize(raw: string, maxBytes = MAX_API_REQUEST_BODY_BYTES): void {
  if (new TextEncoder().encode(raw).byteLength > maxBytes) throw new Error("request-too-large");
}

/**
 * 모든 쓰기 라우트의 본문은 JSON **객체**다. `null`·배열·숫자·문자열이면 400(`invalid-json`)으로 끊는다 —
 * 라우트가 곧바로 구조 분해(`const { uid } = body`)하므로, 거르지 않으면 `null`이 TypeError 500이 되고
 * 그 원문이 응답에 실렸다(B5-017·A3-014).
 */
function assertJsonObject(value: unknown): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("invalid-json");
}

/** Content-Length와 실제 UTF-8 바이트를 모두 검사해 chunked 요청도 제한한다. */
export async function readJsonBody(request: NextRequest, maxBytes = MAX_API_REQUEST_BODY_BYTES) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) throw new Error("request-too-large");
  // 라우트 통합 테스트와 일부 어댑터는 Web Request의 json()만 제공한다.
  if (typeof request.text !== "function") {
    let body;
    try {
      body = await request.json();
    } catch {
      throw new Error("invalid-json");
    }
    assertJsonObject(body);
    return body;
  }
  const raw = await request.text();
  assertApiRequestBodySize(raw, maxBytes);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error("invalid-json");
  }
  assertJsonObject(body);
  return body;
}
