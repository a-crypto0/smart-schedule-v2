// scripts/run-playwright.js
/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */

const { spawnSync } = require("node:child_process");

// Node 22 이상에서는 Node의 타입 제거(strip-types)를 끈다. 이유는 도입 커밋에 기록이 없다(A7-045) — 추정:
// Node 22.18·23.6부터 기본으로 켜져 `.ts` 파일을 Playwright의 변환기보다 먼저 Node가 읽으면 경로 별칭·일부 TS 문법이
// 깨진다. 지금 설정·스펙은 모두 `.js`라 영향이 드러나지 않는다.
// ⚠️ 이 옵션은 Node 22.6에 생겼다 — 22.0~22.5에서는 알 수 없는 옵션으로 실행이 멈출 수 있다(조건은 아직 22 이상).
function getNodeArgs() {
  const major = Number(process.versions.node.split(".")[0]);
  return major >= 22 ? ["--no-experimental-strip-types"] : [];
}

const cliPath = require.resolve("@playwright/test/cli");
const result = spawnSync(process.execPath, [...getNodeArgs(), cliPath, ...process.argv.slice(2)], {
  cwd: process.cwd(),
  env: process.env,
  shell: false,
  stdio: "inherit",
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
