// src/domain/access/accountProfile.test.ts
import { describe, expect, it } from "vitest";
import {
  MAX_MEMO_LENGTH,
  MAX_ORGANIZATIONS,
  MAX_ORGANIZATION_LENGTH,
  sanitizeMemo,
  sanitizeOrganizations,
} from "@/domain/access/accountProfile";

describe("sanitizeOrganizations", () => {
  it("trims, drops empties, and dedupes while preserving order", () => {
    expect(sanitizeOrganizations(["  행복재가센터 ", "나눔케어", "행복재가센터", "  "]))
      .toEqual(["행복재가센터", "나눔케어"]);
  });

  it("ignores non-array and non-string entries", () => {
    expect(sanitizeOrganizations("행복재가센터")).toEqual([]);
    expect(sanitizeOrganizations([1, null, {}, "케어"])).toEqual(["케어"]);
    expect(sanitizeOrganizations(undefined)).toEqual([]);
  });

  it("caps count and length", () => {
    const many = Array.from({ length: MAX_ORGANIZATIONS + 5 }, (_, i) => `기관${i}`);
    expect(sanitizeOrganizations(many)).toHaveLength(MAX_ORGANIZATIONS);
    const long = "가".repeat(MAX_ORGANIZATION_LENGTH + 20);
    expect(sanitizeOrganizations([long])[0]).toHaveLength(MAX_ORGANIZATION_LENGTH);
  });
});

describe("sanitizeMemo", () => {
  it("trims and returns empty string for non-strings", () => {
    expect(sanitizeMemo("  수요일은 17시까지만  ")).toBe("수요일은 17시까지만");
    expect(sanitizeMemo("   ")).toBe("");
    expect(sanitizeMemo(undefined)).toBe("");
    expect(sanitizeMemo(42)).toBe("");
  });

  it("caps length", () => {
    expect(sanitizeMemo("a".repeat(MAX_MEMO_LENGTH + 100))).toHaveLength(MAX_MEMO_LENGTH);
  });
});
