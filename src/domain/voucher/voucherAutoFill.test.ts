// src/domain/voucher/voucherAutoFill.test.ts
import { describe, expect, it } from "vitest";
import { buildVoucherFillPlan, type VoucherFillInput } from "@/domain/voucher/voucherAutoFill";
import type { Client, Pattern, Schedule, UnitPrice } from "@/types";
import { LTC_MONTHLY_LIMIT_SERVICE } from "@/domain/service/ltcMonthlyLimit";
import { monthlyUsageToSchedules } from "@/domain/schedule/monthlyUsage";
import { validateScheduleInput } from "@/domain/schedule/scheduleValidation";

/** 단가표의 3등급 재가급여 월 한도액 행(ltcMonthlyLimit) — 대상자는 등급만 갖는다. */
const ltcLimitRow = (basePrice: number): UnitPrice => ({
  id: "limit3", year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade: "3등급", minMinutes: 0, maxMinutes: 0, basePrice,
  createdAt: "", updatedAt: "",
});

const client = (over: Partial<Client>): Client => ({
  id: "c1",
  name: "김영희",
  assigneeIds: ["w1"],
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
  createdAt: "", updatedAt: "",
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
  it("사용량 요약을 학습해 빈 지원인력의 00시 근무를 제안하지 않는다", () => {
    const plan = buildVoucherFillPlan(baseInput({
      clients: [client({ serviceLimits: { 활동지원: 40 } })],
      historySchedules: monthlyUsageToSchedules([{ clientId: "c1", service: "활동지원", month: "2026-05", hours: 18, bonusHours: 2 }]),
    }));
    expect(plan.additions).toEqual([]);
    expect(plan.byClient[0].noHistory).toBe(true);
  });

  it("사용량 요약과 함께 실제 이번 달 조정을 재사용하고 API에 저장 가능한 근무만 만든다", () => {
    const plan = buildVoucherFillPlan(baseInput({
      clients: [client({ serviceLimits: { 활동지원: 40 } })],
      historySchedules: monthlyUsageToSchedules([{ clientId: "c1", service: "활동지원", month: "2026-05", hours: 18, bonusHours: 2 }]),
      currentSchedules: [schedule({ date: "2026-06-05", startTime: "14:00", endTime: "16:00", hours: 2 })],
    }));
    expect(plan.additions.map((item) => item.date)).toEqual(["2026-06-12", "2026-06-19", "2026-06-26"]);
    expect(plan.additions.every((item) => validateScheduleInput(item).workerId === "w1")).toBe(true);
  });

  it("월말 익일 근무의 실근무와 가산을 자정 이후 몫만 익월 사용량에 반영한다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        year: 2026,
        month: 8,
        clients: [client({ serviceLimits: { 활동지원: 40 } })],
        currentSchedules: [schedule({
          id: "month-end",
          date: "2026-07-31",
          startTime: "22:00",
          endTime: "08:00",
          isOvernightEnd: true,
          hours: 10,
          bonusHours: 4,
        })],
      }),
    );

    const activity = plan.byClient[0].vouchers.find((voucher) => voucher.kind === "activity")!;
    expect(activity.used).toBe(11); // 실근무 8h + 평일 야간 가산 3h
    expect(activity.remaining).toBe(29);
  });

  it("잔여 시간을 과거 조정(금요일 추가) 이력대로 빈 금요일에 채운다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ serviceLimits: { 활동지원: 40 } })],
        currentSchedules: [
          schedule({ id: "cur1", date: "2026-06-01" }),
          schedule({ id: "cur2", date: "2026-06-08" }),
        ], // 사용 6h, 잔여 34h
        historySchedules: [
          schedule({ id: "h1", date: "2026-05-01", startTime: "14:00", endTime: "16:00" }),
          schedule({ id: "h2", date: "2026-05-08", startTime: "14:00", endTime: "16:00" }),
        ],
      }),
    );
    // 2026-06 금요일: 05,12,19,26 (4건)
    expect(plan.additions).toHaveLength(4);
    const st = plan.byClient[0];
    const activity = st.vouchers.find((v) => v.kind === "activity")!;
    expect(activity.remaining).toBe(34);
    expect(st.suggestedAddCount).toBe(4);
  });

  it("과거 조정 이력이 없으면 채우지 않고 noHistory로 표시한다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ serviceLimits: { 활동지원: 40 } })],
        currentSchedules: [schedule({ id: "cur1", date: "2026-06-01" })],
        historySchedules: [],
      }),
    );
    expect(plan.additions).toHaveLength(0);
    expect(plan.byClient[0].noHistory).toBe(true);
  });
});

