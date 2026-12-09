// src/server/routes/ai/parse-roster.test.ts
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
import { ROSTER_CLIENT_NAME_REQUIRED, ROSTER_TOOL_SCHEMA } from "@/domain/roster/rosterInstruction";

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
  // 사용자 결정 2026-11-30: 대상자를 여럿 골랐으면 요청 글에 이름이 나온 대상자만 Gemini로 보낸다.
  describe("대상자를 여럿 골랐을 때", () => {
    const several = [{ id: "client-a", name: "김지원" }, { id: "client-b", name: "이수민" }, { id: "client-c", name: "박하늘" }];

    it("글에 이름이 나온 대상자만 보내고, 가명은 그 명단 안에서 다시 매긴다", async () => {
      const text = "이수민 대상자의 수요일 돌봄코치를 1시간 늘려줘";
      mocks.generate.mockResolvedValue({ ...result, instructions: [{ ...result.instructions[0], sourceText: text }] });
      const response = await POST(request({ ...input, text, clients: several }));
      expect(response.status).toBe(200);
      const { system } = mocks.generate.mock.calls[0][0] as { system: string };
      expect(system).toContain('[{"id":"c1","name":"이수민"}]');
      for (const unnamed of ["김지원", "박하늘", "client-"]) expect(system).not.toContain(unnamed);
      // 돌아온 가명 c1은 보낸 명단의 실제 id로 되돌린다(고른 순서의 첫째가 아니다)
      expect((await response.json()).instructions[0].clientId).toBe("client-b");
    });

    it("글에 대상자 이름이 없으면 Gemini를 부르지 않고 200으로 이름을 묻는다 — 호출 한도·변경 이력도 쓰지 않는다", async () => {
      const response = await POST(request({ ...input, text: "모든 대상자의 수요일 돌봄코치를 30분 늘려줘", clients: several }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ instructions: [], clarification: ROSTER_CLIENT_NAME_REQUIRED });
      expect(mocks.generate).not.toHaveBeenCalled();
      expect(mocks.rate).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
    });

    it("한 명만 골랐으면 글에 이름이 없어도 예전처럼 그 대상자를 보내고, 그 사람을 써도 된다는 규칙을 준다", async () => {
      await POST(request({ ...input, clients: [several[2]] }));
      const { system } = mocks.generate.mock.calls[0][0] as { system: string };
      expect(system).toContain('\n대상자 후보: [{"id":"c1","name":"박하늘"}]');
      expect(system).toContain("대상자가 하나 선택되었으면 그 clientId를 사용할 수 있다.");
      expect(system).not.toContain("대상자를 여러 명 골랐다.");
    });

    // 리뷰에서 찾은 잘못 걸림: 여럿 고른 뒤 이름 찾기로 후보가 하나만 남으면, 예전 규칙은 이름 없는 작업에도 그 사람을 쓰게 했다.
    it("여럿 골랐으면 후보가 하나만 남아도 '한 명이면 그 사람' 규칙과 예시를 주지 않고, 이름이 가리킨 작업에만 쓰게 한다", async () => {
      const text = "이수민 님 수요일 돌봄코치를 1시간 늘려줘";
      mocks.generate.mockResolvedValue({ ...result, instructions: [{ ...result.instructions[0], sourceText: text }] });
      await POST(request({ ...input, text, clients: several }));
      const { system } = mocks.generate.mock.calls[0][0] as { system: string };
      expect(system).toContain("요청 글이 이름으로 가리킨 대상자의 작업에만 그 clientId를 쓴다 — 후보가 하나뿐이어도 이름이 가리키지 않는 작업에는 쓰지 않는다.");
      expect(system).toContain('\n대상자 후보(요청 글에 이름이 나온 사람만): [{"id":"c1","name":"이수민"}]');
      expect(system).not.toContain("그 clientId를 사용할 수 있다");
      expect(system).not.toContain("대상자 하나가 선택된");
    });

    it("'활동지원'·'지원인력' 속 '지원'은 김지원 님 이름으로 보지 않는다 — 이름이 없으면 Gemini를 부르지 않는다", async () => {
      for (const text of ["모든 대상자의 활동지원을 수요일 30분 늘려줘", "지원인력 박철수를 수요일 13시부터 15시로 바꿔줘"]) {
        const response = await POST(request({ ...input, text, clients: several }));
        expect(await response.json()).toEqual({ instructions: [], clarification: ROSTER_CLIENT_NAME_REQUIRED });
      }
      expect(mocks.generate).not.toHaveBeenCalled();
    });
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
    // 제공자 거부·형식 오류는 서버 오류가 아니라 바깥 서비스 실패다(설계 D5-05 — 예전 500).
    ["ai-roster-invalid-output", 502], ["ai-roster-refused", 502],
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
