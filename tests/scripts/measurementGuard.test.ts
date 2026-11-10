// tests/scripts/measurementGuard.test.ts
// measure:* 스크립트의 읽기 가드(종합분석 A7-014) — 측정이 자기 읽기를 먼저 보여주고, 문서를 받거나 상한을 넘으면
// `--yes` 없이는 멈추는지 고정한다. release:verify는 `--yes` 없이 measure:schedule-api를 부르므로 평소 규모는 통과해야 한다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import guardModule from "../../scripts/measurement-guard.js";
import loadCoreModule from "../../scripts/schedule-api-load-core.js";

type Step = { label: string; reads: number; documents?: boolean };
type Result = { total: number; ceiling: number; needsConfirmation: boolean; confirmed: boolean; proceed: boolean; reasons: string[] };
const guard = guardModule as unknown as {
  MEASUREMENT_READ_CEILING: number;
  countQueryReads: (matched: number) => number;
  evaluateMeasurementReads: (input: { steps: Step[]; argv?: string[]; ceiling?: number }) => Result;
  formatMeasurementPlan: (steps: Step[], result: Result) => string[];
  measurementConfirmationError: (result: Result) => Error;
};
const loadCore = loadCoreModule as unknown as {
  estimateMeasurementReads: (input: {
    workerCount: number; clientCount: number; dualRoleCount: number; sampleSize: number; sampleDateCount: number;
  }) => number;
  sampleSaveDates: (year: number, month: number) => string[];
};

describe("evaluateMeasurementReads", () => {
  it("count()·작은 고정 문서만이고 상한 이하이면 확인 없이 진행한다", () => {
    const result = guard.evaluateMeasurementReads({
      steps: [{ label: "count", reads: 300 }, { label: "디렉터리", reads: 2 }],
      argv: ["node", "script"],
    });
    expect(result).toMatchObject({ total: 302, needsConfirmation: false, proceed: true });
  });

  it("문서를 받는 단계가 있으면 합계가 작아도 --yes가 있어야 진행한다", () => {
    const steps = [{ label: "count", reads: 10 }, { label: "대상자 문서", reads: 150, documents: true }];
    const without = guard.evaluateMeasurementReads({ steps, argv: ["node", "script", "--detail"] });
    expect(without.proceed).toBe(false);
    expect(without.reasons.join(" ")).toContain("대상자 문서");
    expect(guard.measurementConfirmationError(without).message).toMatch(/--yes/);
    expect(guard.evaluateMeasurementReads({ steps, argv: ["--detail", "--yes"] }).proceed).toBe(true);
  });

  it("합계가 상한(무료 한도의 5%)을 넘으면 count()만이어도 --yes를 요구한다", () => {
    expect(guard.MEASUREMENT_READ_CEILING).toBe(2500);
    const steps = [{ label: "count", reads: guard.MEASUREMENT_READ_CEILING + 1 }];
    expect(guard.evaluateMeasurementReads({ steps, argv: [] }).proceed).toBe(false);
    expect(guard.evaluateMeasurementReads({ steps, argv: ["--yes"] }).proceed).toBe(true);
  });

  it("계획 출력은 단계별 예상과 합계·한도 비율을 보인다", () => {
    const steps = [{ label: "S2 count()", reads: 150 }, { label: "담당 분포", reads: 150, documents: true }];
    const lines = guard.formatMeasurementPlan(steps, guard.evaluateMeasurementReads({ steps, argv: [] }));
    expect(lines.join("\n")).toContain("담당 분포: 150 (문서 수신)");
    expect(lines.at(-1)).toContain("합계: 300");
    expect(lines.at(-1)).toContain("(1%)");
  });

  it("count()는 1,000건당 1읽기(0건이어도 1)", () => {
    expect(guard.countQueryReads(0)).toBe(1);
    expect(guard.countQueryReads(1000)).toBe(1);
    expect(guard.countQueryReads(6200)).toBe(7);
  });
});

describe("measure:schedule-api 가드 연결", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../../scripts/measure-schedule-api-load.js"), "utf8");

  it("표본 count()를 시작하기 전에 가드를 판정하고, 통과하지 못하면 던진다", () => {
    const guardAt = source.indexOf("evaluateMeasurementReads(");
    const throwAt = source.indexOf("if (!guard.proceed) throw measurementConfirmationError(guard)");
    const firstPopulationCount = source.indexOf("mapLimit(workerIds");
    expect(guardAt).toBeGreaterThan(0);
    expect(throwAt).toBeGreaterThan(guardAt);
    expect(firstPopulationCount).toBeGreaterThan(throwAt);
  });

  it("평소 규모(인력 150·대상자 130·겸직 4·표본 20)는 상한 안이라 release:verify가 --yes 없이 돈다", () => {
    const estimate = loadCore.estimateMeasurementReads({
      workerCount: 150, clientCount: 130, dualRoleCount: 4, sampleSize: 20, sampleDateCount: loadCore.sampleSaveDates(2026, 11).length,
    });
    expect(estimate).toBeLessThanOrEqual(guard.MEASUREMENT_READ_CEILING);
  });
});
