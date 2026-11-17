// src/constants/labels.test.ts
import { describe, expect, it } from "vitest";
import { WEEKDAY_LABELS } from "@/constants";

describe("WEEKDAY_LABELS", () => {
  it("Date#getDay() 순서(일=0)의 요일 한 글자다", () => {
    expect([...WEEKDAY_LABELS]).toEqual(["일", "월", "화", "수", "목", "금", "토"]);
    // 2026-11-15는 일요일, 2026-11-21은 토요일.
    expect(WEEKDAY_LABELS[new Date(2026, 10, 15).getDay()]).toBe("일");
    expect(WEEKDAY_LABELS[new Date(2026, 10, 21).getDay()]).toBe("토");
  });
});
