// src/services/ai-roster.service.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchRosterAiConfigured, parseRosterInstruction } from "./ai-roster.service";

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: async () => "token" } } }));
const input = { text: "수요일 돌봄코치를 1시간 늘려줘", year: 2026, month: 9, clients: [{ id: "c1", name: "대상자" }], workers: [{ id: "w1", name: "지원인력" }] };
const result = { instructions: [{ clientId: "c1", workerId: null, service: "돌봄코치", dates: [{ kind: "everyWeekday", weekday: 3 }], action: "extend", startTime: null, endTime: null, extraMinutes: 60, sourceText: input.text }], clarification: "" };
const fetchMock = vi.fn();

describe("AI roster service", () => {
  beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());
  it("설정 여부를 인증해서 조회한다", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ configured: true })));
    expect(await fetchRosterAiConfigured()).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("/api/ai/parse-roster", { headers: { Authorization: "Bearer token" } });
  });
  it("설정 조회 실패는 기능 없음으로 처리한다", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await fetchRosterAiConfigured()).toBe(false);
  });
  it("원본 근무를 보내지 않고 응답을 검증한다", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(result)));
    expect(await parseRosterInstruction({ ...input, schedules: [{ id: "secret" }] } as typeof input)).toEqual(result);
    const options = fetchMock.mock.calls[0][1];
    expect(JSON.parse(options.body)).toEqual(input);
    expect(options.headers.Authorization).toBe("Bearer token");
  });
  it("서버가 모르는 대상자를 보내도 화면에서 다시 거부한다", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ...result, instructions: [{ ...result.instructions[0], clientId: "other" }] })));
    await expect(parseRosterInstruction(input)).rejects.toThrow("검증하지 못했습니다");
  });
  it.each([
    ["ai-not-configured", "설정돼 있지 않습니다"], ["rate-limit-exceeded", "요청이 너무 잦습니다"],
    ["invalid-ai-roster-input", "2,000자"], ["ai-roster-invalid-output", "검증하지 못했습니다"],
    ["missing-token", "다시 로그인"], ["editor-required", "권한이 없습니다"],
    ["ai-provider-quota-exceeded", "Gemini API 사용 한도"], ["ai-provider-key-invalid", "키 설정"],
    ["ai-provider-unavailable", "Gemini 연결"], ["ai-provider-timeout", "응답 시간이 초과"],
    ["ai-provider-request-invalid", "요청 형식을 거부"], ["ai-provider-permission-denied", "사용 권한이 거부"],
    ["ai-provider-precondition-failed", "사용 조건"], ["ai-provider-model-unavailable", "모델을 사용할 수 없습니다"],
  ])("API 오류 %s를 한국어로 안내한다", async (code, message) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: code }), { status: 400 }));
    await expect(parseRosterInstruction(input)).rejects.toThrow(message);
  });
});
