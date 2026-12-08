// src/domain/shared/rounding.test.ts
import { describe, expect, it } from "vitest";
import { round1, round2, roundMinutesToHalfHour } from "@/domain/shared/rounding";

describe("rounding", () => {
  it("인라인 식과 같은 값을 낸다 — 부동소수 잔재를 지운다", () => {
    for (const n of [0.1 + 0.2, 1.005, 2.675, -0.125, 7.5 / 60 * 60, 1 / 3, 239.99999999]) {
      expect(round2(n)).toBe(Math.round(n * 100) / 100);
      expect(round1(n)).toBe(Math.round(n * 10) / 10);
    }
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round1(7.25)).toBe(7.3);
  });
});

describe("roundMinutesToHalfHour", () => {
  it("30분 격자로 반올림한다 — 15분은 올림(Math.round)", () => {
    expect(roundMinutesToHalfHour(55)).toBe(60);
    expect(roundMinutesToHalfHour(44)).toBe(30);
    expect(roundMinutesToHalfHour(45)).toBe(60);
    expect(roundMinutesToHalfHour(14)).toBe(0);
    expect(roundMinutesToHalfHour(15)).toBe(30);
    expect(roundMinutesToHalfHour(480)).toBe(480);
  });
});
