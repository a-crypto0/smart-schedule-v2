/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright config is loaded by Node */

const { defineConfig } = require("@playwright/test");
const path = require("node:path");

const host = "127.0.0.1";
const port = Number(process.env.E2E_PORT ?? 3201);
const baseURL = `http://${host}:${port}`;
const nextCli = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");

const publicFirebaseEnv = {
  NEXT_PUBLIC_FIREBASE_API_KEY: "dummy-api-key",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "dummy.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "dummy-project",
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "dummy.appspot.com",
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "1234567890",
  NEXT_PUBLIC_FIREBASE_APP_ID: "1:1234567890:web:dummy",
};

module.exports = defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  reporter: [["list"]],
  webServer: {
    command: `"${process.execPath}" "${nextCli}" dev --hostname ${host} --port ${port}`,
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { ...publicFirebaseEnv, HOSTNAME: host, PORT: String(port) },
  },
  projects: [
    { name: "mobile", use: { browserName: "chromium", viewport: { width: 390, height: 844 } } },
    { name: "tablet", use: { browserName: "chromium", viewport: { width: 768, height: 1024 } } },
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1440, height: 900 } } },
  ],
});
