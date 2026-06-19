/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright config is loaded by Node */

const { defineConfig } = require("@playwright/test");

function normalizeBaseUrl(value) {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  return value.trim().replace(/\/+$/, "");
}

const baseURL = normalizeBaseUrl(
  process.env.SMOKE_BASE_URL ?? process.env.VERCEL_PREVIEW_URL ?? process.env.NEXT_PUBLIC_APP_URL,
);

if (!baseURL) {
  throw new Error("Set SMOKE_BASE_URL, VERCEL_PREVIEW_URL, or NEXT_PUBLIC_APP_URL for remote Playwright tests.");
}

module.exports = defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  reporter: [["list"]],
  projects: [
    { name: "mobile", use: { browserName: "chromium", viewport: { width: 390, height: 844 } } },
    { name: "tablet", use: { browserName: "chromium", viewport: { width: 768, height: 1024 } } },
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1440, height: 900 } } },
  ],
});
