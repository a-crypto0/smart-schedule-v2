import { describe, expect, it } from "vitest";
import { buildVoucherTableRows } from "@/features/calendar/components/helpers/voucherTable";
import type { ServiceRow } from "@/domain/client/clientMonthSummary";

const row = (over: Partial<ServiceRow>): ServiceRow => ({
  service: "활동지원",
  usedHours: 0,
  bonusHours: 0,
  limitHours: undefined,
  carryoverHours: 0,
  복지부Base: 0,
  extendedDeduction: 0,
  holidayBonusHours: 0,
  effectiveLimitHours: undefined,
  totalCost: 0,
  workerBreakdown: {},
  workerBonusBreakdown: {},
  nextCarryover: 0,
  visitCount: 0,
  ...over,
});

describe("buildVoucherTableRows", () => {
  it("splits 사용 into 실근무 and 가산 (usedHours already includes 가산)", () => {
    // 스크린샷 검산: 배정 241.5 / 실근무 211.5 / 가산 28 / 사용 239.5 / 잔여 2
    const [table] = buildVoucherTableRows([
      row({ usedHours: 239.5, bonusHours: 28, effectiveLimitHours: 241.5 }),
    ]);

    expect(table.assigned).toBe(241.5);
    expect(table.baseUsed).toBe(211.5);
    expect(table.bonus).toBe(28);
    expect(table.used).toBe(239.5);
    expect(table.remaining).toBe(2);
    expect(table.unit).toBe("h");
  });

  it("leaves 배정·잔여 empty when the client has no limit for the service", () => {
    const [table] = buildVoucherTableRows([row({ service: "자부담", usedHours: 31 })]);

    expect(table.assigned).toBeUndefined();
    expect(table.remaining).toBeUndefined();
    expect(table.baseUsed).toBe(31);
  });

  it("reports 잔여 as a negative number when 사용 exceeds 배정", () => {
    const [table] = buildVoucherTableRows([
      row({ usedHours: 250, bonusHours: 10, effectiveLimitHours: 240 }),
    ]);

    expect(table.remaining).toBe(-10);
  });

  it("counts 시니어 in 회 and keeps 가산 out of the 회차 column", () => {
    // 시니어는 usedHours가 회차다. 가산 시간을 같은 열에 섞으면 단위가 깨진다.
    const [table] = buildVoucherTableRows([
      row({ service: "시니어", usedHours: 18, bonusHours: 4, effectiveLimitHours: 18 }),
    ]);

    expect(table.unit).toBe("회");
    expect(table.bonus).toBe(0);
    expect(table.baseUsed).toBe(18);
    expect(table.used).toBe(18);
    expect(table.remaining).toBe(0);
  });

  it("suffixes the LTC label with the visit count", () => {
    const [table] = buildVoucherTableRows([
      row({ service: "방문요양", usedHours: 24, visitCount: 12 }),
    ]);

    expect(table.label).toBe("방문요양 · 12회");
  });

  it("keeps the plain label when an LTC service has no visits attributed to this month", () => {
    const [table] = buildVoucherTableRows([row({ service: "방문목욕", usedHours: 2 })]);

    expect(table.label).toBe("방문목욕");
  });

  it("builds worker sub rows whose 실근무 sums back to the voucher row", () => {
    const [table] = buildVoucherTableRows([
      row({
        usedHours: 239.5,
        bonusHours: 28,
        effectiveLimitHours: 241.5,
        // workerBreakdown은 실근무+가산 합계다(도메인 계약).
        workerBreakdown: { 김가순: 138.5, 김정우: 83.5, 공백: 17.5 },
        workerBonusBreakdown: { 김가순: 16, 김정우: 8, 공백: 4 },
      }),
    ]);

    expect(table.children.map((child) => [child.label, child.baseUsed, child.bonus, child.used])).toEqual([
      ["김가순", 122.5, 16, 138.5],
      ["김정우", 75.5, 8, 83.5],
      ["공백", 13.5, 4, 17.5],
    ]);
    const baseSum = table.children.reduce((sum, child) => sum + child.baseUsed, 0);
    expect(baseSum).toBe(table.baseUsed);
  });

  it("sorts sub rows by 사용 descending, then by name for a tie", () => {
    const [table] = buildVoucherTableRows([
      row({ usedHours: 30, workerBreakdown: { 박철수: 10, 김영희: 10, 이한나: 10 } }),
    ]);

    expect(table.children.map((child) => child.label)).toEqual(["김영희", "박철수", "이한나"]);
  });

  it("keeps the row order the domain produced", () => {
    const rows = buildVoucherTableRows([
      row({ service: "활동지원", usedHours: 239.5 }),
      row({ service: "주간활동", usedHours: 140 }),
      row({ service: "자부담", usedHours: 31 }),
    ]);

    expect(rows.map((entry) => entry.key)).toEqual(["활동지원", "주간활동", "자부담"]);
  });

  it("rounds derived hours to 2 decimals so float noise never reaches the table", () => {
    const [table] = buildVoucherTableRows([
      row({ usedHours: 0.30000000000000004, bonusHours: 0.1 }),
    ]);

    expect(table.baseUsed).toBe(0.2);
  });
});
