// tests/scripts/scheduleApiLoadModel.test.ts
// measure:schedule-api가 저장 경로(readScopedSchedules)와 같은 축·창·청크로 재는지 고정한다(종합분석 A7-001).
// .js 스크립트는 TS를 import할 수 없어 상수를 미러한다 — 여기서 TS 정본과 대조해 어긋나면 깨지게 한다.
import { describe, expect, it } from "vitest";
import { TYPE_A_SIBLING_DATE_PADDING } from "@/domain/schedule/typeABonusAllocation";
import { IN_QUERY_CHUNK_SIZE } from "@/domain/shared/inQueryChunk";
import loadCore from "../../scripts/schedule-api-load-core.js";

type Window = { start: string; end: string };
type Distribution = { samples: number; p95: number; max: number };
type Summary = {
  population: { workers: Distribution; clients: Distribution };
  windows: { workerSide: Distribution; clientSide: Distribution; careCoachAnnual: Distribution };
  estimates: {
    general: { p95: number; max: number };
    careCoach: { p95: number; max: number } | null;
    worstSingleSave: number;
  };
  thresholds: { singleSaveP95: number; singleSaveMax: number };
  pass: { singleSaveP95: boolean; singleSaveMax: boolean };
};

const core = loadCore as {
  SAVE_PATH_DATE_PADDING: number;
  IN_QUERY_CHUNK_SIZE: number;
  SINGLE_SAVE_FIXED_READS: number;
  CARE_COACH_EXTRA_FIXED_READS: number;
  SINGLE_SAVE_READ_P95_LIMIT: number;
  SINGLE_SAVE_READ_MAX_LIMIT: number;
  saveWindow: (date: string) => Window;
  saveScopeRange: (year: number, month: number) => Window;
  sampleSaveDates: (year: number, month: number) => string[];
  careCoachAnnualRange: (year: number) => Window;
  scopedQueryReads: (countsPerId: number[]) => number;
  pickBusiest: (monthCounts: Record<string, number>, size: number) => string[];
  estimateMeasurementReads: (input: {
    workerCount: number; clientCount: number; dualRoleCount: number; sampleSize: number; sampleDateCount: number;
  }) => number;
  buildScheduleApiLoadSummary: (input: {
    year: number;
    month: number;
    sampleSize: number;
    sampleDates: string[];
    population: { workerMonthCounts: Record<string, number>; clientMonthCounts: Record<string, number> };
    workerWindows: Array<{ schedules: number; coachShifts: number }>;
    clientWindows: number[];
    careCoachAnnualCounts: number[];
  }) => Summary;
};

const baseInput = {
  year: 2026,
  month: 11,
  sampleSize: 20,
  sampleDates: ["2026-11-01"],
  population: { workerMonthCounts: { w1: 40 }, clientMonthCounts: { c1: 60 } },
  careCoachAnnualCounts: [] as number[],
};

describe("저장 경로 미러 상수", () => {
  it("창 여유 일수와 in 청크 크기가 TS 정본과 같다", () => {
    expect(core.SAVE_PATH_DATE_PADDING).toBe(TYPE_A_SIBLING_DATE_PADDING);
    expect(core.IN_QUERY_CHUNK_SIZE).toBe(IN_QUERY_CHUNK_SIZE);
  });
});

describe("저장 창", () => {
  it("근무 1건의 창은 routes/schedules.ts의 minDate·maxDate처럼 D±여유다(월·연 경계를 넘는다)", () => {
    expect(core.saveWindow("2026-11-15")).toEqual({ start: "2026-11-13", end: "2026-11-17" });
    expect(core.saveWindow("2026-01-01")).toEqual({ start: "2025-12-30", end: "2026-01-03" });
  });

  it("월 범위는 그 달 어느 날의 창이든 담는다", () => {
    expect(core.saveScopeRange(2026, 2)).toEqual({ start: "2026-01-30", end: "2026-03-02" });
  });

  it("표본 날짜는 창 길이만큼 띄우고, 그 달의 모든 날이 어느 창엔가 든다", () => {
    expect(core.sampleSaveDates(2026, 10)).toEqual([
      "2026-10-01", "2026-10-06", "2026-10-11", "2026-10-16", "2026-10-21", "2026-10-26", "2026-10-31",
    ]);
    // 30일 달은 26일 창이 28일에서 끝나므로 말일을 더한다.
    expect(core.sampleSaveDates(2026, 11).at(-1)).toBe("2026-11-30");
    expect(core.sampleSaveDates(2026, 2).at(-1)).toBe("2026-02-26");
    for (const [year, month, days] of [[2026, 2, 28], [2028, 2, 29], [2026, 11, 30], [2026, 12, 31]]) {
      const windows = core.sampleSaveDates(year, month).map(core.saveWindow);
      for (let day = 1; day <= days; day += 1) {
        const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        expect(windows.some((window) => window.start <= date && date <= window.end), date).toBe(true);
      }
    }
  });

  it("돌봄코치 연간 범위는 전년 12/31부터다(그날 야간 근무의 1/1 구간)", () => {
    expect(core.careCoachAnnualRange(2026)).toEqual({ start: "2025-12-31", end: "2026-12-31" });
  });
});

