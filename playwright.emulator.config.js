/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright config is loaded by Node */

// 에뮬레이터(auth+firestore) 대상 e2e — firebase emulators:exec 안에서 실행한다.
// 클라이언트 SDK는 NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1로 에뮬레이터에 붙고,
// 서버(admin SDK)는 FIRESTORE/AUTH_EMULATOR_HOST를 상속받아 같은 에뮬레이터에 붙는다.
const { defineConfig } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

const host = "127.0.0.1";
const port = Number(process.env.E2E_PORT ?? 3202);
const baseURL = `http://${host}:${port}`;
const nextCli = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");

// CI의 사전 설치 Chromium과 Windows 개발 PC의 Chrome/Edge를 모두 지원한다.
// 후보가 없으면 Playwright가 관리하는 기본 브라우저 경로를 사용한다.
const browserExecutable = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  "/opt/pw-browsers/chromium",
  process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
  process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
].find((candidate) => candidate && fs.existsSync(candidate));

const emulatorEnv = {
  NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "1",
  NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "demo-e2e.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.GCLOUD_PROJECT || "demo-e2e",
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "demo-e2e.appspot.com",
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "1234567890",
  NEXT_PUBLIC_FIREBASE_APP_ID: "1:1234567890:web:demo",
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099",
  NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085",
  FIREBASE_PROJECT_ID: process.env.GCLOUD_PROJECT || "demo-e2e",
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085",
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099",
};

module.exports = defineConfig({
  testDir: "./tests/e2e",
  testMatch: /calendar\.emulator\.spec\.js/,
  timeout: 45_000,
  // next dev는 처음 여는 라우트·지연 로드 화면을 그 자리에서 컴파일한다. CPU 2개인 CI 러너에서는
  // 그 첫 진입이 8초를 넘겨 테스트가 번갈아 실패했다(2026-10-28) — login()의 20초 대기와 맞춘다.
  expect: { timeout: 20_000 },
  use: { baseURL, trace: "on-first-retry" },
  reporter: [["list"]],
  webServer: {
    command: `"${process.execPath}" "${nextCli}" dev --hostname ${host} --port ${port}`,
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { ...emulatorEnv, HOSTNAME: host, PORT: String(port) },
  },
  projects: [
    {
      name: "desktop",
      use: {
        browserName: "chromium",
        viewport: { width: 1440, height: 900 },
        launchOptions: browserExecutable ? { executablePath: browserExecutable } : undefined,
      },
    },
  ],
});
