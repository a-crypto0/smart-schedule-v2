// src/domain/payroll/rateSheet.test.ts
import { describe, expect, it } from "vitest";
import {
  calcAmount, parseRateInput, PAYROLL_PAY_TYPES, payRateKey, resolveRate, splitPayRateKey,
} from "@/domain/payroll/rateSheet";

describe("rateSheet helpers", () => {
  it("parses numeric input and rejects blanks/negatives/non-numbers", () => {
    expect(parseRateInput("12000")).toBe(12000);
    expect(parseRateInput("12,000")).toBe(12000);
    expect(parseRateInput("  ")).toBeNull();
    expect(parseRateInput("")).toBeNull();
    expect(parseRateInput("-5")).toBeNull();
    expect(parseRateInput("abc")).toBeNull();
  });

  it("resolves a specific rate over the default, treating 0 as set", () => {
    expect(resolveRate("a", { defaultRate: 100, rates: { a: 200 } })).toBe(200);
    expect(resolveRate("b", { defaultRate: 100, rates: { a: 200 } })).toBe(100);
    expect(resolveRate("a", { defaultRate: 100, rates: { a: 0 } })).toBe(0);
  });

  it("rounds amount to the nearest won", () => {
    expect(calcAmount(3.5, 10000)).toBe(35000);
    expect(calcAmount(3.33, 10000)).toBe(33300);
  });
});

describe("급여 시급 키 — 인력 × 급여 종류 (설계 D6-09)", () => {
  const sheet = { defaultRate: 10000, rates: { w1: 12000, "w1/돌봄코치": 15000, "w2/일용근로": 0 } };

  it("종류 키가 있으면 그 값, 없으면 옛 인력 키(모든 종류의 기본값), 그것도 없으면 기본 시급", () => {
    expect(resolveRate("w1", sheet, "돌봄코치")).toBe(15000);
    expect(resolveRate("w1", sheet, "일용근로")).toBe(12000);
    expect(resolveRate("w2", sheet, "돌봄코치")).toBe(10000);
    expect(resolveRate("w2", sheet, "일용근로")).toBe(0);
  });

  it("종류를 주지 않으면(자부담) id 키만 본다 — 종류 키는 섞이지 않는다", () => {
    expect(resolveRate("w1", sheet)).toBe(12000);
    expect(resolveRate("w2", sheet)).toBe(10000);
  });

  it("키는 문서 id에 없는 '/'로 잇고 되돌린다", () => {
    expect(payRateKey("w1", "주거코치 근무")).toBe("w1/주거코치 근무");
    expect(splitPayRateKey("w1/주거코치 근무")).toEqual({ id: "w1", payType: "주거코치 근무" });
    expect(splitPayRateKey("w1")).toEqual({ id: "w1" });
  });

  it("급여 종류는 급여 서비스와 주거코치 근무다", () => {
    expect(PAYROLL_PAY_TYPES).toEqual(["돌봄코치", "일용근로", "주거코치 근무"]);
  });
});
