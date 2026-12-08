// src/server/http/jsonBody.test.ts
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { assertApiRequestBodySize, readJsonBody } from "@/server/http/jsonBody";

describe("assertApiRequestBodySize", () => {
  it("문자 수가 아니라 UTF-8 바이트 기준으로 제한한다", () => {
    expect(() => assertApiRequestBodySize("가", 3)).not.toThrow();
    expect(() => assertApiRequestBodySize("가", 2)).toThrow("request-too-large");
  });
});

function post(body: string): NextRequest {
  return new NextRequest("https://example.test/api/x", { method: "POST", body });
}

// B5-017·A3-014 — 본문 `null`을 구조 분해하던 라우트가 TypeError 500(원문 포함)을 냈다.
describe("readJsonBody — JSON 객체만 받는다", () => {
  it("객체는 그대로 돌려준다", async () => {
    await expect(readJsonBody(post('{"uid":"u1"}'))).resolves.toEqual({ uid: "u1" });
  });

  it.each(["null", "[]", '[{"uid":"u1"}]', "5", '"text"', "true"])("본문 %s → invalid-json", async (raw) => {
    await expect(readJsonBody(post(raw))).rejects.toThrow("invalid-json");
  });

  it("JSON이 아니면 invalid-json", async () => {
    await expect(readJsonBody(post("{"))).rejects.toThrow("invalid-json");
  });

  it("json()만 있는 요청(통합 테스트 어댑터)도 같은 검사를 거친다", async () => {
    const jsonOnly = (value: unknown) => ({
      headers: new Headers(),
      json: async () => value,
    }) as unknown as NextRequest;
    await expect(readJsonBody(jsonOnly({ ok: true }))).resolves.toEqual({ ok: true });
    await expect(readJsonBody(jsonOnly(null))).rejects.toThrow("invalid-json");
    const broken = {
      headers: new Headers(),
      json: async () => { throw new SyntaxError("Unexpected token"); },
    } as unknown as NextRequest;
    await expect(readJsonBody(broken)).rejects.toThrow("invalid-json");
  });
});
