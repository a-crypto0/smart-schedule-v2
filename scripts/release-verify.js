/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
const gitBin = process.platform === "win32" ? "git.exe" : "git";

function getArg(name, fallback) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

function run(label, command, args, artifactFile) {
  console.log(`\n==> ${label}`);
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env: process.env,
    shell: false,
    ...(artifactFile ? { encoding: "utf8" } : { stdio: "inherit" }),
  });
  if (artifactFile) {
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    process.stdout.write(output);
    fs.writeFileSync(artifactFile, output, "utf8");
  }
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
  const runId = `${target}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const artifactDir = path.join(process.cwd(), "artifacts", "release-gates", runId);
  fs.mkdirSync(artifactDir, { recursive: true });

  const steps = [
    ["lint", npmBin, ["run", "lint"]],
    ["unit tests", npmBin, ["test"]],
    ["production build", npmBin, ["run", "build"]],
    ["firestore rules tests", npmBin, ["run", "test:rules"]],
    ["high dependency audit", npmBin, ["audit", "--audit-level=high"]],
    ["diff whitespace check", gitBin, ["diff", "--check"]],
    ["strict Vercel/Firebase readiness", npmBin, ["run", "smoke:vercel-readiness:strict"]],
    ["roles migration dry run", npmBin, ["run", "migrate:roles", "--", "--dry-run"], "roles-migration-dry-run.txt"],
    ["day activity migration dry run", npmBin, ["run", "migrate:day-activity-extended", "--", "--dry-run", "--yes"], "day-activity-migration-dry-run.txt"],
    ["type A bonus migration dry run", npmBin, ["run", "migrate:type-a-bonus-cap", "--", "--dry-run"], "type-a-bonus-migration-dry-run.txt"],
    ["midnight split migration dry run", npmBin, ["run", "migrate:midnight-split", "--", "--dry-run", "--yes"], "midnight-split-migration-dry-run.txt"],
    ["roles data quality", npmBin, ["run", "check:roles"], "roles-data-quality.txt"],
    ["schedule API load measurement", npmBin, ["run", "measure:schedule-api", "--", `--year=${year}`, `--month=${month}`]],
    [`remote role smoke (${target})`, npmBin, ["run", `smoke:remote:${target}`]],
    [`remote E2E (${target})`, npmBin, ["run", "test:e2e:remote"]],
    [`remote accessibility (${target})`, npmBin, ["run", "test:a11y"]],
  ];

  for (const [label, command, args, artifactName] of steps) {
    run(label, command, args, artifactName ? path.join(artifactDir, artifactName) : undefined);
  }

  fs.writeFileSync(path.join(artifactDir, "result.json"), JSON.stringify({
    target,
    year,
    month,
    passed: true,
    completedAt: new Date().toISOString(),
  }, null, 2));
  console.log(`\nRelease verification passed for ${target}. Artifacts: ${artifactDir}`);
}

main();
