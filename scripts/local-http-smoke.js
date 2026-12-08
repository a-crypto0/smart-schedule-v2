// scripts/local-http-smoke.js
/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS 운영 스크립트 */

const { findSecurityHeaderProblems } = require("../security-headers");

const DEFAULT_PUBLIC_FIREBASE_ENV = {
  NEXT_PUBLIC_FIREBASE_API_KEY: "dummy-api-key",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "dummy.firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "dummy-project",
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "dummy.appspot.com",
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "1234567890",
  NEXT_PUBLIC_FIREBASE_APP_ID: "1:1234567890:web:dummy",
};

const SMOKE_PATHS = ["/login", "/signup", "/dashboard", "/calendar", "/settings", "/help"];
const MANIFEST_PATH = "/manifest.webmanifest";
// 토큰 없이 부르면 인증 전에 401 JSON을 돌려주는 API — 보안 헤더가 API 응답에도 붙는지 본다(B5-018).
const API_HEADER_PATH = "/api/clients/mine";
const HOST = "127.0.0.1";
const START_PORT = Number(process.env.SMOKE_PORT ?? process.env.PORT ?? 3101);
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? 90_000);
const REQUEST_TIMEOUT_MS = Number(process.env.SMOKE_REQUEST_TIMEOUT_MS ?? 30_000);

let childProcess;
let cleanedUp = false;

async function canConnect(port) {
  const net = await import("node:net");
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: HOST, port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function findAvailablePort(startPort) {
  for (let port = startPort; port < startPort + 100; port += 1) {
    if (!(await canConnect(port))) return port;
  }
  throw new Error(`No available port found from ${startPort} to ${startPort + 99}.`);
}

async function requestPath(port, pathname) {
  const http = await import("node:http");
  return new Promise((resolve, reject) => {
    const request = http.get({ host: HOST, port, path: pathname, timeout: REQUEST_TIMEOUT_MS }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => resolve({ statusCode: response.statusCode ?? 0, body, headers: response.headers }));
    });
    request.on("timeout", () => {
      request.destroy(new Error(`Timed out requesting ${pathname}.`));
    });
    request.on("error", reject);
  });
}

async function waitForReady(port, deadlineMs) {
  let lastError;
  while (Date.now() < deadlineMs) {
    try {
      const result = await requestPath(port, "/login");
      if (result.statusCode >= 200 && result.statusCode < 500) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw lastError ?? new Error("Next dev server did not become ready in time.");
}

/** 화면·API 응답 모두 보안 헤더(security-headers.js)를 싣는지 — 하나라도 빠지면 실패. */
function assertSecurityHeaders(pathname, result) {
  const problems = findSecurityHeaderProblems(result.headers);
  console.log(`SMOKE headers ${pathname} ${problems.length === 0 ? "ok" : problems.join(" / ")}`);
  if (problems.length > 0) {
    throw new Error(`Security header check failed for ${pathname}: ${problems.join("; ")}`);
  }
}

function cleanup() {
  if (cleanedUp) return;
  cleanedUp = true;
  if (childProcess && !childProcess.killed) {
    childProcess.kill();
  }
}

async function main() {
  const { spawn } = await import("node:child_process");
  const path = await import("node:path");
  const port = await findAvailablePort(START_PORT);
  const nextCli = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const env = { ...DEFAULT_PUBLIC_FIREBASE_ENV, ...process.env, HOSTNAME: HOST, PORT: String(port) };

  childProcess = spawn(process.execPath, [nextCli, "dev", "--hostname", HOST, "--port", String(port)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  childProcess.stdout.on("data", (chunk) => process.stdout.write(chunk));
  childProcess.stderr.on("data", (chunk) => process.stderr.write(chunk));
  childProcess.once("exit", (code) => {
    if (!cleanedUp && code !== 0) {
      console.error(`Next dev server exited early with code ${code}.`);
    }
  });

  process.once("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  process.once("SIGTERM", () => {
    cleanup();
    process.exit(143);
  });
  process.once("exit", cleanup);

  const deadlineMs = Date.now() + TIMEOUT_MS;
  await waitForReady(port, deadlineMs);

  for (const pathname of SMOKE_PATHS) {
    const result = await requestPath(port, pathname);
    const isStatusOk = result.statusCode >= 200 && result.statusCode < 400;
    const isHtmlOk = result.body.includes("<html") || result.body.includes("__next");
    console.log(`SMOKE ${pathname} ${result.statusCode}`);
    if (!isStatusOk || !isHtmlOk) {
      throw new Error(`Smoke check failed for ${pathname}: status=${result.statusCode}, html=${isHtmlOk}`);
    }
    assertSecurityHeaders(pathname, result);
  }

  // PWA 매니페스트: HTML이 아닌 JSON 응답이므로 별도 검증
  const manifest = await requestPath(port, MANIFEST_PATH);
  const isManifestOk =
    manifest.statusCode >= 200 && manifest.statusCode < 400 && manifest.body.includes('"short_name"');
  console.log(`SMOKE ${MANIFEST_PATH} ${manifest.statusCode}`);
  if (!isManifestOk) {
    throw new Error(`Smoke check failed for ${MANIFEST_PATH}: status=${manifest.statusCode}`);
  }
  assertSecurityHeaders(MANIFEST_PATH, manifest);

  const api = await requestPath(port, API_HEADER_PATH);
  console.log(`SMOKE ${API_HEADER_PATH} ${api.statusCode}`);
  if (api.statusCode !== 401) {
    throw new Error(`Smoke check failed for ${API_HEADER_PATH}: expected 401 without token, got ${api.statusCode}`);
  }
  assertSecurityHeaders(API_HEADER_PATH, api);

  cleanup();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(cleanup);
