// src/domain/voucher/patternHolidayPolicy.ts
import type { Pattern } from "@/types";

export type PatternHolidayPolicy = NonNullable<Pattern["holidayPolicy"]>;

const PATTERN_HOLIDAY_POLICIES: readonly PatternHolidayPolicy[] = [
  "include",
  "exclude",
  "only",
];

/** 기존 skipHolidays 문서와 새 holidayPolicy 문서를 동일하게 해석한다. */
export function resolvePatternHolidayPolicy(
  pattern: Pick<Pattern, "skipHolidays" | "holidayPolicy">,
): PatternHolidayPolicy {
  return pattern.holidayPolicy ?? (pattern.skipHolidays ? "exclude" : "include");
}

export function isPatternHolidayPolicy(value: unknown): value is PatternHolidayPolicy {
  return typeof value === "string" && PATTERN_HOLIDAY_POLICIES.includes(value as PatternHolidayPolicy);
}
