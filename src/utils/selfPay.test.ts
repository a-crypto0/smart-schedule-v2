import { describe, expect, it } from "vitest";
import {
  applySelfPayRates,
  buildSelfPayCsv,
  calcSelfPayEntry,
  summarizeSelfPay,
} from "./selfPay";
import type { Schedule } from "@/types";

const base = {
  id: "sp-1",
  date: "2026-06-01", // 월요일
  clientId: "client-1",
  clientName: "대상자A",
  service: "자부담",
  workerId: "worker-1",
  workerName: "지원인력1",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin-1",
  updatedBy: "admin-1",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
} satisfies Schedule;

describe("self-pay aggregation", () => {
  it("ignores non-자부담 schedules", () => {
    expect(calcSelfPayEntry({ ...base, service: "활동지원" }, new Set())).toBeNull();
  });

  it("computes basic + night bonus hours like 활동지원 (no break deduction)", () => {
    // 20:00-23:00 → 야간 22:00-23:00 = 1h * 0.5 = 0.5h 가산
    const entry = calcSelfPayEntry({ ...base, startTime: "20:00", endTime: "23:00" }, new Set());
    expect(entry?.basicHours).toBe(3);
    expect(entry?.bonusHours).toBe(0.5);
    expect(entry?.totalHours).toBe(3.5);
  });

  it("groups entries by client and totals billable hours", () => {
    const summary = summarizeSelfPay({
      schedules: [
        base,
        { ...base, id: "sp-2", date: "2026-06-03", endTime: "13:00" }, // 4h, client-1
        { ...base, id: "sp-3", clientId: "client-2", clientName: "대상자B" }, // 3h, client-2
        { ...base, id: "ignored", service: "방문요양" },
      ],
      holidaySet: new Set<string>(),
    });

    expect(summary.rows.map((r) => r.clientName)).toEqual(["대상자A", "대상자B"]);
    const a = summary.rows.find((r) => r.clientId === "client-1")!;
    expect(a.entryCount).toBe(2);
    expect(a.totalHours).toBe(7); // 3 + 4
    expect(summary.total.totalHours).toBe(10); // 3 + 4 + 3
  });

  it("applies per-client rate with default fallback", () => {
    const summary = summarizeSelfPay({
      schedules: [
        base, // client-1, 3h
        { ...base, id: "sp-3", clientId: "client-2", clientName: "대상자B" }, // 3h
      ],
      holidaySet: new Set<string>(),
    });
    const cost = applySelfPayRates(summary, { defaultRate: 10000, rates: { "client-1": 20000 } });

    const a = cost.rows.find((r) => r.clientId === "client-1")!;
    const b = cost.rows.find((r) => r.clientId === "client-2")!;
    expect(a.monthlyCost).toBe(60000); // 3h * 20000
    expect(b.monthlyCost).toBe(30000); // 3h * 10000 (기본)
    expect(cost.totalCost).toBe(90000);
  });

  it("builds CSV with cost columns when a rate sheet is given", () => {
    const summary = summarizeSelfPay({ schedules: [base], holidaySet: new Set<string>() });
    const csv = buildSelfPayCsv(summary, { year: 2026, month: 6 }, { defaultRate: 10000, rates: {} });

    expect(csv.split("\n")[0]).toBe("2026년 6월 자부담 명세서");
    expect(csv).toContain("구분,일자,대상자,지원인력,기본시간,가산시간,청구시간,시급,금액");
    expect(csv).toContain("상세,2026-06-01,대상자A,지원인력1,3,0,3,10000,30000");
    expect(csv).toContain("합계,,전체,,3,0,3,,30000");
  });

  it("omits cost columns when no rate sheet is given", () => {
    const summary = summarizeSelfPay({ schedules: [base], holidaySet: new Set<string>() });
    const csv = buildSelfPayCsv(summary, { year: 2026, month: 6 });

    expect(csv).toContain("구분,일자,대상자,지원인력,기본시간,가산시간,청구시간");
    expect(csv).not.toContain("시급");
  });
});
