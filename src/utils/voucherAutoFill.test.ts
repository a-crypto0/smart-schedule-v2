import { describe, expect, it } from "vitest";
import { buildVoucherFillPlan, type VoucherFillInput } from "./voucherAutoFill";
import type { Client, Pattern, Schedule, UnitPrice } from "@/types";

const client = (over: Partial<Client>): Client => ({
  id: "c1",
  name: "김영희",
  assignedStaffIds: ["w1"],
  isActive: true,
  createdAt: "",
  ...over,
});

const pattern = (over: Partial<Pattern>): Pattern => ({
  id: "p1",
  clientId: "c1",
  clientName: "김영희",
  dayOfWeek: [1], // 월
  service: "활동지원",
  workerId: "w1",
  workerName: "박철수",
  startTime: "09:00",
  endTime: "12:00",
  skipHolidays: false,
  note: "",
  isActive: true,
  createdAt: "",
  ...over,
});

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "s1",
  date: "2026-06-01",
  clientId: "c1",
  clientName: "김영희",
  service: "활동지원",
  workerId: "w1",
  workerName: "박철수",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "u",
  updatedBy: "u",
  createdAt: "",
  updatedAt: "",
  ...over,
});

const baseInput = (over: Partial<VoucherFillInput>): VoucherFillInput => ({
  clients: [],
  year: 2026,
  month: 6,
  currentSchedules: [],
  historySchedules: [],
  patterns: [pattern({})],
  holidaySet: new Set(),
  monthHolidayNames: [],
  unitPrices: [],
  ...over,
});

describe("buildVoucherFillPlan — 활동지원 시간", () => {
  it("잔여 시간을 과거 조정(금요일 추가) 이력대로 빈 금요일에 채운다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ serviceLimits: { 활동지원: 40 } })],
        currentSchedules: [
          schedule({ id: "cur1", date: "2026-06-01" }),
          schedule({ id: "cur2", date: "2026-06-08" }),
        ], // 사용 6h, 잔여 34h
        historySchedules: [
          schedule({ id: "h1", date: "2026-05-01", startTime: "14:00", endTime: "16:00" }), // 금 14-16
          schedule({ id: "h2", date: "2026-05-08", startTime: "14:00", endTime: "16:00" }),
        ],
      }),
    );
    // 2026-06 금요일: 05,12,19,26 (4건)
    expect(plan.items).toHaveLength(4);
    expect(plan.items.every((i) => i.service === "활동지원" && i.startTime === "14:00")).toBe(true);
    const st = plan.byClient[0];
    expect(st.activityRemainingHours).toBe(34);
    expect(st.suggestedAddCount).toBe(4);
    expect(st.noHistory).toBe(false);
  });

  it("과거 조정 이력이 없으면 채우지 않고 noHistory로 표시한다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ serviceLimits: { 활동지원: 40 } })],
        currentSchedules: [schedule({ id: "cur1", date: "2026-06-01" })],
        historySchedules: [],
      }),
    );
    expect(plan.items).toHaveLength(0);
    expect(plan.byClient[0].noHistory).toBe(true);
  });

  it("한도 초과 시 조정된 근무만 뒤쪽부터 축소 제안하고 패턴 근무는 남긴다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ serviceLimits: { 활동지원: 10 } })],
        currentSchedules: [
          schedule({ id: "mon", date: "2026-06-01" }), // 패턴 월요일 3h
          schedule({ id: "fri1", date: "2026-06-05", startTime: "14:00", endTime: "20:00", hours: 6 }), // 조정 6h
          schedule({ id: "fri2", date: "2026-06-12", startTime: "14:00", endTime: "20:00", hours: 6 }), // 조정 6h
        ], // 사용 15h, 한도 10h → 5h 초과
      }),
    );
    expect(plan.byClient[0].activityRemainingHours).toBeLessThan(0);
    // 6h짜리 조정 근무 1건 축소로 초과 해소, 패턴 월요일은 유지
    expect(plan.removals).toHaveLength(1);
    expect(plan.removals[0].id).toBe("fri2"); // 뒤쪽(말일 방향) 먼저
    expect(plan.removals.some((r) => r.id === "mon")).toBe(false);
  });
});

describe("buildVoucherFillPlan — 장기요양 금액", () => {
  it("잔여 금액을 과거 LTC 조정 이력대로 채운다", () => {
    const unitPrices: UnitPrice[] = [
      {
        id: "u1",
        year: 2026,
        service: "방문요양",
        grade: "공통",
        minMinutes: 60,
        maxMinutes: 120,
        basePrice: 20000,
        createdAt: "",
      },
    ];
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ 장기요양Grade: "3등급", 장기요양MonthlyAmount: 100000 })],
        patterns: [pattern({ service: "방문요양" })], // 대상자에 패턴 존재(월요일 방문요양)
        currentSchedules: [],
        historySchedules: [
          schedule({
            id: "h1",
            date: "2026-05-05", // 화요일
            service: "방문요양",
            startTime: "09:00",
            endTime: "10:30",
            hours: 1.5,
          }),
        ],
        unitPrices,
      }),
    );
    // 2026-06 화요일: 02,09,16,23,30 (5건) × 20,000 = 100,000 (잔여 소진)
    expect(plan.items).toHaveLength(5);
    expect(plan.items.every((i) => i.service === "방문요양")).toBe(true);
    const st = plan.byClient[0];
    expect(st.ltcRemainingAmount).toBe(100000);
    expect(st.suggestedAddCount).toBe(5);
  });
});
