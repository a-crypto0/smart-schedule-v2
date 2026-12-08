// src/domain/payroll/surchargeProperty.test.ts
// 가산(야간·휴일) 속성 테스트 — 무작위(시드 고정) 근무로 가산 규칙의 불변식을 상시 지킨다(A2-039 · B1 C2).
//
// ① 급여(payroll)의 야간·휴일 가산 = 근무 계산(workCalculation)의 근로기준법 가산. 예전에는 급여가 같은 식을
//    따로 구현하고 능력표(가산 방식·일요일 배수)를 보지 않았다 — 아래 `oraclePayrollPremiums`가 그 옛 식 그대로다.
// ② 주거코치(격일제) 시간 계산 = 옛 식(`oracleCoachShiftHours` — timeMath를 다시 정의하던 시절 그대로).
//    일요일은 휴일이 아니다(공휴일만, 시작일 귀속).
// ③ 활동지원·자부담 가산: 30분 격자(0.25h 배수), 근무자·하루 4h 공유 캡, 활동지원 우선(형제 재배분).
// ④ 자정 넘김: 가산은 자정 전·후 세그먼트의 합이고, 월 경계 귀속은 한도 계산에서만 나뉜다(여기서는 합만 본다).
import { describe, expect, it } from "vitest";
import { calcPayrollEntryFromHouseCoachShift, calcPayrollEntryFromSchedule } from "@/domain/payroll/payroll";
import { calcCoachShiftHours } from "@/domain/payroll/coachPayroll";
import { roundHours } from "@/domain/payroll/rateSheet";
import { calcBreakMinutes, calcWork } from "@/domain/schedule/workCalculation";
import { allocateTypeADayBonusMinutes } from "@/domain/schedule/typeABonusAllocation";
import { nightMinutes, splitAtMidnight, toMinutes, type TimeSegment } from "@/domain/schedule/timeMath";
import { isSundayDate } from "@/domain/shared/dateHelpers";
import type { HouseCoachShift, Schedule } from "@/types";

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
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// 2026-05: 5/3·10·17·24·31 일요일, 5/5 어린이날(화)·5/24 부처님오신날(일)·5/25 대체공휴일(월).
const HOLIDAYS = new Set(["2026-05-05", "2026-05-24", "2026-05-25"]);
const DATES = ["2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-23", "2026-05-24", "2026-05-25", "2026-05-31"];

/** 시작·끝 시각 — 격자(분)에 맞춰 뽑는다. 자정 넘김이면 끝 < 시작. */
function randomSpan(random: () => number, grid: number, overnight: boolean): { startTime: string; endTime: string } {
  const slots = 1440 / grid;
  const start = Math.floor(random() * slots) * grid;
  let end = Math.floor(random() * slots) * grid;
  if (!overnight && end <= start) end = Math.min(1440 - grid, start + grid * (1 + Math.floor(random() * 20)));
  if (!overnight && end <= start) return { startTime: hhmm(start - grid), endTime: hhmm(start) };
  if (overnight && end >= start) end = Math.max(0, start - grid * (1 + Math.floor(random() * 20)));
  if (overnight && end >= start) return { startTime: hhmm(grid), endTime: hhmm(0) };
  return { startTime: hhmm(start), endTime: hhmm(end) };
}

// ── 옛 식(정본으로 합치기 전 모습 그대로) ─────────────────────────────────────

/** payroll.ts의 premiumMinutes — 능력표를 보지 않고 일요일·공휴일 모두 0.5배. */
function oraclePayrollPremiums(segments: TimeSegment[], holidaySet: Set<string>, breakMinutes: number) {
  const totalRawMinutes = segments.reduce((sum, segment) => sum + segment.rawMinutes, 0);
  return segments.reduce((acc, segment) => {
    acc.night += nightMinutes(segment.startMin, segment.endMin) * 0.5;
    if (holidaySet.has(segment.date) || isSundayDate(segment.date)) {
      const allocatedBreak = totalRawMinutes > 0 ? breakMinutes * (segment.rawMinutes / totalRawMinutes) : 0;
      acc.holiday += Math.max(0, segment.rawMinutes - allocatedBreak) * 0.5;
    }
    return acc;
  }, { night: 0, holiday: 0 });
}

