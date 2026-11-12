import { describe, expect, it } from "vitest";
import { hangulToKeys, typeAsHangul } from "./hangulTyping";
import { matchesNameQuery } from "./nameSearch";

describe("typeAsHangul — 영문 자판으로 친 검색어를 한글로", () => {
  it.each([
    ["rlatjdgh", "김성호"],
    ["qkrwldnjs", "박지원"],
    ["dhlrhk", "외과"],
    ["ekfr", "닭"],
    ["ekfrdl", "닭이"],
    ["rkqtdl", "값이"],
    ["Rkcl", "까치"],
    ["ghd rlf", "홍 길"],
    ["rt", "ㄱㅅ"],
    ["k", "ㅏ"],
  ])("%s → %s", (typed, expected) => {
    expect(typeAsHangul(typed)).toBe(expected);
  });

  it("영문이 없으면 입력을 그대로 돌려준다(한글 입력기의 조합을 끊지 않는다)", () => {
    for (const text of ["김", "기ㅁ", "ㄱㅅ", "홍길동 12", ""]) expect(typeAsHangul(text)).toBe(text);
  });

  it("이미 한글인 앞부분에 영문을 이어 치면 입력기처럼 이어서 조합한다", () => {
    expect(typeAsHangul("김r")).toBe("김ㄱ");
    expect(typeAsHangul("김k")).toBe("기마");
    expect(typeAsHangul("기a")).toBe("김");
    expect(typeAsHangul("ㄱk")).toBe("가");
  });

  it("hangulToKeys는 한글을 자판 키로 되돌린다", () => {
    expect(hangulToKeys("김성호")).toBe("rlatjdgh");
    expect(hangulToKeys("ㅡㅁ갸ㅁ")).toBe("maria");
    expect(hangulToKeys("외 1")).toBe("dhl 1");
  });
});

describe("matchesNameQuery — 한/영 키를 잊고 쳐도 찾는다", () => {
  it("영문 자판 검색어로 한글 이름을 찾는다", () => {
    expect(matchesNameQuery("김성호", "rlatjd")).toBe(true);
    expect(matchesNameQuery("김성호", "tjdgh")).toBe(true);
    expect(matchesNameQuery("김성호", "rt")).toBe(true); // ㄱㅅ 초성
    expect(matchesNameQuery("박지원", "rlatjd")).toBe(false);
  });

  it("한글 상태로 친 영문 이름도 찾고, 영문 그대로도 찾는다", () => {
    expect(matchesNameQuery("Maria", "ㅡㅁ갸ㅁ")).toBe(true);
    expect(matchesNameQuery("Maria", "mar")).toBe(true);
    expect(matchesNameQuery("김성호", "ㅡㅁ갸ㅁ")).toBe(false);
  });
});
