/* eslint-env node */
// scripts/bundle-budget-core.js
/*
 * 번들 크기 예산의 순수 계산 — Next 빌드 매니페스트에서 라우트별 첫 로드 JS를 두 가지로 구하고 예산과 대조한다
 * (종합분석 B4 §8 2-f · B4-007, 레이아웃 포함 수치는 사용자 결정 2026-11-24). 실행은 check-bundle-budget.js, 예산은 bundle-budget.json.
 *
 * 왜 필요한가: 예전에는 앱 셸이 Firebase Auth·Firestore를 정적 import해 로그인 화면도 ≈240kB였다(2026-11-19 Firestore 지연
 * 로드로 ≈143kB — U01). 달력 모달·현황 패널이 정적 import라 /calendar가 ≈350kB다. 예산이 없으면 정적 import 하나가 전 라우트를
 * 조용히 키워도 아무도 모른다.
 *
 * 두 수치(둘 다 넘으면 안 된다):
 *  1. **First Load**(`routes`) — Next가 빌드 표에 찍는 값과 같다(next/dist/build/utils.js `getJsPageSizeInKb`):
 *     `app-build-manifest.json`의 그 페이지 항목(`…/page`)의 .js 파일 gzip 합. ⚠️ 페이지가 import한 청크만이다 — 루트·그룹
 *     레이아웃에만 있는 청크는 들어가지 않는다.
 *  2. **레이아웃 포함**(`withLayouts`) — 브라우저가 그 주소를 처음 열 때 실제로 받는 JS: 페이지 항목 ∪ 그 위(자기 디렉터리 포함)
 *     모든 세그먼트의 레이아웃·경계 항목(`layout`·`template`·`error`·`loading`·`not-found`) ∪ 루트 `global-error`(같은 파일은 한 번).
 *     빌드 표만 보던 때 /terms는 ≈105kB로 보였지만 루트 틀이 싣던 Firestore까지 실제로는 ≈249kB를 받았다(3-d 전).
 *     어떤 항목을 더하는지는 운영 빌드를 `next start`로 띄워 각 주소의 HTML이 부르는 청크와 대조해 정했다(2026-11-24 —
 *     /terms·/login·/setup은 루트 layout·error·global-error, (main) 화면은 여기에 (main)/layout).
 *  - 공통(shared by all) = `build-manifest.json`의 `rootMainFiles` gzip 합(두 수치 모두에 들어 있다).
 *  - gzip은 level 9(Next가 쓰는 gzip-size와 같다), kB는 1,000바이트. polyfills(`noModule`)는 요즘 브라우저가 받지 않아 뺀다.
 * 라우트 핸들러(`/route` — API·manifest)와 레이아웃·오류 경계 항목 자체는 라우트가 아니라 행으로 만들지 않는다.
 */

/**
 * 매니페스트 항목 키 → 라우트 경로. 페이지가 아니면 null.
 * "/(main)/calendar/page" → "/calendar", "/page" → "/", "/(main)/settings/[tab]/page" → "/settings/[tab]".
 */
function appRouteOf(entryKey) {
  if (!entryKey.endsWith("/page")) return null;
  const segments = entryKey.slice(0, -"/page".length).split("/").filter((segment) => segment && !/^\(.*\)$/.test(segment));
  return `/${segments.join("/")}`;
}

/** 페이지와 함께 받는 세그먼트 파일 — 그 세그먼트 아래 모든 페이지가 RSC 트리에서 참조한다. */
const SEGMENT_ENTRY_KINDS = ["layout", "template", "error", "loading", "not-found"];

/**
 * 페이지 항목 키 → 함께 받는 레이아웃·경계 항목 키(매니페스트에 있는 것만, 루트부터).
 * "/(main)/calendar/page" → ["/layout", "/error", "/(main)/layout", "/global-error"](이 저장소 빌드 기준).
 */
function layoutEntriesOf(pageKey, pages) {
  const segments = pageKey.slice(0, -"/page".length).split("/").filter(Boolean);
  const keys = [];
  for (let depth = 0; depth <= segments.length; depth += 1) {
    const directory = segments.slice(0, depth).map((segment) => `/${segment}`).join("");
    for (const kind of SEGMENT_ENTRY_KINDS) {
      const key = `${directory}/${kind}`;
      if (Object.prototype.hasOwnProperty.call(pages, key)) keys.push(key);
    }
  }
  if (Object.prototype.hasOwnProperty.call(pages, "/global-error")) keys.push("/global-error");
  return keys;
}

/**
 * @param {{ appBuildManifest: { pages: Record<string, string[]> }, buildManifest: { rootMainFiles?: string[] }, sizeOf: (file: string) => number }} input
 * @returns {{ sharedBytes: number, routes: Record<string, number>, withLayouts: Record<string, number>, layoutEntries: Record<string, string[]> }}
 */
