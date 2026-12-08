// src/server/routes/ai/parse-availability.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rate: vi.fn(), generate: vi.fn(), configured: vi.fn(), assertConfigured: vi.fn(), audit: vi.fn() }));
vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.actor,
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ set: mocks.audit }) }) }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rate }));
vi.mock("@/server/ai/geminiClient", () => ({ generateStructuredJson: mocks.generate, isAiConfigured: mocks.configured, assertAiConfigured: mocks.assertConfigured }));

import { GET, POST } from "./parse-availability";
import { PARSE_TOOL_SCHEMA } from "@/domain/availability/parseSchema";

const input = { text: "지원인력은 15일 병원에 갑니다", year: 2026, month: 10, candidates: [{ id: "w1", name: "지원인력" }] };
const result = { entries: [{ workerId: "w1", workerLabel: "지원인력", dates: [{ kind: "day", day: 15 }], sourceText: input.text, reason: "병원" }] };
function request(body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/ai/parse-availability", { method: "POST", headers: { Authorization: "Bearer token", "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

describe("parse-availability route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff" });
    mocks.configured.mockReturnValue(true);
    mocks.generate.mockResolvedValue(result);
  });
  it("설정 조회는 인증 후 키 값을 제외하고 여부만 반환한다", async () => {
    expect(await (await GET(request(input))).json()).toEqual({ configured: true });
    mocks.actor.mockRejectedValue(new Error("missing-token"));
    mocks.configured.mockClear();
    expect((await GET(request(input))).status).toBe(401);
    expect(mocks.configured).not.toHaveBeenCalled();
  });
  it("편집 권한이 없으면 모델과 할당량을 사용하지 않는다", async () => {
    mocks.actor.mockRejectedValue(new Error("editor-required"));
    expect((await POST(request(input))).status).toBe(403);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.rate).not.toHaveBeenCalled();
  });
  it.each([null, []])("본문이 객체가 아니면(%j) 공용 본문 검사가 먼저 400 invalid-json으로 거부한다", async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-json" });
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.rate).not.toHaveBeenCalled();
  });
  it.each([
    { ...input, text: " " }, { ...input, text: "a".repeat(4001) },
    { ...input, month: 13 }, { ...input, year: 2019 }, { ...input, candidates: [] },
    { ...input, candidates: [null] }, { ...input, candidates: [{ id: "bad/id", name: "인력" }] },
    { ...input, candidates: Array.from({ length: 201 }, (_, n) => ({ id: `w${n}`, name: "인력" })) },
  ])("잘못된 요청 %j를 호출 전에 거부한다", async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-ai-parse-input" });
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.rate).not.toHaveBeenCalled();
  });
  it("키가 없으면 할당량을 소비하지 않는다", async () => {
    mocks.assertConfigured.mockImplementation(() => { throw new Error("ai-not-configured"); });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-not-configured" });
    expect(mocks.rate).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("사용자당 분당 10회 제한을 유지한다", async () => {
    mocks.rate.mockRejectedValue(new Error("rate-limit-exceeded"));
    expect((await POST(request(input))).status).toBe(429);
    expect(mocks.rate).toHaveBeenCalledWith(expect.anything(), "ai-parse", "staff1", expect.any(String), { maxAttempts: 10, windowMs: 60_000 });
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("스키마를 Gemini에 보내고 의미 검증 후 개인정보 없이 감사 기록을 남긴다", async () => {
    const response = await POST(request(input));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(mocks.generate).toHaveBeenCalledWith({
      system: expect.stringContaining('[{"id":"w1","name":"지원인력"}]'), text: input.text,
      schema: PARSE_TOOL_SCHEMA.input_schema, maxOutputTokens: 8192,
      invalidOutputCode: "ai-parse-invalid-output", refusedCode: "ai-parse-refused",
    });
    const audit = mocks.audit.mock.calls[0][0];
    expect(audit.summary).toEqual({ inputLength: input.text.length, entryCount: 1 });
    expect(JSON.stringify(audit)).not.toContain(input.text);
    expect(JSON.stringify(audit)).not.toContain(input.candidates[0].name);
    expect(JSON.stringify(audit)).not.toContain("병원");
  });
  it("모르는 인력 id를 사람의 검토 대상으로 낮춘다", async () => {
    mocks.generate.mockResolvedValue({ entries: [{ ...result.entries[0], workerId: "unknown" }] });
    expect(await (await POST(request(input))).json()).toEqual({ entries: [{ ...result.entries[0], workerId: null }] });
  });
  it("최상위 출력 모양이 다르면 감사 기록 없이 거부한다", async () => {
    mocks.generate.mockResolvedValue({ text: "done" });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-parse-invalid-output" });
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it.each([
    // 제공자 거부·형식 오류는 서버 오류가 아니라 바깥 서비스 실패다(설계 D5-05 — 예전 500).
    ["ai-parse-invalid-output", 502], ["ai-parse-refused", 502],
    ["ai-provider-quota-exceeded", 429], ["ai-provider-unavailable", 503],
    ["ai-provider-timeout", 504], ["ai-provider-key-invalid", 502],
  ])("Gemini 실패 %s를 안전한 코드로 전달한다", async (code, status) => {
    mocks.generate.mockRejectedValue(new Error(code));
    const response = await POST(request(input));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: code });
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
