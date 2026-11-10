// tests/scripts/bundleBudget.test.ts
// 번들 예산(종합분석 B4 §8 2-f) — 라우트별 First Load JS를 Next 빌드 표와 같은 식으로 구하고, 예산을 넘으면 CI가 실패하는지 고정한다.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import coreModule from "../../scripts/bundle-budget-core.js";

type Measured = { sharedBytes: number; routes: Record<string, number> };
type Budget = { sharedKb: number; defaultRouteKb: number; routes: Record<string, number> };
type Row = { route: string; kb: number; budgetKb: number; defaulted: boolean; over: boolean };
const core = coreModule as unknown as {
  appRouteOf: (key: string) => string | null;
  measureFirstLoad: (input: {
    appBuildManifest: { pages: Record<string, string[]> };
    buildManifest: { rootMainFiles?: string[] };
    sizeOf: (file: string) => number;
  }) => Measured;
  compareBundleBudget: (measured: Measured, budget: Budget) => { rows: Row[]; violations: Row[]; staleRoutes: string[] };
  suggestBudget: (measured: Measured, headroom?: number) => { sharedKb: number; routes: Record<string, number> };
};

const ROOT = path.resolve(__dirname, "../..");

describe("appRouteOf", () => {
  it("라우트 그룹과 /page를 걷어 주소로 바꾸고, 페이지가 아닌 항목은 뺀다", () => {
    expect(core.appRouteOf("/(main)/calendar/page")).toBe("/calendar");
    expect(core.appRouteOf("/(main)/settings/[tab]/page")).toBe("/settings/[tab]");
    expect(core.appRouteOf("/page")).toBe("/");
    expect(core.appRouteOf("/_not-found/page")).toBe("/_not-found");
    expect(core.appRouteOf("/(main)/layout")).toBeNull();
    expect(core.appRouteOf("/api/schedules/route")).toBeNull();
    expect(core.appRouteOf("/manifest.webmanifest/route")).toBeNull();
  });
});

describe("measureFirstLoad", () => {
  it("페이지 항목의 .js 합(레이아웃 청크 포함, 같은 파일은 한 번) · 공통은 rootMainFiles", () => {
    const sizes: Record<string, number> = { "a.js": 1000, "b.js": 2000, "c.js": 500, "x.css": 9999 };
    const measured = core.measureFirstLoad({
      appBuildManifest: { pages: {
        "/(main)/calendar/page": ["a.js", "b.js", "c.js", "x.css", "a.js"],
        "/login/page": ["a.js", "c.js"],
        "/(main)/layout": ["a.js", "b.js"],
      } },
      buildManifest: { rootMainFiles: ["a.js"] },
      sizeOf: (file) => sizes[file],
    });
    expect(measured).toEqual({ sharedBytes: 1000, routes: { "/calendar": 3500, "/login": 1500 } });
  });
});

describe("compareBundleBudget", () => {
  const budget: Budget = { sharedKb: 110, defaultRouteKb: 300, routes: { "/calendar": 390, "/gone": 100 } };

  it("예산 안이면 위반이 없고, 목록에 없는 라우트는 기본 예산으로 본다", () => {
    const result = core.compareBundleBudget({ sharedBytes: 103_000, routes: { "/calendar": 357_300, "/new": 250_000 } }, budget);
    expect(result.violations).toEqual([]);
    expect(result.rows.find((row) => row.route === "/new")).toMatchObject({ budgetKb: 300, defaulted: true });
    expect(result.staleRoutes).toEqual(["/gone"]);
  });

  it("라우트나 공통 청크가 예산을 넘으면 위반이다", () => {
    const result = core.compareBundleBudget({ sharedBytes: 111_000, routes: { "/calendar": 391_000, "/new": 300_100 } }, budget);
    expect(result.violations.map((row) => row.route)).toEqual(["(shared by all)", "/calendar", "/new"]);
  });

  it("제안 예산은 지금 크기 + 10%를 올림한다", () => {
    expect(core.suggestBudget({ sharedBytes: 102_900, routes: { "/calendar": 357_300 } }))
      .toEqual({ sharedKb: 114, routes: { "/calendar": 394 } });
  });
});

