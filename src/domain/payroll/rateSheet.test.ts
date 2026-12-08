// src/domain/payroll/rateSheet.test.ts
import { describe, expect, it } from "vitest";
import { calcAmount, parseRateInput, resolveRate } from "@/domain/payroll/rateSheet";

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