describe("쿼리 읽기", () => {
  it("in 청크마다 쿼리 1건, 0건이어도 1읽기, id가 없으면 쿼리도 없다", () => {
    expect(core.scopedQueryReads([])).toBe(0);
    expect(core.scopedQueryReads([0])).toBe(1);
    expect(core.scopedQueryReads([7])).toBe(7);
    // 11명이면 청크 2건 — 둘째 청크가 0건이어도 1읽기.
    expect(core.scopedQueryReads([...Array(10).fill(2), 0])).toBe(21);
  });

  it("표본은 그 달 근무가 많은 순, 0건 제외, 같으면 id 순", () => {
    expect(core.pickBusiest({ b: 5, a: 5, c: 9, z: 0 }, 2)).toEqual(["c", "a"]);
  });

  it("측정 자체의 예상 읽기를 미리 계산한다", () => {
    expect(core.estimateMeasurementReads({
      workerCount: 150, clientCount: 130, dualRoleCount: 4, sampleSize: 20, sampleDateCount: 7,
    })).toBe(2 + 150 + 130 + 130 + (20 + 20 + 4) * 7);
  });
});

describe("단건 저장 추정", () => {
  it("조직 전체가 아니라 근무자·대상자 축의 창으로 더한다", () => {
    const summary = core.buildScheduleApiLoadSummary({
      ...baseInput,
      // 근무자: 근무 6건 + 겸직 아님(코치 0건 → 빈 쿼리 1읽기). 대상자: 9건.
      workerWindows: [{ schedules: 6, coachShifts: 0 }],
      clientWindows: [9],
    });
    expect(summary.windows.workerSide.max).toBe(7);
    expect(summary.windows.clientSide.max).toBe(9);
    expect(summary.estimates.general).toEqual({
      p95: core.SINGLE_SAVE_FIXED_READS + 7 + 9,
      max: core.SINGLE_SAVE_FIXED_READS + 7 + 9,
    });
    expect(summary.estimates.careCoach).toBeNull();
    expect(summary.pass).toEqual({ singleSaveP95: true, singleSaveMax: true });
  });

  it("운영 규모(그 달 조직 전체 ≈6,000건)여도 축별 창이 정상이면 통과한다", () => {
    // 예전 모델은 조직 전체 월 근무를 단건 읽기로 잡아 이 경우 늘 실패했다(기준 1,000).
    const summary = core.buildScheduleApiLoadSummary({
      ...baseInput,
      population: {
        workerMonthCounts: Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`w${i}`, 40])),
        clientMonthCounts: Object.fromEntries(Array.from({ length: 130 }, (_, i) => [`c${i}`, 46])),
      },
      workerWindows: Array.from({ length: 140 }, (_, i) => ({ schedules: 5 + (i % 10), coachShifts: 0 })),
      clientWindows: Array.from({ length: 140 }, (_, i) => 6 + (i % 15)),
    });
    expect(summary.population.workers.samples).toBe(150);
    expect(summary.estimates.general.max).toBeLessThan(core.SINGLE_SAVE_READ_P95_LIMIT);
    expect(summary.pass.singleSaveP95).toBe(true);
  });

  it("창이 두꺼워지면 P95 기준에 걸린다", () => {
    const summary = core.buildScheduleApiLoadSummary({
      ...baseInput,
      workerWindows: Array.from({ length: 20 }, () => ({ schedules: 30, coachShifts: 0 })),
      clientWindows: Array.from({ length: 20 }, () => 30),
    });
    expect(summary.estimates.general.p95).toBeGreaterThan(core.SINGLE_SAVE_READ_P95_LIMIT);
    expect(summary.pass.singleSaveP95).toBe(false);
  });

  it("돌봄코치는 연간 조회를 더하고, 최악 기준(일일 한도 1%)은 그것까지 본다", () => {
    const summary = core.buildScheduleApiLoadSummary({
      ...baseInput,
      workerWindows: [{ schedules: 6, coachShifts: 2 }],
      clientWindows: [9],
      careCoachAnnualCounts: [0, 120, 480],
    });
    const general = core.SINGLE_SAVE_FIXED_READS + (6 + 2) + 9;
    expect(summary.windows.careCoachAnnual).toEqual({ samples: 2, p95: 480, max: 480 });
    expect(summary.estimates.careCoach?.max).toBe(general + core.CARE_COACH_EXTRA_FIXED_READS + 480);
    expect(summary.estimates.worstSingleSave).toBe(summary.estimates.careCoach?.max);
    expect(summary.thresholds.singleSaveMax).toBe(500);
    expect(summary.pass).toEqual({ singleSaveP95: true, singleSaveMax: false });
  });

  it("표본이 비면 빈 쿼리 읽기만 남는다", () => {
    const summary = core.buildScheduleApiLoadSummary({ ...baseInput, workerWindows: [], clientWindows: [] });
    expect(summary.estimates.general.max).toBe(core.SINGLE_SAVE_FIXED_READS + 2 + 1);
  });
});
