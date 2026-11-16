// src/server/http/requestParams.test.ts
import { describe, expect, it } from "vitest";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { parseIdBatch, parsePeriod } from "@/server/http/requestParams";

describe("parsePeriod", () => {
  it("2020~2100년·1~12월만 받는다", () => {
    expect(parsePeriod(new URLSearchParams("year=2026&month=11"))).toEqual({ year: 2026, month: 11 });
    for (const query of ["year=2019&month=1", "year=2101&month=1", "year=2026&month=0", "year=2026&month=13", "year=2026.5&month=1", "month=1", ""]) {
      expect(() => parsePeriod(new URLSearchParams(query)), query).toThrow("invalid-report-params");
    }
  });
});

describe("parseIdBatch", () => {
  const valid = (id: string) => id.length > 0 && !id.includes("/");

  it("문자열 id 1~상한건을 그대로 돌려준다", () => {
    expect(parseIdBatch({ ids: ["a", "b"] }, "invalid-x-batch", valid)).toEqual(["a", "b"]);
    const full = Array.from({ length: MAX_WRITE_BATCH_ITEMS }, (_, index) => `id${index}`);
    expect(parseIdBatch({ ids: full }, "invalid-x-batch", valid)).toHaveLength(MAX_WRITE_BATCH_ITEMS);
  });

  it("비었거나·상한을 넘거나·문자열이 아니거나·형식이 틀리면 라우트의 오류 코드로 거부한다", () => {
    const tooMany = Array.from({ length: MAX_WRITE_BATCH_ITEMS + 1 }, (_, index) => `id${index}`);
    for (const body of [{}, { ids: "a" }, { ids: [] }, { ids: tooMany }, { ids: ["a", 1] }, { ids: ["a/b"] }]) {
      expect(() => parseIdBatch(body, "invalid-x-batch", valid)).toThrow("invalid-x-batch");
    }
  });
});
