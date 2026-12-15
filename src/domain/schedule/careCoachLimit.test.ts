// src/domain/schedule/careCoachLimit.test.ts
// 돌봄코치 연간 한도 — 정본 함수 하나를 서버 저장 판정·근무 창·끌기·지난달 복사·현황 ⑦·바우처 상태가 함께 쓴다(B1-006).
//
// 무작위(시드 고정) 근무 풀로 ① 연간 통계(`calcCareCoachAnnualStats` — 현황 ⑦·바우처 상태)의 누계가
// 서버가 쓰는 누계(`calcCareCoachUsedHoursForYear`)와 같고 ② 저장 판정(`findCareCoachAnnualOverflow`)이
// 서버 라우트의 판정 루프(아래 `serverAnnualOverflow` — schedules.ts에서 옮겨 적은 사본)와 같음을 고정한다.
import { describe, expect, it } from "vitest";
import { GLOSSARY } from "@/constants/glossary";
import { calcWork } from "@/domain/schedule/workCalculation";
import { shiftDate } from "@/domain/shared/dateHelpers";
import {
  calcCareCoachAnnualStats,
  calcCareCoachUsedHoursForYear,
  careCoachAnnualLimitOf,
  careCoachAnnualOverflowInYear,
  DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS,
  findCareCoachAnnualOverflow,
  resolveCareCoachAnnualLimit,
  scheduleAttributedYears,
} from "@/domain/schedule/careCoachLimit";
import type { Schedule } from "@/types";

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

/** 연 경계 근처(전년 12월 말 ~ 이듬해 1월 초)와 연중 날짜를 섞는다 — 귀속 연도 규칙이 갈리는 곳이다. */
const DATES = [
  "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-03-15", "2026-07-01",
  "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
];

function randomCareCoachSchedule(random: () => number, index: number): Schedule {
  const date = pick(random, DATES);
  const overnight = random() < 0.4;
  // 10분 단위 — 돌봄코치는 30분 격자가 아니라서 실근무가 1/60h 단위로 나온다(부동소수 합산 차이까지 본다).
  const start = Math.floor(random() * 144) * 10;
  let end = Math.floor(random() * 144) * 10;
  if (!overnight && end <= start) end = Math.min(1430, start + 10 + Math.floor(random() * 60) * 10);
  if (overnight && end >= start) end = Math.max(0, start - 10 - Math.floor(random() * 30) * 10);
  const startTime = hhmm(start);
  const endTime = hhmm(end);
  const calc = calcWork({ date, startTime, endTime, service: "돌봄코치", isOvernightEnd: overnight }, new Set());
  return {
    id: `s${index}`, date, clientId: random() < 0.85 ? "c1" : "c2", clientName: "대상자",
    service: random() < 0.9 ? "돌봄코치" : "활동지원", workerId: "w1", workerName: "인력",
    startTime, endTime, hours: calc.effectiveHours, ...(overnight && { isOvernightEnd: true }),
    note: "", createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
  };
}

/**
 * 서버 라우트(`server/routes/schedules.ts` POST)의 연간 한도 판정 루프 — 정본으로 옮기기 전 모습 그대로.
 * 후보가 걸치는 해마다 "그 해 누계 + 후보의 그 해 귀속분 > 한도"면 거부한다.
 */
function serverAnnualOverflow(candidate: Schedule, pool: Schedule[], annualLimit: number): boolean {
  for (const year of scheduleAttributedYears(candidate)) {
    const annual = calcCareCoachUsedHoursForYear(candidate.clientId, year, pool);
    const added = calcCareCoachUsedHoursForYear(candidate.clientId, year, [candidate]);
    if (annual + added > annualLimit) return true;
  }
  return false;
}

