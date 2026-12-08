// src/domain/payroll/rateTableImport.test.ts
import { describe, expect, it } from "vitest";
import { parseRateTableRows } from "@/domain/payroll/rateTableImport";

describe("parseRateTableRows", () => {
  it("imports valid rate rows and reports invalid rows", () => {
    const result = parseRateTableRows(2026, [
      ["service", "grade", "min", "max", "price"],
      ["방문요양", "1등급", 30, 60, "12,300"],
      ["invalid", "1등급", 30, 60, 1000],
      ["방문목욕", "공통", 60, 30, 1000],
    ]);

    expect(result.items).toEqual([
      {
        year: 2026,
        service: "방문요양",
        grade: "1등급",
        minMinutes: 30,
        maxMinutes: 60,
        basePrice: 12300,
      },
    ]);
    expect(result.errors).toHaveLength(2);
  });
});
