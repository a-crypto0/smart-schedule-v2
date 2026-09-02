// src/domain/shared/pagination.test.ts
import { describe, expect, it } from "vitest";
import { clampPage, pageCountOf, pageItems, pageTokens } from "@/domain/shared/pagination";

describe("pageCountOf", () => {
  it("빈 목록도 1페이지다", () => {
    expect(pageCountOf(0, 20)).toBe(1);
  });

  it("나머지가 있으면 한 페이지 더", () => {
    expect(pageCountOf(20, 20)).toBe(1);
    expect(pageCountOf(21, 20)).toBe(2);
    expect(pageCountOf(41, 20)).toBe(3);
  });
});

describe("clampPage", () => {
  it("범위를 벗어난 번호를 눌러 담는다 — 삭제·검색으로 항목이 줄어도 빈 화면이 안 나온다", () => {
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(9, 3)).toBe(3);
    expect(clampPage(2, 3)).toBe(2);
    expect(clampPage(Number.NaN, 3)).toBe(1);
  });
});

describe("pageItems", () => {
  const items = Array.from({ length: 25 }, (_, index) => index + 1);

  it("페이지 단위로 자른다", () => {
    expect(pageItems(items, 1, 20)).toHaveLength(20);
    expect(pageItems(items, 2, 20)).toEqual([21, 22, 23, 24, 25]);
  });

  it("범위 밖 페이지는 마지막 페이지로 되돌린다", () => {
    expect(pageItems(items, 99, 20)).toEqual([21, 22, 23, 24, 25]);
  });
});

describe("pageTokens", () => {
  it("페이지가 적으면 전부 보여준다", () => {
    expect(pageTokens(1, 3)).toEqual([1, 2, 3]);
  });

  it("많으면 현재 주변만 남기고 생략한다 — 첫·마지막은 항상 포함", () => {
    expect(pageTokens(6, 12)).toEqual([1, "gap", 5, 6, 7, "gap", 12]);
    expect(pageTokens(1, 12)).toEqual([1, 2, "gap", 12]);
    expect(pageTokens(12, 12)).toEqual([1, "gap", 11, 12]);
  });
});