/** coachPayroll.ts의 calcCoachShiftHours — 겹침·야간대를 파일 안에서 다시 정의하던 시절. */
function oracleCoachShiftHours(shift: HouseCoachShift, holidaySet: Set<string>) {
  const overlap = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
    Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
  const nightOverlap = (startMin: number, endMin: number) =>
    overlap(startMin, endMin, 22 * 60, 1440) + overlap(startMin, endMin, 1440, 1440 + 6 * 60) + overlap(startMin, endMin, 0, 6 * 60);
  if ((shift.dayType ?? "work") !== "work") {
    return { rawMinutes: 0, breakMinutes: 0, workMinutes: 0, overtimeMinutes: 0, nightMinutes: 0, holidayMinutes: 0 };
  }
  const startMin = toMinutes(shift.startTime);
  const endMin = toMinutes(shift.endTime) + (shift.isOvernightEnd ? 1440 : 0);
  const rawMinutes = Math.max(0, endMin - startMin);
  const breakMinutes = Math.min(shift.breakMinutes ?? 60, rawMinutes);
  const workMinutes = rawMinutes - breakMinutes;
  const overtimeMinutes = Math.max(0, workMinutes - 8 * 60);
  const nightRaw = nightOverlap(startMin, endMin);
  const nightBreak = Math.min(shift.nightBreakMinutes ?? 0, breakMinutes, nightRaw);
  return {
    rawMinutes, breakMinutes, workMinutes, overtimeMinutes,
    nightMinutes: nightRaw - nightBreak, holidayMinutes: holidaySet.has(shift.date) ? workMinutes : 0,
  };
}

function schedule(random: () => number, i: number, service: string, grid: number): Schedule {
  const overnight = random() < 0.35;
  const date = pick(random, DATES);
  return {
    id: `s${i}`, date, clientId: "c1", clientName: "대상자", service, workerId: pick(random, ["w1", "w2"]), workerName: "인력",
    ...randomSpan(random, grid, overnight), ...(overnight && { isOvernightEnd: true }), hours: 0,
    note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
  };
}

describe("가산 속성 — 급여(돌봄코치·일용근로) = 근무 계산의 근로기준법 가산 (C2)", () => {
  it("야간·휴일 가산이 옛 급여 식과 같고, 합은 calcWork 가산과 같다 — 무작위 5,000건", () => {
    const random = seeded(2026_05);
    let sundayOrHoliday = 0;
    for (let i = 0; i < 5_000; i += 1) {
      const service = pick(random, ["돌봄코치", "일용근로"]);
      const item = schedule(random, i, service, pick(random, [10, 30]));
      const calc = calcWork({ ...item, isOvernightEnd: item.isOvernightEnd ?? false }, HOLIDAYS);
      const withHours = { ...item, hours: calc.effectiveHours };
      const segments = splitAtMidnight(item.date, item.startTime, item.endTime, item.isOvernightEnd ?? false);
      const raw = segments.reduce((sum, segment) => sum + segment.rawMinutes, 0);
      const premiums = oraclePayrollPremiums(segments, HOLIDAYS, calcBreakMinutes(raw, service, item.date));
      if (premiums.holiday > 0) sundayOrHoliday += 1;

      const entry = calcPayrollEntryFromSchedule(withHours, HOLIDAYS)!;
      expect(entry.nightBonusHours).toBe(roundHours(premiums.night / 60));
      expect(entry.holidayBonusHours).toBe(roundHours(premiums.holiday / 60));
      // 급여의 두 가산을 더하면 근무 계산의 가산(캡 없는 근로기준법 가산)과 같다 — 한 규칙이다.
      expect(premiums.night + premiums.holiday).toBeCloseTo(calc.bonusMinutes, 9);
    }
    expect(sundayOrHoliday).toBeGreaterThan(1_000);
  });
});

