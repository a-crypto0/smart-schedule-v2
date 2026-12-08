// src/utils/fontScale.test.ts
import { describe, expect, it } from "vitest";
import { FONT_SCALES, fontScaleDatasetValue, normalizeFontScale } from "@/utils/fontScale";

describe("normalizeFontScale", () => {
  it("accepts valid keys", () => {
    expect(normalizeFontScale("large")).toBe("large");
    expect(normalizeFontScale("xlarge")).toBe("xlarge");
    expect(normalizeFontScale("normal")).toBe("normal");
  });

  it("falls back to normal for garbage/null", () => {
    expect(normalizeFontScale(null)).toBe("normal");
    expect(normalizeFontScale(undefined)).toBe("normal");
    expect(normalizeFontScale("huge")).toBe("normal");
    expect(normalizeFontScale("")).toBe("normal");
  });

  it("round-trips every defined scale", () => {
    FONT_SCALES.forEach((s) => {
      expect(normalizeFontScale(s.key)).toBe(s.key);
    });
  });
});

describe("fontScaleDatasetValue", () => {
  it("removes the attribute for normal and keeps it otherwise", () => {
    expect(fontScaleDatasetValue("normal")).toBeUndefined();
    expect(fontScaleDatasetValue("large")).toBe("large");
    expect(fontScaleDatasetValue("xlarge")).toBe("xlarge");
  });
});
