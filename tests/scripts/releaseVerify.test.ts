// tests/scripts/releaseVerify.test.ts
// release:verify가 끝까지 돌 수 있는지 — 단계가 부르는 npm 스크립트가 실제로 있는지와
// 게이트가 읽기 가드를 건너뛰지 않는지를 고정한다(종합분석 A1-004·A1-005).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import releaseVerifyCore from "../../scripts/release-verify-core.js";

type Step = [label: string, command: string, args: string[], artifactName?: string];

const { buildReleaseSteps } = releaseVerifyCore as {
  buildReleaseSteps: (options: {
    target: "preview" | "production";
    year: string;
    month: string;
    npmBin: string;
    gitBin: string;
  }) => Step[];
};

const packageScripts: Record<string, string> = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8"),
).scripts;

const TARGETS = ["preview", "production"] as const;
const stepsFor = (target: (typeof TARGETS)[number]) =>
  buildReleaseSteps({ target, year: "2026", month: "11", npmBin: "npm", gitBin: "git" });

describe("release:verify 단계 목록", () => {
  it.each(TARGETS)("%s: 부르는 npm 스크립트가 모두 package.json에 있다", (target) => {
    // 예전 목록은 2026-09에 지워진 `migrate:type-a-bonus-cap`을 불러 늘 10번째 단계에서 멈췄다.
    const missing: string[] = [];
    for (const [label, command, args] of stepsFor(target)) {
      if (command !== "npm") continue;
      const [verb, scriptName] = args;
      if (verb === "run") {
        if (!packageScripts[scriptName]) missing.push(`${label}: npm run ${scriptName}`);
      } else if (verb === "test") {
        if (!packageScripts.test) missing.push(`${label}: npm test`);
      } else {
        // run·test 외에는 npm 내장 명령(audit)만 허용한다 — 새 동사가 생기면 여기서 확인하게 한다.
        expect(verb).toBe("audit");
      }
    }
    expect(missing).toEqual([]);
  });

  it.each(TARGETS)("%s: 읽기 가드를 건너뛰는 `--yes`도, 레거시 마이그레이션 dry-run도 없다", (target) => {
    // `--yes`는 confirmEstimatedReads를 건너뛰어 수만 건 읽기를 조용히 쓴다. `--yes` 없는 dry-run은
    // 가드가 exit 1로 멈춰 게이트가 늘 실패하므로 마이그레이션은 게이트 밖(runbook 수동 절차)에 둔다.
    const steps = stepsFor(target);
    expect(steps.filter(([, , args]) => args.includes("--yes")).map(([label]) => label)).toEqual([]);
    expect(steps.filter(([, , args]) => args.some((arg) => arg.startsWith("migrate:"))).map(([label]) => label)).toEqual([]);
  });

  it("측정 단계는 대표 연월을 넘기고 결과를 산출물로 남긴다", () => {
    const measure = stepsFor("preview").find(([, , args]) => args.includes("measure:schedule-api"));
    expect(measure?.[2]).toEqual(["run", "measure:schedule-api", "--", "--year=2026", "--month=11"]);
    expect(measure?.[3]).toBe("schedule-api-measurement.txt");
  });
});
