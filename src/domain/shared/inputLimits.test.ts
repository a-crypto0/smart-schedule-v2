// src/domain/shared/inputLimits.test.ts
import { describe, expect, it } from "vitest";
import { isValidFreeText, MAX_NOTE_LENGTH } from "@/domain/shared/inputLimits";

describe("isValidFreeText", () => {
  it("빈 문자열은 허용하되 상한을 넘는 자유문자열은 거부한다", () => {
    expect(isValidFreeText("")).toBe(true);
    expect(isValidFreeText("가".repeat(MAX_NOTE_LENGTH))).toBe(true);
    expect(isValidFreeText("가".repeat(MAX_NOTE_LENGTH + 1))).toBe(false);
  });
});
