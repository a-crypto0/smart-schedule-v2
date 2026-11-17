import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rate: vi.fn(), generate: vi.fn(), configured: vi.fn(), assertConfigured: vi.fn(), audit: vi.fn() }));
vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.actor,
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ set: mocks.audit }) }) }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rate }));
vi.mock("@/server/ai/geminiClient", () => ({ generateStructuredJson: mocks.generate, isAiConfigured: mocks.configured, assertAiConfigured: mocks.assertConfigured }));

import { GET, POST } from "./parse-roster";
import { ROSTER_TOOL_SCHEMA } from "@/domain/roster/rosterInstruction";

const input = { text: "수요일 돌봄코치를 1시간 늘려줘", year: 2026, month: 9, clients: [{ id: "c1", name: "대상자" }], workers: [{ id: "w1", name: "지원인력" }] };
const result = { instructions: [{ clientId: "c1", workerId: null, service: "돌봄코치", dates: [{ kind: "everyWeekday", weekday: 3 }], action: "extend", startTime: null, endTime: null, extraMinutes: 60, sourceText: input.text }], clarification: "" };
function request(body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/ai/parse-roster", { method: "POST", headers: { Authorization: "Bearer token", "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

describe("parse-roster route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff" });
    mocks.configured.mockReturnValue(true);
    mocks.generate.mockResolvedValue(result);
  });
  it("설정 조회에도 인증을 요구한다", async () => {
    mocks.actor.mockRejectedValue(new Error("missing-token"));
    expect((await GET(request(input))).status).toBe(401);
    expect(mocks.configured).not.toHaveBeenCalled();
  });
  it("설정 여부만 반환한다", async () => {
    expect(await (await GET(request(input))).json()).toEqual({ configured: true });
  });
  it("편집 권한이 없으면 모델을 호출하지 않는다", async () => {
    mocks.actor.mockRejectedValue(new Error("editor-required"));
    expect((await POST(request(input))).status).toBe(403);
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("본문이 객체가 아니면 공용 본문 검사가 먼저 400 invalid-json으로 거부한다", async () => {
    const response = await POST(request(null));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-json" });
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it.each([
    { ...input, text: " " }, { ...input, text: "a".repeat(2001) }, { ...input, month: 13 },
    { ...input, clients: [] }, { ...input, clients: [null] }, { ...input, clients: [input.clients[0], input.clients[0]] },
    { ...input, clients: Array.from({ length: 31 }, (_, n) => ({ id: `c${n}`, name: "대상자" })) },
    { ...input, workers: Array.from({ length: 201 }, (_, n) => ({ id: `w${n}`, name: "인력" })) },
    { ...input, schedules: [{ id: "full-schedule" }] },
  ])("잘못된 입력을 호출 전에 거부한다: %j", async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-ai-roster-input" });
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("키가 없으면 안내 오류를 반환한다", async () => {
    mocks.assertConfigured.mockImplementation(() => { throw new Error("ai-not-configured"); });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-not-configured" });
    expect(mocks.rate).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("사용자당 분당 5회 제한을 적용한다", async () => {
    mocks.rate.mockRejectedValue(new Error("rate-limit-exceeded"));
    expect((await POST(request(input))).status).toBe(429);
    expect(mocks.rate).toHaveBeenCalledWith(expect.anything(), "ai-roster-parse", "staff1", expect.any(String), { maxAttempts: 5, windowMs: 60_000 });
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("수요일 연장을 반환하고 호출 범위와 로그 정보를 제한한다", async () => {
    const response = await POST(request(input));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(mocks.generate).toHaveBeenCalledWith({
      system: expect.stringContaining(JSON.stringify(input.clients)), text: input.text,
      schema: ROSTER_TOOL_SCHEMA.input_schema, maxOutputTokens: 4096,
      invalidOutputCode: "ai-roster-invalid-output", refusedCode: "ai-roster-refused",
    });
    const audit = mocks.audit.mock.calls[0][0];
    expect(audit.summary).toEqual({ inputLength: input.text.length, instructionCount: 1 });
    // 다른 감사 로그와 같은 빌더·액션 이름 — 변경 이력 화면이 라벨과 요약을 그린다(A3-020).
    expect(audit).toMatchObject({ action: "ai.parseRoster", resource: "ai", resourceId: "parse-roster", actorUid: "staff1", actorRole: "staff" });
    expect(typeof audit.expireAt).toBe("object");
    expect(JSON.stringify(audit)).not.toContain(input.text);
    expect(JSON.stringify(audit)).not.toContain(input.clients[0].name);
  });
  it("출력 계약과 다른 모델 응답을 거부한다", async () => {
    mocks.generate.mockResolvedValue({ text: "done" });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-roster-invalid-output" });
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("후보 외 id를 거부한다", async () => {
    mocks.generate.mockResolvedValue({ ...result, instructions: [{ ...result.instructions[0], workerId: "unknown" }] });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-roster-invalid-output" });
  });
  it.each([
    ["ai-roster-invalid-output", 500], ["ai-roster-refused", 500],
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
