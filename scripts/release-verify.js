/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */

const { spawnSync } = require("node:child_process");

const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
const gitBin = process.platform === "win32" ? "git.exe" : "git";

function getArg(name, fallback) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

function run(label, command, args) {
  console.log(`\n==> ${label}`);
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env: process.env,
    shell: false,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}`);
  }
}

function main() {
  const now = new Date();
  const target = getArg("target", "").toLowerCase();
  const year = getArg("year", String(now.getUTCFullYear()));
  const month = getArg("month", String(now.getUTCMonth() + 1));

  if (!["preview", "production"].includes(target)) {
    throw new Error("Usage: node scripts/release-verify.js --target=preview|production [--year=2026 --month=6]");
  }
  if (target === "production" && process.env.SMOKE_WRITE_MODE && process.env.SMOKE_WRITE_MODE !== "read-only") {
    throw new Error("Production verification must be read-only. Unset SMOKE_WRITE_MODE or set SMOKE_WRITE_MODE=read-only.");
  }

  console.log(`Release verification target=${target} year=${year} month=${month}`);

  const steps = [
    ["lint", npmBin, ["run", "lint"]],
    ["unit tests", npmBin, ["test"]],
    ["production build", npmBin, ["run", "build"]],
    ["firestore rules tests", npmBin, ["run", "test:rules"]],
    ["high dependency audit", npmBin, ["audit", "--audit-level=high"]],
    ["diff whitespace check", gitBin, ["diff", "--check"]],
    ["strict Vercel/Firebase readiness", npmBin, ["run", "smoke:vercel-readiness:strict"]],
    ["roles migration dry run", npmBin, ["run", "migrate:roles", "--", "--dry-run"]],
    ["roles data quality", npmBin, ["run", "check:roles"]],
    ["schedule API load measurement", npmBin, ["run", "measure:schedule-api", "--", `--year=${year}`, `--month=${month}`]],
    [`remote role smoke (${target})`, npmBin, ["run", `smoke:remote:${target}`]],
    [`remote E2E (${target})`, npmBin, ["run", "test:e2e:remote"]],
    [`remote accessibility (${target})`, npmBin, ["run", "test:a11y"]],
  ];

  for (const [label, command, args] of steps) {
    run(label, command, args);
  }

  console.log(`\nRelease verification passed for ${target}.`);
}

main();