describe("가산 속성 — 주거코치(격일제) (C2)", () => {
  it("근로·연장·야간·휴일 분이 옛 식과 같고, 일요일은 휴일 가산이 없다 — 무작위 5,000건", () => {
    const random = seeded(77);
    let sundayShifts = 0;
    for (let i = 0; i < 5_000; i += 1) {
      const overnight = random() < 0.6;
      const date = pick(random, DATES);
      const shift = {
        id: `h${i}`, coachId: "coach", coachName: "코치", date, ...randomSpan(random, pick(random, [10, 30]), overnight),
        ...(overnight && { isOvernightEnd: true }),
        ...(random() < 0.8 && { breakMinutes: pick(random, [0, 30, 60, 90, 600]) }),
        ...(random() < 0.5 && { nightBreakMinutes: pick(random, [0, 30, 60, 120]) }),
        ...(random() < 0.1 && { dayType: pick(random, ["weeklyRest", "annualLeave", "education"] as const) }),
        note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
      } as HouseCoachShift;
      const expected = oracleCoachShiftHours(shift, HOLIDAYS);
      expect(calcCoachShiftHours(shift, HOLIDAYS)).toEqual(expected);
      if (isSundayDate(date) && !HOLIDAYS.has(date) && (shift.dayType ?? "work") === "work") {
        sundayShifts += 1;
        expect(calcPayrollEntryFromHouseCoachShift(shift, HOLIDAYS).holidayBonusHours).toBe(0);
      }
    }
    expect(sundayShifts).toBeGreaterThan(300);
  });
});

describe("가산 속성 — 활동지원·자부담 일 4h 공유 캡 (C2)", () => {
  it("30분 격자 · 근무자·하루 4h · 활동지원 우선 — 무작위 2,000일", () => {
    const random = seeded(4);
    for (let round = 0; round < 2_000; round += 1) {
      const schedules = Array.from({ length: 1 + Math.floor(random() * 5) }, (_, i) => ({
        ...schedule(random, i, pick(random, ["활동지원", "자부담"]), pick(random, [10, 30])),
        ...(random() < 0.3 && { splitBonusAtMidnight: true }),
      }));
      const allocated = allocateTypeADayBonusMinutes(schedules, HOLIDAYS);
      // 자정 분할 근무는 가산이 0인 세그먼트를 배분에 넣지 않아 항목이 없을 수 있다(= 0분).
      const allocation = new Map(schedules.map((item) => [item.id, allocated.get(item.id) ?? 0]));
      const uncapped = new Map(schedules.map((item) => [
        item.id, calcWork({ ...item, isOvernightEnd: item.isOvernightEnd ?? false }, HOLIDAYS).bonusMinutes,
      ]));

      // 30분 격자: 가산 기준(실근무·야간 분)을 30분으로 반올림하고 0.5배 → 인정 가산은 15분(0.25h) 배수.
      for (const item of schedules) {
        expect((uncapped.get(item.id)! % 15)).toBe(0);
        expect(allocation.get(item.id)! % 15).toBe(0);
        // 캡은 줄이기만 한다(단독 계산의 캡 적용값 이하).
        expect(allocation.get(item.id)!).toBeLessThanOrEqual(uncapped.get(item.id)! + 1e-9);
      }
      // 자정 분할 근무는 세그먼트가 다른 날 그룹의 캡을 함께 쓰므로, 분할 근무가 없는 날만 그룹 불변식을 본다:
      // 근무자·시작일 그룹의 합은 4h 이하이고, 자부담은 활동지원이 남긴 만큼만 받는다.
      if (schedules.some((item) => item.splitBonusAtMidnight)) continue;
      const groups = new Map<string, typeof schedules>();
      for (const item of schedules) {
        const key = `${item.workerId}|${item.date}`;
        groups.set(key, [...(groups.get(key) ?? []), item]);
      }
      for (const group of groups.values()) {
        const total = group.reduce((sum, item) => sum + allocation.get(item.id)!, 0);
        expect(total).toBeLessThanOrEqual(240);
        const activity = group.filter((item) => item.service === "활동지원");
        const activityAllocated = activity.reduce((sum, item) => sum + allocation.get(item.id)!, 0);
        const activityUncapped = activity.reduce((sum, item) => sum + uncapped.get(item.id)!, 0);
        expect(activityAllocated).toBe(Math.min(activityUncapped, 240));
      }
    }
  });
});
