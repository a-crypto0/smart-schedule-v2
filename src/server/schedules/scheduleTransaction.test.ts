// src/server/schedules/scheduleTransaction.test.ts
import { describe, expect, it } from "vitest";
import { collectScheduleLockIds } from "@/server/schedules/scheduleTransaction";

describe("collectScheduleLockIds — 근무 변경을 직렬화하는 락 id", () => {
  it("근무가 차지하는 날짜마다 날짜 락을 건다(자정 넘김이면 익일까지, 중복 제거)", () => {
    expect(collectScheduleLockIds([
      { date: "2026-06-10", service: "활동지원", clientId: "c1" },
      { date: "2026-06-10", isOvernightEnd: true, service: "자부담", clientId: "c2" },
    ])).toEqual(["date-2026-06-10", "date-2026-06-11"]);
  });

  it("돌봄코치는 (귀속 연도·대상자) 연간 락을 더한다 — 연말 자정 넘김은 두 해 모두", () => {
    expect(collectScheduleLockIds([
      { date: "2026-12-31", isOvernightEnd: true, service: "돌봄코치", clientId: "c1" },
    ])).toEqual(["date-2026-12-31", "date-2027-01-01", "annual-2026-c1", "annual-2027-c1"]);
  });

  it("돌봄코치가 아니면 연간 락이 없다", () => {
    expect(collectScheduleLockIds([
      { date: "2026-12-31", isOvernightEnd: true, service: "활동지원", clientId: "c1" },
    ])).toEqual(["date-2026-12-31", "date-2027-01-01"]);
    expect(collectScheduleLockIds([])).toEqual([]);
  });
});
