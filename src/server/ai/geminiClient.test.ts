// src/server/ai/geminiClient.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertAiConfigured, generateStructuredJson, isAiConfigured, PARSE_MODEL } from "./geminiClient";
import { ROSTER_TOOL_SCHEMA } from "@/domain/roster/rosterInstruction";

const input = {
  system: "구조화된 결과만 반환한다", text: "수요일 근무를 늘려줘",
  schema: { type: "object", properties: { kind: { const: "day" } }, required: ["kind"], additionalProperties: false },
  maxOutputTokens: 4096, invalidOutputCode: "ai-roster-invalid-output" as const, refusedCode: "ai-roster-refused" as const,
};
const fetchMock = vi.fn<typeof fetch>();
const candidate = (parts: unknown[], finishReason = "STOP") => ({ content: { parts }, finishReason });
const success = (value: unknown = { instructions: [] }) => ({ candidates: [candidate([{ text: JSON.stringify(value) }])] });

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", " test-secret-key ");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json(success()));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Gemini 서버 클라이언트", () => {
  it.each([undefined, "", "   "])("키가 없으면 네트워크 호출 전에 안내한다: %j", async (key) => {
    vi.stubEnv("GEMINI_API_KEY", key);
    expect(isAiConfigured()).toBe(false);
    expect(() => assertAiConfigured()).toThrow("ai-not-configured");
    await expect(generateStructuredJson(input)).rejects.toThrow("ai-not-configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("무료 모델에 JSON 스키마를 보내고 키를 URL과 본문에 넣지 않는다", async () => {
    expect(isAiConfigured()).toBe(true);
    expect(assertAiConfigured()).toBeUndefined();
    expect(await generateStructuredJson(input)).toEqual({ instructions: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(PARSE_MODEL).toBe("gemini-3.5-flash-lite");
    expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${PARSE_MODEL}:generateContent`);
    expect(options).toEqual(expect.objectContaining({
      method: "POST", cache: "no-store", redirect: "error", signal: expect.any(AbortSignal),
      headers: { "Content-Type": "application/json", "x-goog-api-key": "test-secret-key" },
    }));
    expect(String(url)).not.toContain("test-secret-key");
    expect(String(options?.body)).not.toContain("test-secret-key");
    expect(JSON.parse(String(options?.body))).toEqual({
      systemInstruction: { parts: [{ text: input.system }] },
      contents: [{ role: "user", parts: [{ text: input.text }] }],
      generationConfig: {
        responseMimeType: "application/json", responseJsonSchema: {
          type: "object", properties: { kind: { enum: ["day"] } }, required: ["kind"], additionalProperties: false,
        },
        maxOutputTokens: 4096, candidateCount: 1,
      },
    });
    expect(input.schema.properties.kind).toEqual({ const: "day" });
  });

  it("가용성 해석의 8192 토큰 한도를 허용하고 그 이상은 제한한다", async () => {
    await generateStructuredJson({ ...input, maxOutputTokens: 8192 });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).generationConfig.maxOutputTokens).toBe(8192);
    await generateStructuredJson({ ...input, maxOutputTokens: 16384 });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).generationConfig.maxOutputTokens).toBe(8192);
  });

  it("실제 근무표 스키마의 중첩 maxItems를 제공자에 보내지 않고 원본 제한은 보존한다", async () => {
    const original = JSON.stringify(ROSTER_TOOL_SCHEMA.input_schema);
    await generateStructuredJson({ ...input, schema: ROSTER_TOOL_SCHEMA.input_schema });
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).generationConfig.responseJsonSchema;
    expect(sent.properties.instructions.maxItems).toBeUndefined();
    expect(sent.properties.instructions.items.properties.dates.maxItems).toBeUndefined();
    expect(sent.properties.instructions.items.properties.dates.minItems).toBe(1);
    expect(sent.properties.instructions.items.properties.dates.items.anyOf).toHaveLength(4);
    expect(JSON.stringify(ROSTER_TOOL_SCHEMA.input_schema)).toBe(original);
    expect(ROSTER_TOOL_SCHEMA.input_schema.properties.instructions.maxItems).toBe(10);
    expect(ROSTER_TOOL_SCHEMA.input_schema.properties.instructions.items.properties.dates.maxItems).toBe(31);
  });

  it("생각 부분을 제외하고 이어진 텍스트 JSON만 읽는다", async () => {
    fetchMock.mockResolvedValue(Response.json({ candidates: [candidate([
      { text: "비공개 추론", thought: true }, { text: '{"day":' }, { text: "3}" },
    ])] }));
    expect(await generateStructuredJson(input)).toEqual({ day: 3 });
  });

  it.each([
    [429, "ai-provider-quota-exceeded"], [400, "ai-provider-request-invalid"], [401, "ai-provider-key-invalid"],
    [403, "ai-provider-permission-denied"], [404, "ai-provider-model-unavailable"], [500, "ai-provider-unavailable"], [503, "ai-provider-unavailable"],
  ])("제공자 HTTP %s 오류 원문을 숨기고 재시도하지 않는다", async (status, code) => {
    fetchMock.mockResolvedValue(new Response("test-secret-key private-provider-body", { status }));
    await expect(generateStructuredJson(input)).rejects.toThrow(new RegExp(`^${code}$`));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, { status: "INVALID_ARGUMENT" }, "ai-provider-request-invalid"],
    [400, { status: "FAILED_PRECONDITION" }, "ai-provider-precondition-failed"],
    [400, { status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] }, "ai-provider-key-invalid"],
    [400, { details: [{ reason: "API_KEY_EXPIRED" }] }, "ai-provider-key-invalid"],
    [403, { details: [{ reason: "API_KEY_HTTP_REFERRER_BLOCKED" }] }, "ai-provider-permission-denied"],
  ])("키가 등록돼 있어도 다른 원인을 키 오류로 단정하지 않는다: %s %j", async (status, error, code) => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      fetchMock.mockResolvedValue(Response.json({ error: { ...error, message: "test-secret-key private-prompt", metadata: { secret: "test-secret-key" } } }, { status }));
      await expect(generateStructuredJson(input)).rejects.toThrow(new RegExp(`^${code}$`));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(warning).toHaveBeenCalledWith("Gemini request failed", { model: PARSE_MODEL, httpStatus: status, code });
      expect(JSON.stringify(warning.mock.calls)).not.toMatch(/test-secret-key|private-prompt/);
    } finally { warning.mockRestore(); }
  });

  it("네트워크 오류의 키와 URL을 노출하지 않는다", async () => {
    fetchMock.mockRejectedValue(new Error("https://provider.test?key=test-secret-key"));
    await expect(generateStructuredJson(input)).rejects.toThrow(/^ai-provider-unavailable$/);
  });

  it.each(["SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "RECITATION"])("거절 %s는 일부 JSON이 있어도 채택하지 않는다", async (reason) => {
    fetchMock.mockResolvedValue(Response.json({ candidates: [candidate([{ text: "{}" }], reason)] }));
    await expect(generateStructuredJson(input)).rejects.toThrow(/^ai-roster-refused$/);
  });

  it("프롬프트 차단을 별도 안내한다", async () => {
    fetchMock.mockResolvedValue(Response.json({ promptFeedback: { blockReason: "SAFETY" } }));
    await expect(generateStructuredJson(input)).rejects.toThrow(/^ai-roster-refused$/);
  });

  it.each([
    null, {}, { candidates: [] }, { candidates: [candidate([{ text: "{}" }]), candidate([{ text: "{}" }])] },
    { candidates: [candidate([{ text: "{}" }], "MAX_TOKENS")] }, { candidates: [candidate([{ text: "{}" }], "OTHER")] },
    { candidates: [candidate([])] }, { candidates: [candidate([{ text: "bad json" }])] },
    { candidates: [candidate([{ text: "{}", functionCall: { name: "write" } }])] },
    { candidates: [candidate([{ text: "{}", executableCode: {} }])] },
    { candidates: [candidate([{ text: "{}", codeExecutionResult: {} }])] },
    { candidates: [candidate([{ thought: true, text: "{}" }])] }, { candidates: [candidate([null])] },
  ])("불완전하거나 여러 후보인 응답을 전체 거부한다: %j", async (raw) => {
    fetchMock.mockResolvedValue(Response.json(raw));
    await expect(generateStructuredJson(input)).rejects.toThrow(/^ai-roster-invalid-output$/);
  });

  it("제공자 응답 본문 자체가 JSON이 아니면 원문을 숨긴다", async () => {
    fetchMock.mockResolvedValue(new Response("private-provider-body test-secret-key", { status: 200 }));
    await expect(generateStructuredJson(input)).rejects.toThrow(/^ai-roster-invalid-output$/);
  });

  it("30초 후 요청을 중단하고 타이머를 정리한다", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(new Error("test-secret-key timeout")), { once: true });
    }));
    const assertion = expect(generateStructuredJson(input)).rejects.toThrow(/^ai-provider-timeout$/);
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([200, 400, 403])("HTTP %s 본문을 읽는 동안에도 시간 제한을 유지한다", async (status) => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async (_url, options) => ({
      ok: status === 200, status,
      json: () => new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(new Error("private-provider-body")), { once: true });
      }),
    } as Response));
    const assertion = expect(generateStructuredJson(input)).rejects.toThrow(/^ai-provider-timeout$/);
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("성공했을 때도 타이머가 남지 않는다", async () => {
    vi.useFakeTimers();
    await generateStructuredJson(input);
    expect(vi.getTimerCount()).toBe(0);
  });
});
