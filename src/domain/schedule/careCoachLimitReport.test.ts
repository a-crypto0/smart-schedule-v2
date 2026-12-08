// src/domain/schedule/careCoachLimitReport.test.ts
// 재계산 뒤 돌봄코치 한도 넘침 알림(설계 E41) — 인력의 그 달 60시간 이상, 대상자의 연간 한도 넘침. 고치지 않고 센다.
import { describe, expect, it } from "vitest";
import {
  CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS,
  findClientAnnualOverLimit,
  findWorkerMonthlyOverCap,
  withPlannedHours,
} from "@/domain/schedule/careCoachLimitReport";
import type { RecalcScheduleRow, RecalcUpdate } from "@/domain/schedule/scheduleRecalcPlan";

function shift(id: string, overrides: Partial<RecalcScheduleRow> = {}): RecalcScheduleRow {
  return {
    id,
    clientId: "c1",
    workerId: "w1",
    service: "돌봄코치",
    date: "2026-12-02",
    startTime: "09:00",
    endTime: "13:00",
    isOvernightEnd: false,
    hours: 4,
    bonusHours: 0,
    storedSplit: false,
    ...overrides,
  };
}

const days = (count: number, month = "2026-12") =>
  Array.from({ length: count }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);

describe("withPlannedHours", () => {
  it("계획에 든 근무만 새 실근무로 바꾼다 — dry-run도 재계산 뒤 모습으로 센다", () => {
    const rows = [shift("a", { hours: 3.5 }), shift("b", { hours: 3.5 })];
    const plan: RecalcUpdate[] = [{ row: rows[0], after: { hours: 4 }, message: "" }, { row: rows[1], after: { bonusHours: 1 }, message: "" }];
    expect(withPlannedHours(rows, plan).map((item) => item.hours)).toEqual([4, 3.5]);
  });
});

describe("findWorkerMonthlyOverCap", () => {
  it("상한은 60시간 미만이다(설계 결정 D6-08)", () => {
    expect(CARE_COACH_WORKER_MONTHLY_LIMIT_HOURS).toBe(60);
  });

  it("인력별·시작일 달별 돌봄코치 합이 60시간 이상이면 알린다 — 59.5는 통과, 공백·다른 서비스는 세지 않는다", () => {
    const rows = [
      ...days(15).map((date, index) => shift(`w1-${index}`, { date })),
      ...days(14).map((date, index) => shift(`w2-${index}`, { date, workerId: "w2" })),
      shift("w2-extra", { date: "2026-12-20", workerId: "w2", hours: 3.5 }),
      ...days(16).map((date, index) => shift(`vacant-${index}`, { date, workerId: "vacant" })),
      ...days(16).map((date, index) => shift(`daily-${index}`, { date, workerId: "w3", service: "일용근로" })),
    ];
    expect(findWorkerMonthlyOverCap(rows, { from: "2026-12-01" })).toEqual([
      { workerId: "w1", month: "2026-12", hours: 60, partial: false },
    ]);
  });

  it("합은 분으로 센다 — 2.4h × 25건(=60h)이 소수 합 59.99…h로 상한 아래에 숨지 않는다", () => {
    const rows = [...days(25).map((date, index) => shift(`w1-${index}`, { date, hours: 2.4 }))];
    expect(rows.reduce((sum, row) => sum + row.hours, 0)).toBeLessThan(60);
    expect(findWorkerMonthlyOverCap(rows, {})).toEqual([{ workerId: "w1", month: "2026-12", hours: 60, partial: false }]);
  });

  it("고칠 범위 밖 근무(앞뒤 여유로 읽은 것)는 빼고, 범위가 달의 일부만 덮으면 partial", () => {
    const rows = [
      ...days(15).map((date, index) => shift(`dec-${index}`, { date })),
      ...days(15, "2026-11").map((date, index) => shift(`nov-${index}`, { date })),
    ];
    expect(findWorkerMonthlyOverCap(rows, { from: "2026-12-01", to: "2026-12-20" })).toEqual([
      { workerId: "w1", month: "2026-12", hours: 60, partial: true },
    ]);
    expect(findWorkerMonthlyOverCap(rows, {})).toEqual([
      { workerId: "w1", month: "2026-11", hours: 60, partial: false },
      { workerId: "w1", month: "2026-12", hours: 60, partial: false },
    ]);
  });
});

describe("findClientAnnualOverLimit", () => {
  it("그 해 누계가 한도를 넘으면 알리고, 같으면 통과", () => {
    const pool = days(30).map((date, index) => shift(`s${index}`, { date }));
    expect(findClientAnnualOverLimit([
      { clientId: "c1", year: "2026", limitHours: 119, pool },
      { clientId: "c1", year: "2026", limitHours: 120, pool },
    ])).toEqual([{ clientId: "c1", year: "2026", usedHours: 120, limitHours: 119 }]);
  });

  it("연말 야간 근무는 해마다 귀속분만 센다 — 저장 판정과 같은 누계", () => {
    const pool = [
      shift("prev-night", { date: "2025-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true }),
      shift("jan", { date: "2026-01-05", hours: 3 }),
      shift("other-client", { date: "2026-01-06", clientId: "c2" }),
    ];
    expect(findClientAnnualOverLimit([{ clientId: "c1", year: "2026", limitHours: 4.5, pool }])).toEqual([
      { clientId: "c1", year: "2026", usedHours: 5, limitHours: 4.5 },
    ]);
  });

  it("한도 값이 잘못된 대상자(null)는 누계와 함께 알린다", () => {
    expect(findClientAnnualOverLimit([{ clientId: "c1", year: "2026", limitHours: null, pool: [shift("a")] }])).toEqual([
      { clientId: "c1", year: "2026", usedHours: 4, limitHours: null },
    ]);
  });
});
