/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */

const { spawnSync } = require("node:child_process");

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