describe("buildVoucherFillPlan — 초과분 전략", () => {
  const overInput = (strategy?: Record<string, "selfPay" | "reallocate" | "trim">) =>
    baseInput({
      clients: [client({ serviceLimits: { 활동지원: 10 }, longTermCareGrade: "3등급" })],
      currentSchedules: [
        schedule({ id: "mon", date: "2026-06-01" }), // 패턴 월요일 3h
        schedule({ id: "fri1", date: "2026-06-05", startTime: "14:00", endTime: "20:00", hours: 6 }), // 조정 6h
        schedule({ id: "fri2", date: "2026-06-12", startTime: "14:00", endTime: "20:00", hours: 6 }), // 조정 6h
      ], // 활동지원 사용 15h > 10h → 5h 초과
      unitPrices: [{
        id: "u1", year: 2026, service: "방문요양", grade: "공통",
        minMinutes: 60, maxMinutes: 600, basePrice: 30000, createdAt: "", updatedAt: "",
      }, ltcLimitRow(200000)],
      strategyByClient: strategy,
    });

  it("trim: 조정된 근무만 뒤쪽부터 축소하고 패턴 근무는 남긴다", () => {
    const plan = buildVoucherFillPlan(overInput({ c1: "trim" }));
    expect(plan.removals).toHaveLength(1);
    expect(plan.removals[0].id).toBe("fri2");
    expect(plan.conversions).toHaveLength(0);
  });

  it("selfPay: 초과분 조정 근무를 자부담으로 전환한다", () => {
    const plan = buildVoucherFillPlan(overInput({ c1: "selfPay" }));
    expect(plan.removals).toHaveLength(0);
    expect(plan.conversions).toHaveLength(1);
    expect(plan.conversions[0]).toMatchObject({ toService: "자부담" });
    expect(plan.conversions[0].schedule.id).toBe("fri2");
  });

  it("reallocate: 잔여 있는 장기요양 바우처로 서비스 변경한다", () => {
    const plan = buildVoucherFillPlan(overInput({ c1: "reallocate" }));
    expect(plan.conversions).toHaveLength(1);
    expect(plan.conversions[0].toService).toBe("방문요양");
    expect(plan.conversions[0].reason).toContain("장기요양");
  });
});

// A2-006 — 2인 동시 지원 근무는 사람이 정한 예외라 초과분 처리(전환·재배치·축소)에서 뺀다. 옛 코드는 짝 둘을 각각 바꿔
// 짝과 겹치게 만들거나(서버 거부) 둘 다 지웠다. (아래 회귀 테스트는 옛 코드에서 실패한다)
describe("buildVoucherFillPlan — 2인 동시 지원 근무 (A2-006)", () => {
  const pairInput = (strategy: "selfPay" | "reallocate" | "trim", extra: Schedule[] = []) =>
    baseInput({
      clients: [client({ serviceLimits: { 활동지원: 10 }, longTermCareGrade: "3등급" })],
      currentSchedules: [
        schedule({ id: "mon", date: "2026-06-01" }), // 패턴 월요일 3h
        schedule({ id: "pair-a", date: "2026-06-05", startTime: "14:00", endTime: "20:00", hours: 6, pairSupport: true }),
        schedule({ id: "pair-b", date: "2026-06-05", startTime: "14:00", endTime: "20:00", hours: 6, workerId: "w2", workerName: "이영수", pairSupport: true }),
        ...extra,
      ],
      unitPrices: [{
        id: "u1", year: 2026, service: "방문요양", grade: "공통",
        minMinutes: 60, maxMinutes: 600, basePrice: 30000, createdAt: "", updatedAt: "",
      }, ltcLimitRow(200000)],
      strategyByClient: { c1: strategy },
    });

  it.each(["selfPay", "reallocate", "trim"] as const)("%s: 짝 두 근무를 바꾸거나 지우지 않고, 남은 초과를 알린다", (strategy) => {
    const plan = buildVoucherFillPlan(pairInput(strategy));

    expect(plan.conversions).toEqual([]);
    expect(plan.removals).toEqual([]);
    expect(plan.byClient[0]).toMatchObject({ hasOver: true, pairSupportKeptCount: 2 });
  });

  it("짝이 아닌 조정 근무로 초과를 메우면 짝은 그대로 두고 알리지도 않는다", () => {
    const plan = buildVoucherFillPlan(pairInput("selfPay", [
      schedule({ id: "fri2", date: "2026-06-12", startTime: "14:00", endTime: "20:00", hours: 6 }),
    ]));

    expect(plan.conversions.map((conversion) => conversion.schedule.id)).toEqual(["fri2"]);
    // 3 + 6 + 6 + 6 = 21h, 한도 10h → 11h 초과 — fri2(6h)만 바꿀 수 있어 5h가 남는다.
    expect(plan.byClient[0].pairSupportKeptCount).toBe(2);

    const covered = buildVoucherFillPlan(baseInput({
      ...pairInput("selfPay"),
      currentSchedules: [
        schedule({ id: "mon", date: "2026-06-01" }),
        schedule({ id: "pair-a", date: "2026-06-05", startTime: "14:00", endTime: "16:00", hours: 2, pairSupport: true }),
        schedule({ id: "pair-b", date: "2026-06-05", startTime: "14:00", endTime: "16:00", hours: 2, workerId: "w2", pairSupport: true }),
        schedule({ id: "fri2", date: "2026-06-12", startTime: "14:00", endTime: "20:00", hours: 6 }),
      ], // 13h − 10h = 3h 초과 → fri2 전환으로 끝난다
    }));
    expect(covered.conversions.map((conversion) => conversion.schedule.id)).toEqual(["fri2"]);
    expect(covered.byClient[0].pairSupportKeptCount).toBe(0);
  });
});

