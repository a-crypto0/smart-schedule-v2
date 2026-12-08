// src/domain/shared/nameSearch.test.ts
import { describe, expect, it } from "vitest";
import { matchesNameQuery, toChosung } from "@/domain/shared/nameSearch";

describe("toChosung", () => {
  it("reduces 한글 음절 to their leading consonant", () => {
    expect(toChosung("김가순")).toBe("ㄱㄱㅅ");
  });

  it("keeps 쌍자음 초성 as-is", () => {
    expect(toChosung("빵집")).toBe("ㅃㅈ");
  });

  it("leaves non-한글 characters untouched", () => {
    expect(toChosung("Kim 김A1")).toBe("Kim ㄱA1");
  });
});

describe("matchesNameQuery", () => {
  it("matches everything when the query is empty or blank", () => {
    expect(matchesNameQuery("김가순", "")).toBe(true);
    expect(matchesNameQuery("김가순", "   ")).toBe(true);
  });

  it("matches on a substring of the name", () => {
    expect(matchesNameQuery("김가순", "가순")).toBe(true);
    expect(matchesNameQuery("김가순", "김")).toBe(true);
    expect(matchesNameQuery("김가순", "박")).toBe(false);
  });

  it("ignores case for latin names", () => {
    expect(matchesNameQuery("Anna Kim", "anna")).toBe(true);
  });

  it("matches 초성 when the query is consonants only", () => {
    // 150명 목록에서 두 글자만 눌러 한두 명으로 줄이는 경로다.
    expect(matchesNameQuery("김가순", "ㄱㄱ")).toBe(true);
    expect(matchesNameQuery("김가순", "ㄱㅅ")).toBe(true); // "가순"의 초성 — 이름 중간부터도 걸린다
    expect(matchesNameQuery("김정우", "ㄱㅈ")).toBe(true);
    expect(matchesNameQuery("박한나", "ㄱㅈ")).toBe(false);
  });

  it("matches a single consonant as a prefix-ish filter", () => {
    expect(matchesNameQuery("박한나", "ㅂ")).toBe(true);
    expect(matchesNameQuery("김가순", "ㅂ")).toBe(false);
  });

  it("does not fall back to 초성 once the query has a full 음절", () => {
    // "ㄱ가"처럼 섞인 입력은 조합 중인 글자다 — 초성으로 해석하면 엉뚱한 사람이 뜬다.
    expect(matchesNameQuery("김가순", "ㄱ가")).toBe(false);
  });

  it("trims surrounding spaces from the query", () => {
    expect(matchesNameQuery("김가순", "  가순 ")).toBe(true);
  });
});
