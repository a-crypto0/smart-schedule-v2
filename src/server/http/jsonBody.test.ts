import { describe, expect, it } from "vitest";
import { assertApiRequestBodySize } from "@/server/http/jsonBody";

describe("assertApiRequestBodySize", () => {
  it("문자 수가 아니라 UTF-8 바이트 기준으로 제한한다", () => {
    expect(() => assertApiRequestBodySize("가", 3)).not.toThrow();
    expect(() => assertApiRequestBodySize("가", 2)).toThrow("request-too-large");
  });
});
