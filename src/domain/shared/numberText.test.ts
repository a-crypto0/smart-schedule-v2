// src/domain/shared/numberText.test.ts
import { describe, expect, it } from "vitest";
import { caretAfterSignificant, groupThousands, sanitizeNumberText } from "@/domain/shared/numberText";

describe("sanitizeNumberText", () => {
  it("숫자만 남긴다 — 쉼표·공백·글자·부호를 버린다", () => {
    expect(sanitizeNumberText("1,200,000")).toBe("1200000");
    expect(sanitizeNumberText(" 12 000원")).toBe("12000");
    expect(sanitizeNumberText("-500")).toBe("500");
    expect(sanitizeNumberText("")).toBe("");
  });

  it("정수 칸은 마침표도 버리고, 소수 칸은 첫 마침표 하나만 남긴다", () => {
    expect(sanitizeNumberText("12.5")).toBe("125");
    expect(sanitizeNumberText("12.5", { decimals: true })).toBe("12.5");
    expect(sanitizeNumberText("1.2.3", { decimals: true })).toBe("1.23");
    expect(sanitizeNumberText("12.", { decimals: true })).toBe("12.");
  });

  it("전각 숫자(IME)를 반각으로 받는다", () => {
    expect(sanitizeNumberText("１２，０００")).toBe("12000");
    expect(sanitizeNumberText("３．５", { decimals: true })).toBe("3.5");
  });
});

describe("groupThousands", () => {
  it("정수 부분만 세 자리마다 쉼표를 넣는다", () => {
    expect(groupThousands("")).toBe("");
    expect(groupThousands("999")).toBe("999");
    expect(groupThousands("1000")).toBe("1,000");
    expect(groupThousands("1200000")).toBe("1,200,000");
    expect(groupThousands("1234.5")).toBe("1,234.5");
    expect(groupThousands("1234.")).toBe("1,234.");
    expect(groupThousands("0.25")).toBe("0.25");
  });
});

describe("caretAfterSignificant", () => {
  it("쉼표를 건너뛰고 숫자 N개 뒤의 위치를 돌려준다", () => {
    expect(caretAfterSignificant("1,200,000", 0)).toBe(0);
    expect(caretAfterSignificant("1,200,000", 1)).toBe(1);
    expect(caretAfterSignificant("1,200,000", 2)).toBe(3);
    expect(caretAfterSignificant("1,200,000", 7)).toBe(9);
    expect(caretAfterSignificant("1,200", 99)).toBe(5);
  });
});
