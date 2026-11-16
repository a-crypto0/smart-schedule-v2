// src/domain/service/careCoachLimit.test.ts
import { describe, expect, it } from "vitest";
import { GLOSSARY } from "@/constants/glossary";
import { DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS } from "@/domain/service/careCoachLimit";

describe("DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS", () => {
  it("용어 설명(연간 풀)이 같은 기본값을 말한다", () => {
    expect(GLOSSARY.연간풀.def).toContain(`기본 ${DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS}시간`);
  });
});
