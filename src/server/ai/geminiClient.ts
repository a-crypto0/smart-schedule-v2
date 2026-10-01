// 서버 전용: API 키는 헤더로만 전달하고 제공자 오류 원문은 반환하지 않는다.
export const PARSE_MODEL = "gemini-3.5-flash-lite";
const GENERATE_URL = `https://generativelanguage.googleapis.com/v1beta/models/${PARSE_MODEL}:generateContent`;
const REFUSED_REASONS = new Set(["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "RECITATION"]);

interface StructuredJsonInput {
  system: string;
  text: string;
  schema: Record<string, unknown>;
  maxOutputTokens: number;
  invalidOutputCode: string;
  refusedCode: string;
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

/** 날짜 판별자의 const를 지원되는 단일 값 enum으로 옮긴다. 원본은 변경하지 않는다. */
function responseSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(responseSchema);
  if (!object(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => (
    key === "const" ? ["enum", [child]] : [key, responseSchema(child)]
  )));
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
    if ([400, 401, 403].includes(response.status)) throw new Error("ai-provider-key-invalid");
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
