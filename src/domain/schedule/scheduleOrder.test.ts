// src/domain/schedule/scheduleOrder.test.ts
import { describe, expect, it } from "vitest";
import { sortSchedules } from "./scheduleOrder";

describe("sortSchedules", () => {
  it("날짜 → 시작 시각 순, 같은 시각은 들어온 순서를 지키고 원본은 그대로 둔다", () => {
    const rows = [
      { id: "b", date: "2026-03-02", startTime: "09:00" },
      { id: "c", date: "2026-03-01", startTime: "13:00" },
      { id: "a", date: "2026-03-02", startTime: "09:00" },
      { id: "d", date: "2026-03-01", startTime: "08:30" },
    ];
    expect(sortSchedules(rows).map((row) => row.id)).toEqual(["d", "c", "b", "a"]);
    expect(rows.map((row) => row.id)).toEqual(["b", "c", "a", "d"]);
  });
});