function measureFirstLoad({ appBuildManifest, buildManifest, sizeOf }) {
  const cache = new Map();
  const size = (file) => {
    if (!cache.has(file)) cache.set(file, sizeOf(file));
    return cache.get(file);
  };
  const jsBytes = (files) => [...new Set(files)].filter((file) => file.endsWith(".js")).reduce((total, file) => total + size(file), 0);
  const pages = appBuildManifest.pages || {};
  const routes = {};
  const withLayouts = {};
  const layoutEntries = {};
  for (const [key, files] of Object.entries(pages)) {
    const route = appRouteOf(key);
    if (route === null) continue;
    routes[route] = jsBytes(files);
    layoutEntries[route] = layoutEntriesOf(key, pages);
    withLayouts[route] = jsBytes([...files, ...layoutEntries[route].flatMap((entry) => pages[entry])]);
  }
  const sharedBytes = jsBytes(buildManifest.rootMainFiles || []);
  return { sharedBytes, routes, withLayouts, layoutEntries };
}

function toKb(bytes) {
  return Math.round(bytes / 100) / 10;
}

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** 한 수치의 라우트 행 — 목록에 없는 라우트는 기본 예산. */
function figureRows(measuredRoutes, figureBudget, figure) {
  return Object.keys(measuredRoutes).sort().map((route) => {
    const listed = hasOwn(figureBudget.routes, route);
    const kb = toKb(measuredRoutes[route]);
    const budgetKb = listed ? figureBudget.routes[route] : figureBudget.defaultRouteKb;
    return { figure, route, kb, budgetKb, defaulted: !listed, over: kb > budgetKb };
  });
}

/**
 * @param {{ sharedBytes: number, routes: Record<string, number>, withLayouts: Record<string, number> }} measured
 * @param {{ sharedKb: number, defaultRouteKb: number, routes: Record<string, number>,
 *   withLayouts: { defaultRouteKb: number, routes: Record<string, number> } }} budget
 */
function compareBundleBudget(measured, budget) {
  if (!budget.withLayouts || typeof budget.withLayouts.defaultRouteKb !== "number" || !budget.withLayouts.routes) {
    throw new Error("예산 파일에 withLayouts(레이아웃 포함 첫 로드 예산)가 없습니다 — `node scripts/check-bundle-budget.js --suggest`로 만드세요.");
  }
  const sharedKb = toKb(measured.sharedBytes);
  const rows = [
    { figure: "firstLoad", route: "(shared by all)", kb: sharedKb, budgetKb: budget.sharedKb, defaulted: false, over: sharedKb > budget.sharedKb },
    ...figureRows(measured.routes, budget, "firstLoad"),
  ];
  const layoutRows = figureRows(measured.withLayouts, budget.withLayouts, "withLayouts");
  return {
    rows,
    layoutRows,
    violations: [...rows, ...layoutRows].filter((row) => row.over),
    // 예산에는 있는데 빌드에 없는 라우트 — 라우트를 지웠거나 옮겼다. 실패시키지 않고 정리하라고 알린다.
    staleRoutes: [...new Set([...Object.keys(budget.routes), ...Object.keys(budget.withLayouts.routes)])]
      .filter((route) => !(route in measured.routes))
      .sort(),
  };
}

/** 지금 빌드 + 여유(기본 10%)로 예산을 제안한다 — 큰 화면을 일부러 키운 뒤 예산을 고칠 때 쓴다. */
function suggestBudget(measured, headroom = 0.1) {
  const withHeadroom = (bytes) => Math.ceil(toKb(bytes) * (1 + headroom));
  const suggestRoutes = (routes) => Object.fromEntries(Object.keys(routes).sort().map((route) => [route, withHeadroom(routes[route])]));
  return {
    sharedKb: withHeadroom(measured.sharedBytes),
    routes: suggestRoutes(measured.routes),
    withLayouts: { routes: suggestRoutes(measured.withLayouts) },
  };
}

/** 위반 한 줄 — "/calendar 400 kB > 394 kB", 레이아웃 포함이면 "/calendar (레이아웃 포함) …". */
function describeViolation(row) {
  const label = row.figure === "withLayouts" ? `${row.route} (레이아웃 포함)` : row.route;
  return `${label} ${row.kb} kB > ${row.budgetKb} kB`;
}

function formatBudgetTable(result) {
  const mark = (row) => (row.over ? " ✗" : row.defaulted ? " *" : "");
  const layoutByRoute = new Map(result.layoutRows.map((row) => [row.route, row]));
  const lines = [`${"라우트".padEnd(24)}${"First Load".padStart(12)}${"예산".padStart(10)}${"레이아웃 포함".padStart(14)}${"예산".padStart(10)}`];
  for (const row of result.rows) {
    const layout = layoutByRoute.get(row.route);
    lines.push(
      `${row.route.padEnd(24)}${`${row.kb} kB`.padStart(12)}${`${row.budgetKb} kB${mark(row)}`.padStart(10)}`
      + (layout ? `${`${layout.kb} kB`.padStart(14)}${`${layout.budgetKb} kB${mark(layout)}`.padStart(10)}` : `${"-".padStart(14)}${"-".padStart(10)}`),
    );
  }
  lines.push("✗ 예산 초과 · * 목록에 없어 기본 예산");
  return lines;
}

module.exports = { appRouteOf, layoutEntriesOf, measureFirstLoad, compareBundleBudget, suggestBudget, describeViolation, formatBudgetTable };
