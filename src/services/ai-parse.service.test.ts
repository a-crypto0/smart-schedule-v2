// src/services/ai-parse.service.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAiConfigured, parseAvailabilityText } from "./ai-parse.service";

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: async () => "token" } } }));
const input = { text: "15일 근무 불가", year: 2026, month: 10, candidates: [{ id: "w1", name: "지원인력" }] };
const result = { entries: [{ workerId: "w1", workerLabel: "지원인력", dates: [{ kind: "day", day: 15 }], sourceText: input.text }] };
const fetchMock = vi.fn();

describe("AI availability service", () => {
  beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());
  it("인증해 설정 여부만 조회한다", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ configured: true })));
    expect(await fetchAiConfigured()).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("/api/ai/parse-availability", { headers: { Authorization: "Bearer token" } });
  });
  it("설정 조회 실패는 수동 입력을 유지한다", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await fetchAiConfigured()).toBe(false);
  });
  it("인증해서 요청하고 해석 결과를 받는다", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(result)));
    expect(await parseAvailabilityText(input)).toEqual(result);
    const options = fetchMock.mock.calls[0][1];
    expect(JSON.parse(options.body)).toEqual(input);
    expect(options.headers.Authorization).toBe("Bearer token");
  });
  it.each([
    ["ai-not-configured", "설정돼 있지 않습니다"], ["rate-limit-exceeded", "요청이 너무 잦습니다"],
    ["ai-parse-refused", "해석할 수 없습니다"], ["ai-parse-invalid-output", "해석 결과"],
    ["ai-provider-quota-exceeded", "Gemini API 사용 한도"], ["ai-provider-key-invalid", "키 설정"],
    ["ai-provider-unavailable", "Gemini 연결"], ["ai-provider-timeout", "응답 시간이 초과"],
    ["ai-provider-request-invalid", "요청 형식을 거부"], ["ai-provider-permission-denied", "사용 권한이 거부"],
    ["ai-provider-precondition-failed", "사용 조건"], ["ai-provider-model-unavailable", "모델을 사용할 수 없습니다"],
  ])("%s는 한국어 오류와 직접 입력 대안을 안내한다", async (code, message) => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: code }), { status: 400 }));
    await expect(parseAvailabilityText(input)).rejects.toThrow(message);
    await expect(parseAvailabilityText(input)).rejects.toThrow("달력에서 직접 입력");
  });
  it("원시 제공자 오류 내용은 사용자에게 노출하지 않는다", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "provider secret token" }), { status: 500 }));
    await expect(parseAvailabilityText(input)).rejects.toThrow("자연어 해석에 실패했습니다");
  });
});
