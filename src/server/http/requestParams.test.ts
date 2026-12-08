// src/server/http/requestParams.test.ts
import { describe, expect, it } from "vitest";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import {
  assertUniqueIds,
  parseIdArray,
  parseIdBatch,
  parseIdList,
  parseOptionalMonth,
  parsePeriod,
  parsePeriodYear,
} from "@/server/http/requestParams";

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
    expect(parseIdBatch({ ids: ["a", "b"] }, "invalid-todo-batch", valid)).toEqual(["a", "b"]);
    const full = Array.from({ length: MAX_WRITE_BATCH_ITEMS }, (_, index) => `id${index}`);
    expect(parseIdBatch({ ids: full }, "invalid-todo-batch", valid)).toHaveLength(MAX_WRITE_BATCH_ITEMS);
  });

  it("비었거나·상한을 넘거나·문자열이 아니거나·형식이 틀리면 라우트의 오류 코드로 거부한다", () => {
    const tooMany = Array.from({ length: MAX_WRITE_BATCH_ITEMS + 1 }, (_, index) => `id${index}`);
    for (const body of [{}, { ids: "a" }, { ids: [] }, { ids: tooMany }, { ids: ["a", 1] }, { ids: ["a/b"] }]) {
      expect(() => parseIdBatch(body, "invalid-todo-batch", valid)).toThrow("invalid-todo-batch");
    }
  });
});

describe("parsePeriodYear · parseOptionalMonth — 현황 이월의 year·through", () => {
  it("연도만 본다(2020~2100)", () => {
    expect(parsePeriodYear(new URLSearchParams("year=2026"))).toBe(2026);
    for (const query of ["year=2019", "year=2101", "year=2026.5", ""]) {
      expect(() => parsePeriodYear(new URLSearchParams(query)), query).toThrow("invalid-report-params");
    }
  });

  it("선택 월 — 없으면 undefined, 빈 값·범위 밖·소수는 거부", () => {
    expect(parseOptionalMonth(new URLSearchParams("year=2026"), "through")).toBeUndefined();
    expect(parseOptionalMonth(new URLSearchParams("through=12"), "through")).toBe(12);
    for (const query of ["through=", "through=0", "through=13", "through=1.5", "through=x"]) {
      expect(() => parseOptionalMonth(new URLSearchParams(query), "through"), query).toThrow("invalid-report-params");
    }
  });
});

describe("parseIdList — by-clients·by-workers의 id 목록 쿼리", () => {
  it("공백을 다듬고 빈 칸·중복을 버린다", () => {
    expect(parseIdList(new URLSearchParams("ids= a ,a,,b"), "ids", 30)).toEqual(["a", "b"]);
    expect(parseIdList(new URLSearchParams(""), "ids", 30)).toEqual([]);
  });

  it("상한을 넘거나 문서 id 규칙을 어기면 invalid-report-params", () => {
    const many = Array.from({ length: 4 }, (_, index) => `id${index}`).join(",");
    for (const ids of [many, "a/b", "..", "__x__", "x".repeat(2000)]) {
      expect(() => parseIdList(new URLSearchParams({ ids }), "ids", 3), ids.slice(0, 20)).toThrow("invalid-report-params");
    }
  });
});

describe("parseIdArray — 크기는 경로마다 따로 본다", () => {
  const valid = (id: string) => id.length > 0 && !id.includes("/");

  it("배열이 아니면 빈 목록, 모양만 검사한다(빈 배열·상한 초과도 통과)", () => {
    expect(parseIdArray(undefined, "invalid-schedule-ids", valid)).toEqual([]);
    expect(parseIdArray("a", "invalid-schedule-ids", valid)).toEqual([]);
    expect(parseIdArray([], "invalid-schedule-ids", valid)).toEqual([]);
    expect(parseIdArray(Array.from({ length: MAX_WRITE_BATCH_ITEMS + 1 }, (_, index) => `id${index}`), "invalid-schedule-ids", valid))
      .toHaveLength(MAX_WRITE_BATCH_ITEMS + 1);
  });

  it("문자열이 아니거나 형식이 틀리면 그 경로의 코드", () => {
    for (const value of [["a", 1], ["a/b"], [null]]) {
      expect(() => parseIdArray(value, "invalid-schedule-ids", valid)).toThrow("invalid-schedule-ids");
    }
  });
});

describe("assertUniqueIds — 같은 id 두 번은 그 경로의 코드(A3-042)", () => {
  it("중복이 없으면 통과(빈 목록 포함), 하나라도 겹치면 거부", () => {
    expect(() => assertUniqueIds([], "invalid-schedule-ids")).not.toThrow();
    expect(() => assertUniqueIds(["a", "b"], "invalid-schedule-ids")).not.toThrow();
    expect(() => assertUniqueIds(["a", "b", "a"], "invalid-schedule-ids")).toThrow("invalid-schedule-ids");
  });
});
