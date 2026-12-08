// src/server/ai/geminiClient.ts
// 서버 전용: API 키는 헤더로만 전달하고 제공자 오류 원문은 반환하지 않는다.
import type { ApiErrorCode } from "@/domain/shared/apiErrorCodes";

export const PARSE_MODEL = "gemini-3.5-flash-lite";
const GENERATE_URL = `https://generativelanguage.googleapis.com/v1beta/models/${PARSE_MODEL}:generateContent`;
const REFUSED_REASONS = new Set(["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "RECITATION"]);

interface StructuredJsonInput {
  system: string;
  text: string;
  schema: Record<string, unknown>;
  maxOutputTokens: number;
  invalidOutputCode: ApiErrorCode;
  refusedCode: ApiErrorCode;
}

export function isAiConfigured(): boolean {
  return (process.env.GEMINI_API_KEY ?? "").trim().length > 0;
}

export function assertAiConfigured(): void {
  if (!isAiConfigured()) throw new Error("ai-not-configured");
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** const를 enum으로 옮기고, 400을 유발한 중첩 배열 maxItems는 서버 검증에 맡긴다. */
function responseSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(responseSchema);
  if (!object(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => value.type !== "array" || key !== "maxItems").map(([key, child]) => (
    key === "const" ? ["enum", [child]] : [key, responseSchema(child)]
  )));
}

/** 제공자 본문은 노출하지 않고 확정 가능한 오류 종류만 구분한다. */
async function providerError(response: Response, signal: AbortSignal): Promise<ApiErrorCode> {
  let raw: unknown;
  try { raw = await response.json(); } catch {
    if (signal.aborted) return "ai-provider-timeout";
  }
  const error = object(raw) && object(raw.error) ? raw.error : {};
  const reasons = Array.isArray(error.details)
    ? error.details.filter(object).map((detail) => detail.reason) : [];
  let code: ApiErrorCode;
  if (response.status === 401 || reasons.includes("API_KEY_INVALID") || reasons.includes("API_KEY_EXPIRED")) {
    code = "ai-provider-key-invalid";
  } else if (response.status === 403) {
    code = "ai-provider-permission-denied";
  } else if (response.status === 400 && error.status === "FAILED_PRECONDITION") {
    code = "ai-provider-precondition-failed";
  } else if (response.status === 400) {
    code = "ai-provider-request-invalid";
  } else {
    code = "ai-provider-model-unavailable";
  }
  // 키·원문·후보·사유·제공자 메타데이터를 로그에 남기지 않는다.
  console.warn("Gemini request failed", { model: PARSE_MODEL, httpStatus: response.status, code });
  return code;
}

function readGeneratedJson(raw: unknown, input: StructuredJsonInput): unknown {
  const invalid = () => { throw new Error(input.invalidOutputCode); };
  if (!object(raw)) return invalid();
  if (object(raw.promptFeedback) && raw.promptFeedback.blockReason) throw new Error(input.refusedCode);
  if (!Array.isArray(raw.candidates) || raw.candidates.length !== 1) return invalid();
  const candidate: unknown = raw.candidates[0];
  if (!object(candidate)) return invalid();
  if (typeof candidate.finishReason === "string" && REFUSED_REASONS.has(candidate.finishReason)) {
    throw new Error(input.refusedCode);
  }
  if (candidate.finishReason !== "STOP" || !object(candidate.content)
    || !Array.isArray(candidate.content.parts)) return invalid();
  const text: string[] = [];
  for (const part of candidate.content.parts) {
    if (!object(part) || part.functionCall !== undefined || part.executableCode !== undefined
      || part.codeExecutionResult !== undefined) return invalid();
    if (part.thought === true) continue;
    if (typeof part.text !== "string") return invalid();
    text.push(part.text);
  }
  if (text.length === 0) return invalid();
  try {
    return JSON.parse(text.join("")) as unknown;
  } catch {
    return invalid();
  }
}

/** 한 번만 호출한다. 무료 키의 할당량 초과 시 재시도나 다른 모델 호출은 하지 않는다. */
export async function generateStructuredJson(input: StructuredJsonInput): Promise<unknown> {
  assertAiConfigured();
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    let response: Response;
    try {
      response = await fetch(GENERATE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: input.system }] },
          contents: [{ role: "user", parts: [{ text: input.text }] }],
          generationConfig: {
            responseMimeType: "application/json", responseJsonSchema: responseSchema(input.schema),
            maxOutputTokens: Math.min(input.maxOutputTokens, 8192), candidateCount: 1,
          },
        }),
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
      });
    } catch {
      throw new Error(controller.signal.aborted ? "ai-provider-timeout" : "ai-provider-unavailable");
    }
    if (response.status === 429) throw new Error("ai-provider-quota-exceeded");
    if ([400, 401, 403, 404].includes(response.status)) throw new Error(await providerError(response, controller.signal));
    if (!response.ok) throw new Error("ai-provider-unavailable");
    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      throw new Error(controller.signal.aborted ? "ai-provider-timeout" : input.invalidOutputCode);
    }
    return readGeneratedJson(raw, input);
  } finally {
    clearTimeout(timeout);
  }
}
