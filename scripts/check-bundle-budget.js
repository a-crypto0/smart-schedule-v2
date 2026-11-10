/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */
// scripts/check-bundle-budget.js
/*
 * `npm run build` 뒤에 라우트별 First Load JS가 예산(scripts/bundle-budget.json)을 넘으면 실패한다(CI static job).
 * 계산은 bundle-budget-core.js — Next 빌드 표의 First Load JS와 같은 값이다.
 *
 * 사용:
 *   npm run build && npm run check:bundle-budget
 *   node scripts/check-bundle-budget.js --suggest      # 지금 빌드 + 10%로 예산 제안(JSON) — 일부러 키운 뒤 예산을 고칠 때
 *   node scripts/check-bundle-budget.js --dist=.next --budget=scripts/bundle-budget.json
 * 넘으면: 새 정적 import(특히 Firebase·모달·패널)가 공통·앱 셸 청크로 들어갔는지 보고 `next/dynamic`으로 미룬다.
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const core = require("./bundle-budget-core.js");

function getArg(name, fallback) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function main() {
  const root = path.resolve(__dirname, "..");
  const dist = path.resolve(root, getArg("dist", ".next"));
  const budgetFile = path.resolve(root, getArg("budget", "scripts/bundle-budget.json"));
  const appManifestFile = path.join(dist, "app-build-manifest.json");
  if (!fs.existsSync(appManifestFile)) {
    throw new Error(`${appManifestFile}가 없습니다 — 먼저 npm run build를 실행하세요.`);
  }
  const measured = core.measureFirstLoad({
    appBuildManifest: readJson(appManifestFile),
    buildManifest: readJson(path.join(dist, "build-manifest.json")),
    // Next 빌드 표와 같은 gzip(level 9).
    sizeOf: (file) => zlib.gzipSync(fs.readFileSync(path.join(dist, file)), { level: 9 }).length,
  });

  if (process.argv.includes("--suggest")) {
    console.log(JSON.stringify(core.suggestBudget(measured), null, 2));
    return;
  }

  const result = core.compareBundleBudget(measured, readJson(budgetFile));
  core.formatBudgetTable(result).forEach((line) => console.log(line));
  if (result.staleRoutes.length > 0) {
    console.warn(`WARN 예산에만 있는 라우트(빌드에 없음): ${result.staleRoutes.join(", ")} — bundle-budget.json에서 정리하세요.`);
  }
  if (result.violations.length > 0) {
    console.error(`FAIL 번들 예산 초과: ${result.violations.map((row) => `${row.route} ${row.kb} kB > ${row.budgetKb} kB`).join(", ")}`);
    process.exitCode = 1;
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
