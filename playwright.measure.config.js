/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright config is loaded by Node */

// 표 보기 첫 그리기 측정(설계 D7-07 · 실행 목록 E53) — 손으로 돌리는 측정이고 CI 게이트가 아니다(`npm run measure:matrix-render`).
// 개발 서버의 React는 검사 코드 때문에 몇 배 느려 운영 빌드(`next build` → `next start`)로 잰다 — 빌드는 에뮬레이터 주소를 넣어 `.next`를 덮는다.
// 에뮬레이터·브라우저 설정은 e2e(`playwright.emulator.config.js`)와 같다. 바로 앞 측정의 빌드를 다시 쓰려면 `MATRIX_SKIP_BUILD=1`(그 사이 다른 빌드를 했으면 쓰지 않는다).
const { defineConfig } = require("@playwright/test");
const path = require("node:path");
const emulator = require("./playwright.emulator.config.js");

const host = "127.0.0.1";
const port = Number(process.env.MEASURE_PORT ?? 3203);
const baseURL = `http://${host}:${port}`;
const nextCli = `"${process.execPath}" "${path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next")}"`;

module.exports = defineConfig({
  testDir: "./tests/e2e",
  testMatch: /matrix-render\.measure\.js/,
  timeout: 300_000,
  expect: { timeout: 60_000 },
  use: { baseURL, trace: "off" },
  reporter: [["list"]],
  webServer: {
    command: `${process.env.MATRIX_SKIP_BUILD === "1" ? "" : `${nextCli} build && `}${nextCli} start --hostname ${host} --port ${port}`,
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 900_000,
    env: { ...emulator.webServer.env, HOSTNAME: host, PORT: String(port) },
  },
  projects: emulator.projects,
});
