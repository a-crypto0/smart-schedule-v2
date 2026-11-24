// tests/scripts/bundleBudget.test.ts
// 번들 예산(종합분석 B4 §8 2-f) — 라우트별 첫 로드 JS를 두 수치(Next 빌드 표의 First Load · 레이아웃 포함 실제 첫 로드)로 구하고,
// 어느 쪽이든 예산을 넘으면 CI가 실패하는지 고정한다(레이아웃 포함 수치는 사용자 결정 2026-11-24).
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import coreModule from "../../scripts/bundle-budget-core.js";

type Measured = { sharedBytes: number; routes: Record<string, number>; withLayouts: Record<string, number>; layoutEntries?: Record<string, string[]> };
type FigureBudget = { defaultRouteKb: number; routes: Record<string, number> };
type Budget = FigureBudget & { sharedKb: number; withLayouts?: FigureBudget };
type Row = { figure: "firstLoad" | "withLayouts"; route: string; kb: number; budgetKb: number; defaulted: boolean; over: boolean };
type Comparison = { rows: Row[]; layoutRows: Row[]; violations: Row[]; staleRoutes: string[] };
const core = coreModule as unknown as {
  appRouteOf: (key: string) => string | null;
  layoutEntriesOf: (pageKey: string, pages: Record<string, string[]>) => string[];
  measureFirstLoad: (input: {
    appBuildManifest: { pages: Record<string, string[]> };
    buildManifest: { rootMainFiles?: string[] };
    sizeOf: (file: string) => number;
  }) => Required<Measured>;
  compareBundleBudget: (measured: Measured, budget: Budget) => Comparison;
  suggestBudget: (measured: Measured, headroom?: number) => { sharedKb: number; routes: Record<string, number>; withLayouts: { routes: Record<string, number> } };
  describeViolation: (row: Row) => string;
  formatBudgetTable: (result: Comparison) => string[];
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

describe("layoutEntriesOf — 페이지와 함께 받는 레이아웃·경계 항목", () => {
  // 이 저장소 운영 빌드의 모양(2026-11-24) + 가상의 깊은 세그먼트·다른 그룹.
  const pages: Record<string, string[]> = {
    "/layout": [], "/error": [], "/global-error": [], "/_not-found/page": [],
    "/(main)/layout": [], "/(main)/calendar/page": [],
    "/(main)/settings/layout": [], "/(main)/settings/loading": [], "/(main)/settings/[tab]/page": [], "/(main)/settings/[tab]/error": [],
    "/(auth)/layout": [], "/login/page": [], "/(auth)/signup/page": [],
    "/api/schedules/route": [],
  };

  it("루트 화면은 루트 layout·error와 global-error만 받는다", () => {
    expect(core.layoutEntriesOf("/login/page", pages)).toEqual(["/layout", "/error", "/global-error"]);
    expect(core.layoutEntriesOf("/_not-found/page", pages)).toEqual(["/layout", "/error", "/global-error"]);
  });

  it("(main) 화면은 그룹 레이아웃까지 — 다른 그룹·다른 세그먼트의 레이아웃은 붙이지 않는다", () => {
    expect(core.layoutEntriesOf("/(main)/calendar/page", pages)).toEqual(["/layout", "/error", "/(main)/layout", "/global-error"]);
    expect(core.layoutEntriesOf("/(auth)/signup/page", pages)).toEqual(["/layout", "/error", "/(auth)/layout", "/global-error"]);
  });

  it("깊은 화면은 위의 모든 세그먼트와 자기 디렉터리의 경계를 루트부터 붙인다", () => {
    expect(core.layoutEntriesOf("/(main)/settings/[tab]/page", pages)).toEqual([
      "/layout", "/error", "/(main)/layout", "/(main)/settings/layout", "/(main)/settings/loading", "/(main)/settings/[tab]/error", "/global-error",
    ]);
  });
});

describe("measureFirstLoad", () => {
  const sizes: Record<string, number> = {
    "main.js": 1000, "root-layout.js": 4000, "firebase.js": 3000, "error.js": 100, "global-error.js": 200,
    "main-layout.js": 700, "calendar.js": 2000, "login.js": 500, "x.css": 9999,
  };
  const measure = () => core.measureFirstLoad({
    appBuildManifest: { pages: {
      "/layout": ["main.js", "root-layout.js", "firebase.js", "x.css"],
      "/error": ["main.js", "error.js"],
      "/global-error": ["main.js", "global-error.js"],
      "/(main)/layout": ["main.js", "firebase.js", "main-layout.js"],
      "/(main)/calendar/page": ["main.js", "firebase.js", "calendar.js", "x.css", "calendar.js"],
      "/login/page": ["main.js", "login.js"],
      "/api/schedules/route": ["main.js"],
    } },
    buildManifest: { rootMainFiles: ["main.js"] },
    sizeOf: (file) => sizes[file],
  });

  it("First Load는 페이지 항목의 .js 합뿐이다 — 루트·그룹 레이아웃에만 있는 청크는 빠진다(Next 빌드 표와 같다)", () => {
    const measured = measure();
    expect(measured.sharedBytes).toBe(1000);
    expect(measured.routes).toEqual({ "/calendar": 1000 + 3000 + 2000, "/login": 1000 + 500 });
  });

  it("레이아웃 포함은 페이지 ∪ 함께 받는 레이아웃·경계의 .js 합이다 — 여러 항목에 든 파일은 한 번만 센다", () => {
    const measured = measure();
    // /calendar: main·firebase·calendar(페이지) + root-layout(루트) + error + global-error + main-layout — firebase·main은 겹쳐도 한 번.
    expect(measured.withLayouts["/calendar"]).toBe(1000 + 3000 + 2000 + 4000 + 100 + 200 + 700);
    // /login: 페이지에 없는 루트 틀의 firebase가 여기서 잡힌다 — 빌드 표(1,500)로는 보이지 않던 몫.
    expect(measured.withLayouts["/login"]).toBe(1000 + 500 + 4000 + 3000 + 100 + 200);
    expect(measured.layoutEntries["/login"]).toEqual(["/layout", "/error", "/global-error"]);
    expect(Object.keys(measured.withLayouts)).toEqual(Object.keys(measured.routes));
  });
});

describe("compareBundleBudget", () => {
  const budget: Budget = {
    sharedKb: 110, defaultRouteKb: 300, routes: { "/calendar": 390, "/gone": 100 },
    withLayouts: { defaultRouteKb: 330, routes: { "/calendar": 410, "/login": 160, "/removed": 100 } },
  };

  it("예산 안이면 위반이 없고, 목록에 없는 라우트는 수치마다 기본 예산으로 본다", () => {
    const result = core.compareBundleBudget({
      sharedBytes: 103_000,
      routes: { "/calendar": 357_300, "/login": 143_000, "/new": 250_000 },
      withLayouts: { "/calendar": 384_000, "/login": 152_000, "/new": 320_000 },
    }, budget);
    expect(result.violations).toEqual([]);
    expect(result.rows.find((row) => row.route === "/new")).toMatchObject({ budgetKb: 300, defaulted: true });
    expect(result.layoutRows.find((row) => row.route === "/new")).toMatchObject({ figure: "withLayouts", budgetKb: 330, defaulted: true });
    expect(result.layoutRows.find((row) => row.route === "/login")).toMatchObject({ kb: 152, budgetKb: 160, defaulted: false });
    // 예산에만 있고 빌드에 없는 라우트(지웠거나 옮겼다) — 두 목록에서 모아 정리하라고 알린다.
    expect(result.staleRoutes).toEqual(["/gone", "/removed"]);
  });

  it("라우트나 공통 청크가 빌드 표 예산을 넘으면 위반이다", () => {
    const result = core.compareBundleBudget({
      sharedBytes: 111_000,
      routes: { "/calendar": 391_000, "/new": 300_100 },
      withLayouts: { "/calendar": 400_000, "/new": 320_000 },
    }, budget);
    expect(result.violations.map((row) => [row.figure, row.route])).toEqual([
      ["firstLoad", "(shared by all)"], ["firstLoad", "/calendar"], ["firstLoad", "/new"],
    ]);
  });

  it("빌드 표 수치는 예산 안인데 레이아웃 포함 수치만 넘어도 위반이다 — 루트 틀에 정적 import가 늘었을 때", () => {
    const result = core.compareBundleBudget({
      sharedBytes: 103_000,
      routes: { "/calendar": 357_300, "/login": 143_000 },
      withLayouts: { "/calendar": 384_000, "/login": 252_000 },
    }, budget);
    expect(result.rows.filter((row) => row.over)).toEqual([]);
    expect(result.violations).toEqual([
      { figure: "withLayouts", route: "/login", kb: 252, budgetKb: 160, defaulted: false, over: true },
    ]);
    expect(core.describeViolation(result.violations[0])).toBe("/login (레이아웃 포함) 252 kB > 160 kB");
    const table = core.formatBudgetTable(result).join("\n");
    expect(table).toContain("레이아웃 포함");
    expect(table).toMatch(/\/login .*252 kB .*160 kB ✗/);
  });

  it("예산 파일에 레이아웃 포함 예산이 없으면 비교하지 않고 실패한다 — 한 수치만 보는 상태로 조용히 돌아가지 않게", () => {
    const { withLayouts: _omitted, ...withoutLayouts } = budget;
    expect(() => core.compareBundleBudget({ sharedBytes: 1, routes: {}, withLayouts: {} }, withoutLayouts))
      .toThrow(/withLayouts/);
  });

  it("제안 예산은 두 수치 모두 지금 크기 + 10%를 올림한다", () => {
    expect(core.suggestBudget({ sharedBytes: 102_900, routes: { "/calendar": 357_300 }, withLayouts: { "/calendar": 384_300 } }))
      .toEqual({ sharedKb: 114, routes: { "/calendar": 394 }, withLayouts: { routes: { "/calendar": 423 } } });
  });
});

describe("check-bundle-budget.js (CI 단계)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  /** 가짜 빌드 출력 — 압축되지 않는 무작위 바이트라 gzip 크기 ≈ 원래 크기다. 루트 레이아웃에만 있는 청크(`layout.js`)를 따로 둔다. */
  function fakeBuild(pageBytes: number, layoutBytes = 500) {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "bundle-budget-"));
    dirs.push(dist);
    fs.mkdirSync(path.join(dist, "static/chunks"), { recursive: true });
    const noise = (bytes: number) => crypto.randomBytes(bytes);
    fs.writeFileSync(path.join(dist, "static/chunks/main.js"), noise(2000));
    fs.writeFileSync(path.join(dist, "static/chunks/page.js"), noise(pageBytes));
    fs.writeFileSync(path.join(dist, "static/chunks/layout.js"), noise(layoutBytes));
    fs.writeFileSync(path.join(dist, "app-build-manifest.json"), JSON.stringify({ pages: {
      "/layout": ["static/chunks/main.js", "static/chunks/layout.js"],
      "/(main)/calendar/page": ["static/chunks/main.js", "static/chunks/page.js"],
    } }));
    fs.writeFileSync(path.join(dist, "build-manifest.json"), JSON.stringify({ rootMainFiles: ["static/chunks/main.js"] }));
    const gz = (file: string) => zlib.gzipSync(fs.readFileSync(path.join(dist, file)), { level: 9 }).length;
    const calendarKb = (gz("static/chunks/main.js") + gz("static/chunks/page.js")) / 1000;
    const calendarWithLayoutsKb = calendarKb + gz("static/chunks/layout.js") / 1000;
    const budgetFile = path.join(dist, "budget.json");
    fs.writeFileSync(budgetFile, JSON.stringify({
      sharedKb: 10, defaultRouteKb: 10, routes: { "/calendar": 6 },
      withLayouts: { defaultRouteKb: 10, routes: { "/calendar": 9 } },
    }));
    return { dist, budgetFile, calendarKb, calendarWithLayoutsKb };
  }

  const run = (dist: string, budgetFile: string) => spawnSync(
    process.execPath,
    [path.join(ROOT, "scripts/check-bundle-budget.js"), `--dist=${dist}`, `--budget=${budgetFile}`],
    { encoding: "utf8" },
  );

  it("예산 안이면 0으로 끝난다", () => {
    const { dist, budgetFile, calendarKb, calendarWithLayoutsKb } = fakeBuild(1000);
    expect(calendarKb).toBeLessThan(6);
    expect(calendarWithLayoutsKb).toBeLessThan(9);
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

  it("루트 레이아웃 청크가 커져 레이아웃 포함 수치만 넘어도 1로 끝난다 — 빌드 표 수치는 그대로인데", () => {
    const { dist, budgetFile, calendarKb, calendarWithLayoutsKb } = fakeBuild(1000, 7000);
    expect(calendarKb).toBeLessThan(6);
    expect(calendarWithLayoutsKb).toBeGreaterThan(9);
    const result = run(dist, budgetFile);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FAIL 번들 예산 초과: /calendar (레이아웃 포함)");
  });

  it("예산 파일에 레이아웃 포함 예산이 없으면 1로 끝난다", () => {
    const { dist, budgetFile } = fakeBuild(1000);
    fs.writeFileSync(budgetFile, JSON.stringify({ sharedKb: 10, defaultRouteKb: 10, routes: { "/calendar": 6 } }));
    const result = run(dist, budgetFile);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("withLayouts");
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

  it("저장소 예산 파일은 모든 라우트에 두 수치의 숫자 상한을 둔다", () => {
    const budget = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/bundle-budget.json"), "utf8")) as Budget;
    expect(budget.sharedKb).toBeGreaterThan(0);
    expect(budget.defaultRouteKb).toBeGreaterThan(0);
    for (const route of ["/calendar", "/dashboard", "/login", "/settings"]) expect(budget.routes[route]).toBeGreaterThan(0);
    // 레이아웃 포함 예산은 같은 라우트 목록이고, 같은 페이지에 레이아웃을 더한 값이라 빌드 표 예산보다 작을 수 없다.
    expect(budget.withLayouts?.defaultRouteKb).toBeGreaterThanOrEqual(budget.defaultRouteKb);
    expect(Object.keys(budget.withLayouts?.routes ?? {}).sort()).toEqual(Object.keys(budget.routes).sort());
    for (const [route, kb] of Object.entries(budget.routes)) expect(budget.withLayouts?.routes[route]).toBeGreaterThanOrEqual(kb);
  });
});
