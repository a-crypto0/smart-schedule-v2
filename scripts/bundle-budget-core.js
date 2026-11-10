/* eslint-env node */
// scripts/bundle-budget-core.js
/*
 * 번들 크기 예산의 순수 계산 — Next 빌드 매니페스트에서 라우트별 First Load JS를 구하고 예산과 대조한다
 * (종합분석 B4 §8 2-f · B4-007). 실행은 check-bundle-budget.js, 예산은 bundle-budget.json.
 *
 * 왜 필요한가: 앱 셸이 Firebase Auth·Firestore를 정적 import해 로그인 화면도 ≈240kB이고, 달력 모달·현황 패널이 정적
 * import라 /calendar가 ≈350kB다. 예산이 없으면 정적 import 하나가 전 라우트를 조용히 키워도 아무도 모른다.
 *
 * 크기는 Next가 빌드 표에 찍는 것과 같은 식이다(next/dist/build/utils.js `getJsPageSizeInKb`):
 *  - 앱 라우트의 First Load = `app-build-manifest.json`의 그 페이지 항목(레이아웃 청크 포함)의 .js 파일 gzip 합.
 *  - 공통(shared by all) = `build-manifest.json`의 `rootMainFiles` gzip 합.
 *  - gzip은 level 9(Next가 쓰는 gzip-size와 같다), kB는 1,000바이트.
 * 라우트 핸들러(`/route` — API·manifest)와 레이아웃·오류 경계 항목은 페이지가 아니라 뺀다.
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

/**
 * @param {{ appBuildManifest: { pages: Record<string, string[]> }, buildManifest: { rootMainFiles?: string[] }, sizeOf: (file: string) => number }} input
 * @returns {{ sharedBytes: number, routes: Record<string, number> }}
 */
function measureFirstLoad({ appBuildManifest, buildManifest, sizeOf }) {
  const cache = new Map();
  const size = (file) => {
    if (!cache.has(file)) cache.set(file, sizeOf(file));
    return cache.get(file);
  };
  const jsOnly = (files) => [...new Set(files)].filter((file) => file.endsWith(".js"));
  const routes = {};
  for (const [key, files] of Object.entries(appBuildManifest.pages || {})) {
    const route = appRouteOf(key);
    if (route === null) continue;
    routes[route] = jsOnly(files).reduce((total, file) => total + size(file), 0);
  }
  const sharedBytes = jsOnly(buildManifest.rootMainFiles || []).reduce((total, file) => total + size(file), 0);
  return { sharedBytes, routes };
}

function toKb(bytes) {
  return Math.round(bytes / 100) / 10;
}

/**
 * @param {{ sharedBytes: number, routes: Record<string, number> }} measured
 * @param {{ sharedKb: number, defaultRouteKb: number, routes: Record<string, number> }} budget
 */
function compareBundleBudget(measured, budget) {
  const rows = [{ route: "(shared by all)", kb: toKb(measured.sharedBytes), budgetKb: budget.sharedKb, defaulted: false }];
  for (const route of Object.keys(measured.routes).sort()) {
    const listed = Object.prototype.hasOwnProperty.call(budget.routes, route);
    rows.push({
      route,
      kb: toKb(measured.routes[route]),
      budgetKb: listed ? budget.routes[route] : budget.defaultRouteKb,
      defaulted: !listed,
    });
  }
  for (const row of rows) row.over = row.kb > row.budgetKb;
  return {
    rows,
    violations: rows.filter((row) => row.over),
    // 예산에는 있는데 빌드에 없는 라우트 — 라우트를 지웠거나 옮겼다. 실패시키지 않고 정리하라고 알린다.
    staleRoutes: Object.keys(budget.routes).filter((route) => !(route in measured.routes)),
  };
}

/** 지금 빌드 + 여유(기본 10%)로 예산을 제안한다 — 큰 화면을 일부러 키운 뒤 예산을 고칠 때 쓴다. */
function suggestBudget(measured, headroom = 0.1) {
  const withHeadroom = (bytes) => Math.ceil(toKb(bytes) * (1 + headroom));
  return {
    sharedKb: withHeadroom(measured.sharedBytes),
    routes: Object.fromEntries(Object.keys(measured.routes).sort().map((route) => [route, withHeadroom(measured.routes[route])])),
  };
}

function formatBudgetTable(result) {
  const lines = [`${"라우트".padEnd(28)}${"First Load".padStart(12)}${"예산".padStart(10)}`];
  for (const row of result.rows) {
    const mark = row.over ? "  ✗ 초과" : row.defaulted ? "  (기본 예산)" : "";
    lines.push(`${row.route.padEnd(28)}${`${row.kb} kB`.padStart(12)}${`${row.budgetKb} kB`.padStart(10)}${mark}`);
  }
  return lines;
}

module.exports = { appRouteOf, measureFirstLoad, compareBundleBudget, suggestBudget, formatBudgetTable, toKb };
