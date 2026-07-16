import type { NextRequest } from "next/server";

export const MAX_API_REQUEST_BODY_BYTES = 512 * 1024;

export function assertApiRequestBodySize(raw: string, maxBytes = MAX_API_REQUEST_BODY_BYTES): void {
  if (new TextEncoder().encode(raw).byteLength > maxBytes) throw new Error("request-too-large");
}

/** Content-Length와 실제 UTF-8 바이트를 모두 검사해 chunked 요청도 제한한다. */
export async function readJsonBody(request: NextRequest, maxBytes = MAX_API_REQUEST_BODY_BYTES) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) throw new Error("request-too-large");
  // 라우트 통합 테스트와 일부 어댑터는 Web Request의 json()만 제공한다.
  if (typeof request.text !== "function") return request.json();
  const raw = await request.text();
  assertApiRequestBodySize(raw, maxBytes);
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("invalid-json");
  }
}
