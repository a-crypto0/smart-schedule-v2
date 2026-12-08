// src/domain/service/voucherPricing.test.ts
import { describe, expect, it } from "vitest";
import { ltcAmountOf, ltcVisitSurchargeFactor, lookupUnitPrice } from "@/domain/service/voucherPricing";
import type { UnitPrice } from "@/types";

// workCalculation.test.ts에서 옮겨 왔다 — 금액 가산 배수는 시간 계산이 아니라 금액 규칙이다.
describe("ltcVisitSurchargeFactor", () => {
  const sunday = "2026-08-02"; // 일요일
  const weekday = "2026-08-03"; // 월요일
  const holiday = "2026-07-06"; // 공휴일로 지정할 평일(월요일)
  const noHolidays = new Set<string>();

  it("방문요양 평일은 가산 없음(1배)", () => {
    expect(ltcVisitSurchargeFactor("방문요양", weekday, noHolidays)).toBe(1);
  });

  it("방문요양 일요일은 1.3배", () => {
    expect(ltcVisitSurchargeFactor("방문요양", sunday, noHolidays)).toBe(1.3);
  });

  it("방문요양 공휴일은 1.5배", () => {
    expect(ltcVisitSurchargeFactor("방문요양", holiday, new Set([holiday]))).toBe(1.5);
  });

  it("공휴일이 일요일과 겹치면 공휴일 1.5배가 우선", () => {
    expect(ltcVisitSurchargeFactor("방문요양", sunday, new Set([sunday]))).toBe(1.5);
  });

  it("데이케어·방문목욕은 일요일·공휴일에도 가산 없음(방문요양만 대상)", () => {
    expect(ltcVisitSurchargeFactor("데이케어", sunday, noHolidays)).toBe(1);
    expect(ltcVisitSurchargeFactor("데이케어", holiday, new Set([holiday]))).toBe(1);
    expect(ltcVisitSurchargeFactor("방문목욕", sunday, noHolidays)).toBe(1);
    expect(ltcVisitSurchargeFactor("방문목욕", holiday, new Set([holiday]))).toBe(1);
  });

  it("요양급여가 아닌 서비스는 항상 1배", () => {
    expect(ltcVisitSurchargeFactor("활동지원", sunday, new Set([sunday]))).toBe(1);
  });

  it("기본단가 70,080원 → 일요일 91,104원 / 공휴일 105,120원", () => {
    const base = 70080;
    expect(Math.round(base * ltcVisitSurchargeFactor("방문요양", sunday, noHolidays))).toBe(91104);
    expect(
      Math.round(base * ltcVisitSurchargeFactor("방문요양", holiday, new Set([holiday]))),
    ).toBe(105120);
  });
});

describe("ltcAmountOf", () => {
  const prices: UnitPrice[] = [
    { id: "a", year: 2026, service: "방문요양", grade: "3등급", minMinutes: 60, maxMinutes: 90, basePrice: 25_590, createdAt: "", updatedAt: "" },
    { id: "b", year: 2026, service: "방문요양", grade: "공통", minMinutes: 90, maxMinutes: 120, basePrice: 37_880, createdAt: "", updatedAt: "" },
  ];

  it("실근무를 분으로 반올림해 단가 구간을 찾고 금액 가산 배수를 곱해 원 단위로 반올림한다", () => {
    expect(lookupUnitPrice("방문요양", "3등급", 60, prices)).toBe(25_590);
    expect(ltcAmountOf("방문요양", "3등급", 1, "2026-08-03", prices, new Set())).toBe(25_590);
    expect(ltcAmountOf("방문요양", "3등급", 1, "2026-08-02", prices, new Set())).toBe(33_267); // 일요일 1.3
    expect(ltcAmountOf("방문요양", "5등급", 1.5, "2026-08-03", prices, new Set(["2026-08-03"]))).toBe(56_820); // 공통·공휴일 1.5
    expect(ltcAmountOf("방문요양", "3등급", 0.5, "2026-08-03", prices, new Set())).toBe(0); // 구간 밖
    expect(ltcAmountOf("활동지원", "3등급", 1, "2026-08-03", prices, new Set())).toBe(0);
  });
});