describe("check-bundle-budget.js (CI 단계)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  /** 가짜 빌드 출력 — 압축되지 않는 무작위 바이트라 gzip 크기 ≈ 원래 크기다. */
  function fakeBuild(pageBytes: number) {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "bundle-budget-"));
    dirs.push(dist);
    fs.mkdirSync(path.join(dist, "static/chunks"), { recursive: true });
    const noise = (bytes: number) => crypto.randomBytes(bytes);
    fs.writeFileSync(path.join(dist, "static/chunks/main.js"), noise(2000));
    fs.writeFileSync(path.join(dist, "static/chunks/page.js"), noise(pageBytes));
    fs.writeFileSync(path.join(dist, "app-build-manifest.json"), JSON.stringify({ pages: {
      "/(main)/calendar/page": ["static/chunks/main.js", "static/chunks/page.js"],
    } }));
    fs.writeFileSync(path.join(dist, "build-manifest.json"), JSON.stringify({ rootMainFiles: ["static/chunks/main.js"] }));
    const gz = (file: string) => zlib.gzipSync(fs.readFileSync(path.join(dist, file)), { level: 9 }).length;
    const calendarKb = (gz("static/chunks/main.js") + gz("static/chunks/page.js")) / 1000;
    const budgetFile = path.join(dist, "budget.json");
    fs.writeFileSync(budgetFile, JSON.stringify({ sharedKb: 10, defaultRouteKb: 10, routes: { "/calendar": 6 } }));
    return { dist, budgetFile, calendarKb };
  }

  const run = (dist: string, budgetFile: string) => spawnSync(
    process.execPath,
    [path.join(ROOT, "scripts/check-bundle-budget.js"), `--dist=${dist}`, `--budget=${budgetFile}`],
    { encoding: "utf8" },
  );

  it("예산 안이면 0으로 끝난다", () => {
    const { dist, budgetFile, calendarKb } = fakeBuild(1000);
    expect(calendarKb).toBeLessThan(6);
    const result = run(dist, budgetFile);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("/calendar");
  });

  it("일부러 넘기면 1로 끝나고 넘은 라우트를 말한다", () => {
    const { dist, budgetFile, calendarKb } = fakeBuild(8000);
    expect(calendarKb).toBeGreaterThan(6);
    const result = run(dist, budgetFile);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FAIL 번들 예산 초과: /calendar");
  });

  it("빌드 출력이 없으면 build를 먼저 하라고 실패한다", () => {
    const result = run(path.join(os.tmpdir(), "no-such-next-dir"), path.join(ROOT, "scripts/bundle-budget.json"));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("npm run build");
  });

  it("CI static job이 빌드 직후 예산을 검사한다", () => {
    const workflow = fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const staticJob = workflow.slice(workflow.indexOf("  static:"), workflow.indexOf("  emulator:"));
    const buildAt = staticJob.indexOf("run: npm run build");
    expect(buildAt).toBeGreaterThan(0);
    expect(staticJob.indexOf("run: npm run check:bundle-budget")).toBeGreaterThan(buildAt);
    const scripts = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts as Record<string, string>;
    expect(scripts["check:bundle-budget"]).toBe("node scripts/check-bundle-budget.js");
  });

  it("저장소 예산 파일은 모든 라우트에 숫자 상한을 둔다", () => {
    const budget = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/bundle-budget.json"), "utf8")) as Budget;
    expect(budget.sharedKb).toBeGreaterThan(0);
    expect(budget.defaultRouteKb).toBeGreaterThan(0);
    for (const route of ["/calendar", "/dashboard", "/login", "/settings"]) expect(budget.routes[route]).toBeGreaterThan(0);
  });
});
