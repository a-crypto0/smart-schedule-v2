// src/domain/voucher/voucherRuleEquivalence.test.ts
// 장기요양 금액식과 활동지원 유효 한도식의 소비처 동치(A2-010), 사본으로 남은 합산식의 동치(E39 ③).
//
// 같은 규칙을 현황 표(clientMonthSummary)·바우처 상태(voucherUsage)·바우처 조정(voucherAutoFill)·
// 패턴 예산(costInVoucher)이 쓴다. 무작위(시드 고정) 대상자·근무로 소비처끼리 같은 값을 내는지,
// 그리고 정본 함수(`ltcAmountOf` · `computeActivityLimitParts`)와 같은지를 고정한다.
// 활동지원 '사용'(실근무 + 가산, 월 귀속)은 네 곳이, 장기요양 한 달 합계는 세 곳이 따로 더한다 — 사본은
// 새로 쓰지 않고(D1-03) 여기서 모두 같은 값임을 고정한다.
import { describe, expect, it } from "vitest";
import { buildClientMonthSummaries } from "@/domain/client/clientMonthSummary";
import { computeActivityLimitParts } from "@/domain/client/activityLimit";
import { calcActiveSupportCarryover } from "@/domain/client/carryover";
import { isMyeongjeolMonth } from "@/domain/client/clientLimits";
import { buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { summarizeMonthlyUsage } from "@/domain/schedule/monthlyUsage";
import { ltcAmountOf } from "@/domain/service/voucherPricing";
import { LTC_MONTHLY_LIMIT_SERVICE } from "@/domain/service/ltcMonthlyLimit";
import { computeVouchers, costInVoucher } from "@/domain/voucher/voucherUsage";
import { summarizeWorkerMonthByClient } from "@/domain/voucher/workerMonthClientSummary";
import type { Client, Schedule, UnitPrice } from "@/types";

/** 시드 고정 난수(mulberry32) — 실패하면 같은 시드로 그대로 재현된다. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];
const maybe = <T,>(random: () => number, value: T): T | undefined => (random() < 0.5 ? value : undefined);
const pad = (n: number) => String(n).padStart(2, "0");

const LTC = ["방문요양", "방문목욕", "데이케어"] as const;
const GRADES = ["1등급", "3등급", "5등급", "인지지원등급"] as const;
// 2026-09: 추석 달(9/24~26 공휴일), 9/6·13·20·27 일요일.
const HOLIDAYS = new Set(["2026-09-24", "2026-09-25", "2026-09-26"]);

const UNIT_PRICES: UnitPrice[] = [...LTC.flatMap((service): UnitPrice[] => [
  ...GRADES.map((grade, gi) => ({
    id: `${service}-${grade}`, year: 2026, service, grade, minMinutes: 30, maxMinutes: 240,
    basePrice: 10_000 + gi * 1_333 + service.length * 7, createdAt: "", updatedAt: "",
  })),
  { id: `${service}-공통`, year: 2026, service, grade: "공통", minMinutes: 240, maxMinutes: 600, basePrice: 51_777, createdAt: "", updatedAt: "" },
]), ...GRADES.map((grade, gi) => ({
  // 등급별 재가급여 월 한도액 행(ltcMonthlyLimit) — 방문 단가 조회는 이 행을 보지 않는다.
  id: `limit-${grade}`, year: 2026, service: LTC_MONTHLY_LIMIT_SERVICE, grade, minMinutes: 0, maxMinutes: 0,
  basePrice: 900_000 + gi * 100_000, createdAt: "", updatedAt: "",
}))];

/** 그 규칙이 소비처마다 인라인이던 시절의 장기요양 금액식 — 정본으로 옮기기 전 모습 그대로. */
function inlineLtcAmount(service: string, grade: string | undefined, hours: number, date: string, prices: UnitPrice[]): number {
  const durationMin = Math.round(hours * 60);
  const price = prices.find((p) =>
    p.service === service && (p.grade === grade || p.grade === "공통") && p.minMinutes <= durationMin && durationMin < p.maxMinutes,
  )?.basePrice ?? 0;
  const isLtcRate = (LTC as readonly string[]).includes(service);
  const factor = service !== "방문요양" ? 1 : HOLIDAYS.has(date) ? 1.5 : new Date(`${date}T00:00:00`).getDay() === 0 ? 1.3 : 1;
  return isLtcRate ? Math.round(price * factor) : 0;
}

function randomClient(random: () => number, i: number): Client {
  const welfare = pick(random, [0, 60, 120, 180]);
  const seoul = pick(random, [0, 20]);
  return {
    id: `c${i}`, name: `대상자${i}`, assigneeIds: [], isActive: true, createdAt: "",
    serviceLimits: random() < 0.85 ? { 활동지원: welfare + seoul + pick(random, [0, 10]) } : {},
    ...(random() < 0.8 && { activitySupportVoucher: { national: welfare, metro: seoul } }),
    ...(random() < 0.4 && { dayActivityExtendedHours: pick(random, [0, 30, 60]) }),
    ...(random() < 0.4 && { activitySupportLunarHolidayExtraHours: pick(random, [0, 8, 16]) }),
    ...(random() < 0.5 && { activitySupportCarryoverStartMonth: pick(random, [1, 3, 9]) }),
    ...(random() < 0.3 && { activitySupportCarryoverStartYear: pick(random, [2025, 2026]) }),
    ...(random() < 0.4 && { activitySupportInitialCarryover: pick(random, [0, 4.5, 30]) }),
    longTermCareGrade: maybe(random, pick(random, GRADES)),
    ...(random() < 0.6 && { longTermCareDaycareBonus: true as const }),
  };
}

function randomSchedule(random: () => number, clientId: string, id: string, monthRange: [number, number]): Schedule {
  const month = monthRange[0] + Math.floor(random() * (monthRange[1] - monthRange[0] + 1));
  const day = 1 + Math.floor(random() * 28);
  const service = random() < 0.5 ? "활동지원" : pick(random, LTC);
  const start = 6 * 60 + Math.floor(random() * 24) * 30;
  const length = 30 + Math.floor(random() * 16) * 30 + (random() < 0.2 ? 10 : 0);
  const end = Math.min(23 * 60 + 30, start + length);
  return {
    id, date: `2026-${pad(month)}-${pad(day)}`, clientId, clientName: "", service, workerId: "w", workerName: "인력",
    startTime: `${pad(Math.floor(start / 60))}:${pad(start % 60)}`, endTime: `${pad(Math.floor(end / 60))}:${pad(end % 60)}`,
    hours: (end - start) / 60, ...(random() < 0.3 && { bonusHours: 0.5 }),
    note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
  };
}

describe("장기요양 금액식 — 소비처 동치 (A2-010)", () => {
  it("근무 한 건의 금액이 패턴 예산(costInVoucher)·정본에서 인라인 시절의 식과 같다 — 무작위 3,000건", () => {
    const random = seeded(2026_09);
    for (let i = 0; i < 3_000; i += 1) {
      const client = randomClient(random, i);
      const schedule = randomSchedule(random, client.id, `s${i}`, [9, 9]);
      const expected = inlineLtcAmount(schedule.service, client.longTermCareGrade, schedule.hours, schedule.date, UNIT_PRICES);
      expect(costInVoucher("ltc", { effectiveHours: schedule.hours, bonusHours: 0 }, schedule.service, client, UNIT_PRICES, schedule.date, HOLIDAYS))
        .toBe(expected);
      expect(ltcAmountOf(schedule.service, client.longTermCareGrade, schedule.hours, schedule.date, UNIT_PRICES, HOLIDAYS)).toBe(expected);
    }
  });

  it("한 달 합계가 현황 표(서비스별 비용)와 바우처 상태(장기요양 사용)에서 같다", () => {
    const random = seeded(31);
    for (let round = 0; round < 300; round += 1) {
      const generated = randomClient(random, round);
      // 등급이 있어야 단가표의 월 한도액으로 장기요양 바우처가 생긴다.
      const client = { ...generated, longTermCareGrade: generated.longTermCareGrade ?? "3등급" };
      const schedules = Array.from({ length: 1 + Math.floor(random() * 12) }, (_, i) => randomSchedule(random, client.id, `s${i}`, [9, 9]));
      const [summary] = buildClientMonthSummaries({
        clients: [client], schedulesByClient: new Map([[client.id, schedules]]), monthStartSchedules: schedules,
        historicalSchedules: [], year: 2026, month: 9, monthPrefix: "2026-09-", holidaySet: HOLIDAYS,
        unitPrices: UNIT_PRICES, isHolidaySeasonMonth: true,
      });
      const summaryCost = summary.services.filter((row) => (LTC as readonly string[]).includes(row.service))
        .reduce((sum, row) => sum + row.totalCost, 0);
      const ltc = computeVouchers(client, schedules, [], 2026, 9, "2026-09-", ["추석"], UNIT_PRICES, HOLIDAYS)
        .find((voucher) => voucher.kind === "ltc");
      const expected = schedules.reduce(
        (sum, s) => sum + inlineLtcAmount(s.service, client.longTermCareGrade, s.hours, s.date, UNIT_PRICES), 0,
      );
      // 세 번째 사본 — 지원인력 근무표 열람의 대상자별 금액(randomSchedule은 모두 같은 인력 "w"다).
      const workerSummary = summarizeWorkerMonthByClient({
        schedules, workerId: "w", monthPrefix: "2026-09-",
        clients: new Map([[client.id, { name: client.name, ltcGrade: client.longTermCareGrade, visible: true }]]),
        unitPrices: UNIT_PRICES, holidaySet: HOLIDAYS,
      });
      expect(summaryCost).toBe(expected);
      expect(ltc?.used).toBe(expected);
      expect(workerSummary.clients[0]?.amount ?? 0).toBe(expected);
    }
  });
});

describe("활동지원 유효 한도식 — 소비처 동치 (A2-010)", () => {
  it("현황 표의 유효 한도와 바우처 상태의 활동지원 배정이 같다 — 무작위 1,500명", () => {
    const random = seeded(99);
    let withCarryover = 0;
    for (let round = 0; round < 1_500; round += 1) {
      const client = randomClient(random, round);
      const month = pick(random, [1, 3, 9, 12]);
      const monthPrefix = buildMonthPrefix(2026, month);
      const history = month === 1 ? [] : Array.from(
        { length: Math.floor(random() * 10) },
        (_, i) => ({ ...randomSchedule(random, client.id, `h${i}`, [1, month - 1]), service: "활동지원" }),
      );
      const current = [{ ...randomSchedule(random, client.id, "cur", [month, month]), service: "활동지원" }];
      const holidayNames = pick(random, [[], ["추석"], ["설날 다음날"], ["광복절"]]);
      const isHolidaySeasonMonth = isMyeongjeolMonth(holidayNames);

      const [summary] = buildClientMonthSummaries({
        clients: [client], schedulesByClient: new Map([[client.id, current]]), monthStartSchedules: current,
        historicalSchedules: history, year: 2026, month, monthPrefix, holidaySet: new Set(), unitPrices: [], isHolidaySeasonMonth,
      });
      const row = summary.services.find((entry) => entry.service === "활동지원")!;
      const activity = computeVouchers(client, current, history, 2026, month, monthPrefix, holidayNames, [], new Set())
        .find((voucher) => voucher.kind === "activity");
      const parts = computeActivityLimitParts(client, {
        year: 2026, month, historicalSchedules: history, holidaySet: new Set(), isHolidaySeasonMonth,
      });

      expect(parts).toEqual({
        limitHours: row.limitHours,
        extendedDeduction: row.extendedDeduction,
        welfareBase: row.복지부Base,
        carryoverHours: row.carryoverHours,
        holidayBonusHours: row.holidayBonusHours,
        effectiveLimitHours: row.effectiveLimitHours,
      });
      if (client.serviceLimits?.["활동지원"] === undefined) {
        expect(row.effectiveLimitHours).toBeUndefined();
        expect(activity).toBeUndefined();
        continue;
      }
      if (row.carryoverHours > 0) withCarryover += 1;
      expect(activity?.limit).toBe(Math.round(row.effectiveLimitHours! * 100) / 100);
    }
    // 이월이 한 번도 생기지 않으면 이월 경로가 같은지 아무것도 증명하지 않는다.
    expect(withCarryover).toBeGreaterThan(100);
  });
});


describe("활동지원 '사용' — 네 사본의 동치 (E39 ③)", () => {
  /** 달 경계를 넘는 야간 근무 — 시작일 달과 다음 달로 자정에서 나뉜다. */
  function overnightAtMonthEnd(clientId: string, id: string, month: number, bonusHours?: number): Schedule {
    const lastDay = new Date(2026, month, 0).getDate();
    return {
      id, date: `2026-${pad(month)}-${pad(lastDay)}`, clientId, clientName: "", service: "활동지원",
      workerId: "w", workerName: "인력", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 8,
      ...(bonusHours !== undefined && { bonusHours }), note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
    };
  }

  it("현황 표·바우처 상태·월 사용량 요약·이월 누적이 같은 달 사용을 낸다 — 무작위 800회", () => {
    const random = seeded(2026_12);
    let withOvernight = 0;
    for (let round = 0; round < 800; round += 1) {
      const base = randomClient(random, round);
      const client: Client = { ...base, serviceLimits: { 활동지원: 100 } };
      const month = 2 + Math.floor(random() * 10);
      const monthPrefix = buildMonthPrefix(2026, month);
      const holidaySet = random() < 0.5 ? new Set<string>() : new Set([`2026-${pad(month)}-01`, `2026-${pad(month + 1)}-01`]);
      const schedules = Array.from({ length: Math.floor(random() * 10) }, (_, i) => ({
        ...randomSchedule(random, client.id, `s${i}`, [month - 1, month + 1]), service: "활동지원",
      }));
      if (random() < 0.5) schedules.push(overnightAtMonthEnd(client.id, "prev-night", month - 1, maybe(random, 2)));
      if (random() < 0.5) schedules.push(overnightAtMonthEnd(client.id, "this-night", month, maybe(random, 1.5)));
      if (schedules.some((s) => s.isOvernightEnd)) withOvernight += 1;

      const [summary] = buildClientMonthSummaries({
        clients: [client], schedulesByClient: new Map([[client.id, schedules]]),
        monthStartSchedules: schedules.filter((s) => s.date.startsWith(monthPrefix)),
        historicalSchedules: [], year: 2026, month, monthPrefix, holidaySet, unitPrices: [], isHolidaySeasonMonth: false,
      });
      const summaryUsed = summary?.services.find((row) => row.service === "활동지원")?.usedHours ?? 0;
      const voucherUsed = computeVouchers(client, schedules, [], 2026, month, monthPrefix, [], [], holidaySet)
        .find((voucher) => voucher.kind === "activity")?.used;
      const entry = summarizeMonthlyUsage(schedules, holidaySet)
        .find((row) => row.clientId === client.id && row.service === "활동지원" && row.month === monthPrefix.slice(0, 7));
      const monthlyUsageUsed = entry ? entry.hours + entry.bonusHours : 0;
      // 이월 누적의 그 달 사용 — 복지부 0·시작월 이 달·시작값 1000이면 다음 달 이월 = 1000 − 사용.
      const seeded1000: Client = {
        ...client, activitySupportVoucher: { national: 0 }, activitySupportCarryoverStartMonth: month,
        activitySupportCarryoverStartYear: 2026, activitySupportInitialCarryover: 1000,
      };
      const carryoverUsed = 1000 - calcActiveSupportCarryover(client.id, 0, seeded1000, schedules, 2026, month + 1, holidaySet);

      expect(monthlyUsageUsed).toBeCloseTo(summaryUsed, 9);
      expect(carryoverUsed).toBeCloseTo(summaryUsed, 9);
      expect(voucherUsed).toBe(Math.round(summaryUsed * 100) / 100);
    }
    // 달 경계 야간 근무가 없으면 월 귀속이 같은지 아무것도 증명하지 않는다.
    expect(withOvernight).toBeGreaterThan(200);
  });
});
