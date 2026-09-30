import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rate: vi.fn(), create: vi.fn(), configured: vi.fn(), client: vi.fn(), audit: vi.fn() }));
vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.actor,
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ set: mocks.audit }) }) }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rate }));
vi.mock("@/server/ai/anthropicClient", () => ({ getAnthropicClient: mocks.client, isAiConfigured: mocks.configured, PARSE_MODEL: "existing-model" }));

import { GET, POST } from "./parse-roster";
import { ROSTER_TOOL_NAME } from "@/domain/schedule/rosterInstruction";

const input = { text: "수요일 돌봄코치를 1시간 늘려줘", year: 2026, month: 9, clients: [{ id: "c1", name: "대상자" }], workers: [{ id: "w1", name: "지원인력" }] };
const result = { instructions: [{ clientId: "c1", workerId: null, service: "돌봄코치", dates: [{ kind: "everyWeekday", weekday: 3 }], action: "extend", startTime: null, endTime: null, extraMinutes: 60, sourceText: input.text }], clarification: "" };
function request(body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/ai/parse-roster", { method: "POST", headers: { Authorization: "Bearer token", "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

describe("parse-roster route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.actor.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff" });
    mocks.client.mockReturnValue({ messages: { create: mocks.create } });
    mocks.configured.mockReturnValue(true);
    mocks.create.mockResolvedValue({ content: [{ type: "tool_use", name: ROSTER_TOOL_NAME, input: result }], stop_reason: "tool_use" });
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
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each([
    null, { ...input, text: " " }, { ...input, text: "a".repeat(2001) }, { ...input, month: 13 },
    { ...input, clients: [] }, { ...input, clients: [null] }, { ...input, clients: [input.clients[0], input.clients[0]] },
    { ...input, clients: Array.from({ length: 31 }, (_, n) => ({ id: `c${n}`, name: "대상자" })) },
    { ...input, workers: Array.from({ length: 201 }, (_, n) => ({ id: `w${n}`, name: "인력" })) },
    { ...input, schedules: [{ id: "full-schedule" }] },
  ])("잘못된 입력을 호출 전에 거부한다: %j", async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-ai-roster-input" });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("키가 없으면 안내 오류를 반환한다", async () => {
    mocks.client.mockImplementation(() => { throw new Error("ai-not-configured"); });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-not-configured" });
    expect(mocks.rate).not.toHaveBeenCalled();
  });
  it("사용자당 분당 5회 제한을 적용한다", async () => {
    mocks.rate.mockRejectedValue(new Error("rate-limit-exceeded"));
    expect((await POST(request(input))).status).toBe(429);
    expect(mocks.rate).toHaveBeenCalledWith(expect.anything(), "ai-roster-parse", "staff1", expect.any(String), { maxAttempts: 5, windowMs: 60_000 });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("수요일 연장을 반환하고 호출 범위와 로그 정보를 제한한다", async () => {
    const response = await POST(request(input));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ model: "existing-model", max_tokens: 4096 }), { timeout: 30_000, maxRetries: 0 });
    const audit = mocks.audit.mock.calls[0][0];
    expect(audit.summary).toEqual({ inputLength: input.text.length, instructionCount: 1 });
    expect(JSON.stringify(audit)).not.toContain(input.text);
    expect(JSON.stringify(audit)).not.toContain(input.clients[0].name);
  });
  it("도구가 없는 모델 응답을 거부한다", async () => {
    mocks.create.mockResolvedValue({ content: [{ type: "text", text: "done" }], stop_reason: "end_turn" });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-roster-invalid-output" });
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("후보 외 id를 거부한다", async () => {
    mocks.create.mockResolvedValue({ content: [{ type: "tool_use", name: ROSTER_TOOL_NAME, input: { ...result, instructions: [{ ...result.instructions[0], workerId: "unknown" }] } }], stop_reason: "tool_use" });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-roster-invalid-output" });
  });
  it("토큰 제한으로 중단된 응답은 일부 지시가 있어도 거부한다", async () => {
    mocks.create.mockResolvedValue({ content: [{ type: "tool_use", name: ROSTER_TOOL_NAME, input: result }], stop_reason: "max_tokens" });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-roster-invalid-output" });
  });
  it("여러 도구 응답 중 일부만 채택하지 않는다", async () => {
    const tool = { type: "tool_use", name: ROSTER_TOOL_NAME, input: result };
    mocks.create.mockResolvedValue({ content: [tool, tool], stop_reason: "tool_use" });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-roster-invalid-output" });
  });
  it("거절 응답은 도구 내용보다 먼저 처리한다", async () => {
    mocks.create.mockResolvedValue({ content: [], stop_reason: "refusal" });
    expect(await (await POST(request(input))).json()).toEqual({ error: "ai-roster-refused" });
  });
});