describe("돌봄코치 연간 한도 정본 (B1-006)", () => {
  it("용어 설명(연간 풀)이 같은 기본값을 말한다", () => {
    expect(GLOSSARY.연간풀.def).toContain(`기본 ${DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS}시간`);
  });

  it("화면 경로의 한도는 미설정이면 기본값, 설정값은 그대로 (서버는 형식까지 검사)", () => {
    expect(careCoachAnnualLimitOf(undefined)).toBe(240);
    expect(careCoachAnnualLimitOf({})).toBe(240);
    expect(careCoachAnnualLimitOf({ careCoachAnnualLimit: 0 })).toBe(0);
    expect(careCoachAnnualLimitOf({ careCoachAnnualLimit: 300 })).toBe(300);
    expect(resolveCareCoachAnnualLimit({})).toBe(240);
    expect(resolveCareCoachAnnualLimit({ careCoachAnnualLimit: -1 })).toBeNull();
  });

  it("연간 통계(현황 ⑦·바우처 상태)의 누계가 서버 누계와 같다 — 무작위 2,000회", () => {
    const random = seeded(20261116);
    for (let round = 0; round < 2_000; round += 1) {
      const pool = Array.from({ length: 1 + Math.floor(random() * 8) }, (_, i) => randomCareCoachSchedule(random, i));
      const cut = Math.floor(random() * (pool.length + 1));
      const year = pick(random, [2025, 2026, 2027]);
      const limit = pick(random, [0, 5, 20, 240]);
      const stats = calcCareCoachAnnualStats("c1", limit, pool.slice(0, cut), pool.slice(cut), year);
      const used = calcCareCoachUsedHoursForYear("c1", String(year), pool);
      expect(stats.usedSoFar).toBe(used);
      expect(stats.remainingAnnual).toBe(limit - used);
    }
  });

  it("저장 판정이 서버 판정 루프와 같다 — 무작위 2,000회", () => {
    const random = seeded(7);
    let overflowed = 0;
    for (let round = 0; round < 2_000; round += 1) {
      const pool = Array.from({ length: Math.floor(random() * 10) }, (_, i) => randomCareCoachSchedule(random, i));
      const candidate = { ...randomCareCoachSchedule(random, 99), clientId: "c1", service: "돌봄코치" };
      const limit = pick(random, [3, 8, 15, 30]);
      const expected = serverAnnualOverflow(candidate, pool, limit);
      for (const year of scheduleAttributedYears(candidate)) {
        const annual = calcCareCoachUsedHoursForYear("c1", year, pool);
        const added = calcCareCoachUsedHoursForYear("c1", year, [candidate]);
        expect(careCoachAnnualOverflowInYear(candidate, year, pool, limit) !== null).toBe(annual + added > limit);
      }
      const overflow = findCareCoachAnnualOverflow(candidate, pool, limit);
      expect(overflow !== null).toBe(expected);
      if (overflow) {
        overflowed += 1;
        expect(scheduleAttributedYears(candidate)).toContain(overflow.year);
        expect(overflow.remainingHours).toBe(Math.max(0, limit - overflow.usedHours));
      }
    }
    // 무작위가 한쪽으로만 쏠리면 동치가 아무것도 증명하지 않는다.
    expect(overflowed).toBeGreaterThan(200);
    expect(overflowed).toBeLessThan(1_800);
  });

  it("연말 야간 근무는 해마다 귀속분만 더한다 — 12/31 22:00~06:00(7.5h)은 그 해 1.88h", () => {
    const candidate = {
      clientId: "c1", service: "돌봄코치", date: "2026-12-31",
      startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 7.5,
    };
    const used = { ...candidate, date: "2026-06-01", startTime: "09:00", endTime: "18:00", isOvernightEnd: false, hours: 237 };
    // 그 해 잔여 3h — 전체 7.5h로 보면 넘지만 그 해 귀속분 1.88h는 들어간다(서버 판정).
    expect(findCareCoachAnnualOverflow(candidate, [used], 240)).toBeNull();
    expect(findCareCoachAnnualOverflow(candidate, [{ ...used, hours: 239 }], 240))
      .toEqual({ year: "2026", usedHours: 239, addedHours: calcCareCoachUsedHoursForYear("c1", "2026", [candidate]), remainingHours: 1 });
    // 전년 12/31 야간의 1/1 이후 구간은 다음 해 누계에 들어간다.
    const prevYear = { ...candidate, date: shiftDate("2026-01-01", -1) };
    expect(calcCareCoachUsedHoursForYear("c1", "2026", [prevYear])).toBeCloseTo(5.62, 2);
  });

  // scheduleMutation.test.ts에서 옮겨 온 서버 판정 단위 테스트.
  it("checks annual usage from the full post-mutation schedule state", () => {
    const base = { date: "2026-06-01", startTime: "09:00", endTime: "18:00", isOvernightEnd: false };
    expect(calcCareCoachUsedHoursForYear("c1", "2026", [
      { ...base, clientId: "c1", service: "돌봄코치", hours: 150 },
      { ...base, clientId: "c1", service: "돌봄코치", hours: 150 },
      { ...base, clientId: "c2", service: "돌봄코치", hours: 10 },
    ])).toBe(300);
  });

  it("splits a year-end overnight shift across both annual limits", () => {
    const shift = {
      clientId: "c1", service: "돌봄코치", date: "2026-12-31",
      startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 7.5,
    };
    expect(scheduleAttributedYears(shift)).toEqual(["2026", "2027"]);
    expect(calcCareCoachUsedHoursForYear("c1", "2026", [shift])).toBeCloseTo(1.88, 2);
    expect(calcCareCoachUsedHoursForYear("c1", "2027", [shift])).toBeCloseTo(5.62, 2);
  });

  it("rejects malformed care coach annual limits instead of bypassing the cap", () => {
    expect(resolveCareCoachAnnualLimit({})).toBe(240);
    expect(resolveCareCoachAnnualLimit({ careCoachAnnualLimit: 300 })).toBe(300);
    // 형식이 틀리면 null — 저장 판정이 invalid-client-limit으로 거부한다(scheduleWriteCheck).
    expect(resolveCareCoachAnnualLimit({ careCoachAnnualLimit: "unlimited" })).toBeNull();
    expect(resolveCareCoachAnnualLimit({ careCoachAnnualLimit: -1 })).toBeNull();
    expect(resolveCareCoachAnnualLimit({ careCoachAnnualLimit: Number.POSITIVE_INFINITY })).toBeNull();
    expect(resolveCareCoachAnnualLimit({ careCoachAnnualLimit: 0 })).toBe(0);
  });
});