describe("buildVoucherFillPlan — 장기요양 요양급여 금액 가산", () => {
  const ltcUnitPrice = {
    id: "u1", year: 2026, service: "방문요양", grade: "공통",
    minMinutes: 60, maxMinutes: 600, basePrice: 70080, createdAt: "", updatedAt: "",
  };
  const ltcClient = () => client({ longTermCareGrade: "3등급" });

  it("방문요양 일요일 근무는 기본단가의 1.3배로 사용액을 계산한다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        year: 2026,
        month: 8,
        clients: [ltcClient()],
        currentSchedules: [schedule({
          id: "ltc-sun", service: "방문요양", date: "2026-08-02", // 일요일
          startTime: "09:00", endTime: "13:00", hours: 4,
        })],
        unitPrices: [ltcUnitPrice, ltcLimitRow(2000000)],
      }),
    );
    const ltc = plan.byClient[0].vouchers.find((v) => v.kind === "ltc")!;
    expect(ltc.used).toBe(91104); // 70,080 × 1.3
  });

  it("방문요양 평일 근무는 기본단가 그대로 계산한다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        year: 2026,
        month: 8,
        clients: [ltcClient()],
        currentSchedules: [schedule({
          id: "ltc-mon", service: "방문요양", date: "2026-08-03", // 월요일
          startTime: "09:00", endTime: "13:00", hours: 4,
        })],
        unitPrices: [ltcUnitPrice, ltcLimitRow(2000000)],
      }),
    );
    const ltc = plan.byClient[0].vouchers.find((v) => v.kind === "ltc")!;
    expect(ltc.used).toBe(70080);
  });
});

describe("buildVoucherFillPlan — 돌봄코치 월 60h 미만(캡=59h) 제한", () => {
  it("돌봄코치 잔여를 월 59시간 상한으로 제한해 계산한다(60h 자체는 허용 안 함)", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ careCoachAnnualLimit: 240 })],
        patterns: [pattern({ service: "돌봄코치" })],
        currentSchedules: [
          schedule({ id: "cc1", service: "돌봄코치", date: "2026-06-02", startTime: "09:00", endTime: "17:00", hours: 8 }),
        ], // 월 8h 사용 → 잔여 51h (59-8), 연간 240 넉넉
      }),
    );
    const cc = plan.byClient[0].vouchers.find((v) => v.kind === "careCoach")!;
    expect(cc.limit).toBe(59);
    expect(cc.used).toBe(8);
    expect(cc.remaining).toBe(51);
  });
});

describe("buildVoucherFillPlan — 소프트 일일 한도", () => {
  it("제안은 그대로 두고 활동지원 12시간 초과만 보고한다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ serviceLimits: { 활동지원: 400 } })],
        // 6/5 새벽 8h가 이미 있고, 과거 이력이 금요일 09:00~20:00(11h)을 제안한다 → 19h.
        currentSchedules: [
          schedule({ id: "cur1", date: "2026-06-05", startTime: "00:00", endTime: "08:00", hours: 8 }),
        ],
        historySchedules: [
          schedule({ id: "h1", date: "2026-05-01", startTime: "09:00", endTime: "20:00" }),
          schedule({ id: "h2", date: "2026-05-08", startTime: "09:00", endTime: "20:00" }),
        ],
      }),
    );

    expect(plan.additions.some((item) => item.date === "2026-06-05")).toBe(true);
    expect(plan.softLimitHits).toContainEqual({
      date: "2026-06-05", service: "활동지원", limitHours: 12, totalHours: 19,
    });
  });

  it("한도 안이면 아무것도 보고하지 않는다", () => {
    const plan = buildVoucherFillPlan(
      baseInput({
        clients: [client({ serviceLimits: { 활동지원: 40 } })],
        currentSchedules: [schedule({ id: "cur1", date: "2026-06-01" })],
        historySchedules: [
          schedule({ id: "h1", date: "2026-05-01", startTime: "14:00", endTime: "16:00" }),
          schedule({ id: "h2", date: "2026-05-08", startTime: "14:00", endTime: "16:00" }),
        ],
      }),
    );

    expect(plan.additions.length).toBeGreaterThan(0);
    expect(plan.softLimitHits).toEqual([]);
  });
});
