// src/server/http/apiErrorResponse.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, apiErrorResponse, DEFAULT_API_ERROR, getApiErrorMessage } from "@/server/http/apiErrorResponse";

describe("getApiErrorMessage", () => {
  it("preserves the domain error contract", () => {
    expect(getApiErrorMessage(new Error("invalid-todo-input"))).toBe("invalid-todo-input");
  });

  it("does not expose arbitrary thrown values", () => {
    expect(getApiErrorMessage({ secret: "value" })).toBe(DEFAULT_API_ERROR);
  });

  it("supports explicit and domain-specific status policies", async () => {
    const explicit = apiError("data-reset-failed", undefined, { operationId: "reset-1" });
    expect(explicit.status).toBe(500);
    expect(await explicit.json()).toEqual({ error: "data-reset-failed", operationId: "reset-1" });
    expect(apiError("schedule-not-found", 400).status).toBe(400);

    const mapped = apiErrorResponse(new Error("schedule-overlap"), () => 422);
    expect(mapped.status).toBe(422);
    expect(await mapped.json()).toEqual({ error: "schedule-overlap" });
  });
});

// B5-017 — SDK·런타임 원문이 응답에 실리던 것. 화면은 코드만 쓰므로 코드 모양이 아니면 일반 문구로 바꾼다.
describe("apiErrorResponse — 코드가 아닌 메시지는 응답에서 지운다", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  const SDK_MESSAGES = [
    // `a/b` 같은 id가 문서 경로로 들어갔을 때의 Admin SDK 원문
    'Value for argument "documentPath" must point to a document, but was "reportSources/schedulesWorker-a/b-2026-09". Your path does not contain an even number of components.',
    // 인덱스 누락 — 콘솔 URL에 프로젝트 id가 들어 있다
    "9 FAILED_PRECONDITION: The query requires an index. You can create it here: https://console.firebase.google.com/v1/r/project/demo-project/firestore/indexes?create_composite=abc",
    // 본문 null을 구조 분해했을 때의 TypeError
    "Cannot destructure property 'newPassword' of '(intermediate value)' as it is null.",
  ];

  it.each(SDK_MESSAGES)("%s → 500 일반 문구, 상세는 서버 로그", async (raw) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = apiErrorResponse(new Error(raw));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body).toEqual({ error: DEFAULT_API_ERROR });
    expect(JSON.stringify(body)).not.toMatch(/documentPath|console\.firebase|destructure/);
    expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: raw }));
  });

  it("도메인별 상태 정책도 지운 메시지로 판정한다(원문 접미사로 상태가 바뀌지 않게)", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = apiErrorResponse(new Error("NOT_FOUND: doc users/x schedule-not-found"), (message) =>
      (message.endsWith("-not-found") ? 400 : 500));
    expect(response.status).toBe(500);
  });

  it("표에 없는 코드 모양도 지운다 — 응답에 싣는 코드는 오류 코드표의 것뿐이다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = apiErrorResponse(new Error("some-unlisted-code"));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: DEFAULT_API_ERROR } });
    expect(log).toHaveBeenCalled();
  });

  it("코드는 그대로 통과하고 로그를 남기지 않는다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const code of ["schedule-overlap", "ai-provider-timeout", "must-change-password", "invalid-json"]) {
      expect(await apiErrorResponse(new Error(code)).json()).toEqual({ error: code });
    }
    expect(log).not.toHaveBeenCalled();
  });
});
