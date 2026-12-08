// src/domain/voucher/patternHolidayPolicy.ts
import type { Pattern } from "@/types";

export type PatternHolidayPolicy = NonNullable<Pattern["holidayPolicy"]>;

/** 패턴 공휴일 처리 코드표(설계 D5-01) — 표 선언 순서 = 패턴 창 선택지 순서. 라벨은 패턴 창·패턴 목록이 함께 쓴다. */
export const PATTERN_HOLIDAY_POLICY_TABLE = {
  include: { label: "요일대로" },
  exclude: { label: "공휴일 제외" },
  only: { label: "공휴일만" },
} as const satisfies Record<PatternHolidayPolicy, { label: string }>;

export const PATTERN_HOLIDAY_POLICIES = Object.keys(PATTERN_HOLIDAY_POLICY_TABLE) as readonly PatternHolidayPolicy[];

/** 기존 skipHolidays 문서와 새 holidayPolicy 문서를 동일하게 해석한다. */
export function resolvePatternHolidayPolicy(
  pattern: Pick<Pattern, "skipHolidays" | "holidayPolicy">,
): PatternHolidayPolicy {
  return pattern.holidayPolicy ?? (pattern.skipHolidays ? "exclude" : "include");
}

export function isPatternHolidayPolicy(value: unknown): value is PatternHolidayPolicy {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PATTERN_HOLIDAY_POLICY_TABLE, value);
}
