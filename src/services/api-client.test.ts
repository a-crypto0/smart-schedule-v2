// src/services/api-client.test.ts
// 서비스 공용 인증 fetch(`api-client`) 단위 테스트 — 서비스별 호출 모양은 `api-contract.test.ts`가 표로 고정한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getIdToken: vi.fn(async () => "tok") }));
vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: auth.getIdToken } }, db: {} }));

import { onSessionEnded } from "@/lib/session-end";
import { apiJson, apiSend, authedFetch, getRequiredIdToken, readErrorCode, sendBatched } from "./api-client";

const calls: Array<{ url: string; init?: RequestInit }> = [];
let replies: Response[] = [];

const ended = vi.fn();
let stopListening: () => void = () => {};

beforeEach(() => {
  calls.length = 0;
  replies = [];
  auth.getIdToken.mockClear();
  ended.mockReset();
  stopListening = onSessionEnded(ended);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return replies.shift() ?? new Response("{}");
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  stopListening();
  auth.getIdToken.mockImplementation(async () => "tok");
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("authedFetch", () => {
  it("GET은 인증 헤더만 싣는다(method·body·Content-Type 없음)", async () => {
    await authedFetch("/api/x");
    expect(calls[0]).toEqual({ url: "/api/x", init: { headers: { Authorization: "Bearer tok" } } });
  });

  it("JSON 본문이면 Content-Type을 붙여 직렬화한다", async () => {
    await authedFetch("/api/x", { method: "PUT", json: { a: 1, b: null } });
    expect(calls[0].init).toEqual({
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
      body: "{\"a\":1,\"b\":null}",
    });
  });

  it("받아 둔 토큰을 쓰면 토큰을 다시 받지 않는다", async () => {
    await authedFetch("/api/x", { token: "given" });
    expect(calls[0].init?.headers).toEqual({ Authorization: "Bearer given" });
    expect(auth.getIdToken).not.toHaveBeenCalled();
  });

  it("auth: false면 인증 헤더도 토큰 조회도 없다(공개 API)", async () => {
    await authedFetch("/api/signup", { method: "POST", json: {}, auth: false });
    expect(calls[0].init?.headers).toEqual({ "Content-Type": "application/json" });
    expect(auth.getIdToken).not.toHaveBeenCalled();
  });
});

describe("오류 해석", () => {
  it("readErrorCode: 서버 코드 · 코드 없음 · JSON 아님 · null 본문", async () => {
    expect(await readErrorCode(json({ error: "must-change-password" }, 403))).toBe("must-change-password");
    expect(await readErrorCode(json({}, 500))).toBeUndefined();
    expect(await readErrorCode(new Response("<html>504</html>", { status: 504 }))).toBeUndefined();
    expect(await readErrorCode(new Response("null", { status: 500 }))).toBeUndefined();
  });

  it("서버 코드는 그대로 메시지가 된다 — 화면이 코드로 문구를 고른다(must-change-password·recent-login-required)", async () => {
    replies = [json({ error: "recent-login-required" }, 403)];
    await expect(apiSend("/api/account/password", { method: "POST", json: {}, fallback: "실패" }))
      .rejects.toThrow(/^recent-login-required$/);
  });

  it("코드가 없거나 본문이 JSON이 아니면 fallback(A4-011)", async () => {
    replies = [new Response("<html>413</html>", { status: 413 })];
    await expect(apiJson("/api/x", { fallback: "Failed to save" })).rejects.toThrow(/^Failed to save$/);
  });

  it("statusError는 본문을 보지 않는다", async () => {
    replies = [json({ error: "ignored" }, 429)];
    await expect(apiJson("/api/x", { statusError: (status) => `x-${status}` })).rejects.toThrow(/^x-429$/);
  });

  it("apiJson은 성공 본문을 돌려주고 apiSend는 읽지 않은 응답을 돌려준다", async () => {
    replies = [json({ ok: 1 }), new Response("not json")];
    expect(await apiJson("/api/x", { fallback: "f" })).toEqual({ ok: 1 });
    const response = await apiSend("/api/x", { method: "POST", fallback: "f" });
    expect(response.bodyUsed).toBe(false);
  });
});

describe("sendBatched", () => {
  it("상한 단위로 순서대로 보내고, 토큰은 한 번만 받고, 청크마다 보낸 수를 알린다", async () => {
    const sent: Array<[string[], number]> = [];
    await sendBatched("/api/x", ["a", "b", "c", "d", "e"], {
      method: "DELETE",
      key: "ids",
      size: 2,
      fallback: "f",
      onChunk: (_response, chunk, count) => { sent.push([chunk, count]); },
    });
    expect(calls.map((call) => JSON.parse(String(call.init?.body)))).toEqual([{ ids: ["a", "b"] }, { ids: ["c", "d"] }, { ids: ["e"] }]);
    expect(sent).toEqual([[["a", "b"], 2], [["c", "d"], 4], [["e"], 5]]);
    expect(auth.getIdToken).toHaveBeenCalledTimes(1);
  });

  it("실패한 청크에서 멈춘다 — 뒤 청크는 보내지 않는다", async () => {
    replies = [json({}), json({ error: "schedule-busy" }, 409)];
    await expect(sendBatched("/api/x", [1, 2, 3, 4, 5], { method: "POST", key: "items", size: 2, fallback: "f" }))
      .rejects.toThrow("schedule-busy");
    expect(calls).toHaveLength(2);
  });

  it("기본 상한은 MAX_WRITE_BATCH_ITEMS(200)", async () => {
    await sendBatched("/api/x", Array.from({ length: 201 }, (_, i) => i), { method: "POST", key: "items", fallback: "f" });
    expect(calls.map((call) => JSON.parse(String(call.init?.body)).items.length)).toEqual([200, 1]);
  });
});

// 로그인 만료·계정 사용 중지는 이 한 곳이 알아보고 올린다 — 화면이 안내 뒤 로그아웃시킨다(사용자 결정 2026-11-18, A4-012).
// 예전에는 아무것도 올리지 않아 화면마다 "(invalid-token)" 같은 코드 토스트만 떴다.
describe("끝난 세션 알림", () => {
  it.each([
    [401, "invalid-token", "expired"],
    [401, "missing-token", "expired"],
    [403, "active-user-required", "inactive"],
  ] as const)("%i %s → %s를 올린다", async (status, code, reason) => {
    replies = [json({ error: code }, status)];
    await authedFetch("/api/x");
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith(reason);
  });

  it.each([
    [403, "admin-required"],
    [403, "editor-required"],
    [403, "must-change-password"],
    [403, "recent-login-required"],
    [401, undefined],
    [500, "invalid-token"],
    [409, "schedule-busy"],
  ])("%i %s → 올리지 않는다(세션은 살아 있다)", async (status, code) => {
    replies = [code === undefined ? new Response("<html>401</html>", { status }) : json({ error: code }, status)];
    await authedFetch("/api/x");
    expect(ended).not.toHaveBeenCalled();
  });

  it("호출부에는 종전대로 서버 코드로 실패가 돌아가고, 본문도 그대로 읽힌다", async () => {
    replies = [json({ error: "invalid-token" }, 401)];
    await expect(apiJson("/api/x", { fallback: "실패" })).rejects.toThrow(/^invalid-token$/);
    replies = [json({ error: "active-user-required" }, 403)];
    const response = await authedFetch("/api/x");
    expect(await readErrorCode(response)).toBe("active-user-required");
    expect(ended).toHaveBeenCalledTimes(2);
  });

  it("인증 없는 공개 API(auth: false)의 401·403은 올리지 않는다", async () => {
    replies = [json({ error: "invalid-token" }, 401)];
    await authedFetch("/api/signup", { method: "POST", json: {}, auth: false });
    expect(ended).not.toHaveBeenCalled();
  });

  it("한꺼번에 실패한 요청은 각각 올린다 — 한 번만 보이는 것은 화면 안내가 맡는다", async () => {
    replies = [json({ error: "invalid-token" }, 401), json({ error: "invalid-token" }, 401)];
    await Promise.all([authedFetch("/api/a"), authedFetch("/api/b")]);
    expect(ended).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["auth/user-token-expired", "expired", "invalid-token"],
    ["auth/invalid-user-token", "expired", "invalid-token"],
    ["auth/user-disabled", "inactive", "active-user-required"],
  ] as const)("웹 SDK가 토큰 갱신을 %s로 거부하면 %s를 올리고 서버와 같은 코드(%s)로 실패한다", async (sdkCode, reason, apiCode) => {
    auth.getIdToken.mockRejectedValue(Object.assign(new Error(`Firebase: Error (${sdkCode}).`), { code: sdkCode }));
    await expect(getRequiredIdToken()).rejects.toThrow(new RegExp(`^${apiCode}$`));
    expect(ended).toHaveBeenCalledWith(reason);
    expect(calls).toHaveLength(0);
  });

  it("망 오류 등 다른 토큰 오류는 올리지 않고 원래 오류를 그대로 던진다", async () => {
    const offline = Object.assign(new Error("Firebase: Error (auth/network-request-failed)."), { code: "auth/network-request-failed" });
    auth.getIdToken.mockRejectedValue(offline);
    await expect(authedFetch("/api/x")).rejects.toBe(offline);
    expect(ended).not.toHaveBeenCalled();
  });
});
