// scripts/vercel-readiness.js
/* eslint-env node */

async function main() {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const readinessCore = (await import("./readiness-core.js")).default;

  const strictEnv = process.argv.includes("--strict-env");
  const root = process.cwd();
  const checks = readinessCore.evaluateReadiness({
    env: process.env,
    fileExists: (relativePath) => fs.existsSync(path.join(root, relativePath)),
    readTextFile: (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8"),
  });
  const summary = readinessCore.summarizeReadiness(checks, { strictEnv });

  console.log(`Vercel/Firebase readiness (${strictEnv ? "strict env" : "repo mode"})`);
  for (const check of checks) {
    const effectiveStatus = strictEnv && check.strictEnv && check.status === "warn" ? "fail" : check.status;
    console.log(`${effectiveStatus.toUpperCase()} ${check.id}: ${check.message}`);
  }
  console.log(`Summary: ${summary.failureCount} failure(s), ${summary.warningCount} warning(s)`);

  if (summary.failureCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
