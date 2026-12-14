// tests/e2e/matrix-render.measure.js
/* eslint-env node, browser */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright tests run as CommonJS */

// 표 보기 첫 그리기 측정(설계 D7-07 · 실행 목록 E53) — 관리자가 대상자를 다 고른 근무표(시드 `scripts/seed-matrix-measure.js`)에서
// '월' → '표'를 누른 때부터 표의 마지막 줄까지 그려진 화면이 나올 때(두 번의 animation frame 뒤)까지를 브라우저 시계로 잰다. 근무는 '월'에서
// 다 받은 뒤라 서버 왕복은 들지 않는다 — 가상화(CLAUDE.md 남은 과제 2)가 줄일 수 있는 몫만 잰다.
// 판정은 축마다 반복의 중앙값이 0.5초(`LIMIT_MS`)를 넘는지 — 넘으면 남은 과제 2를 연다. 실패로 끝내지 않고 숫자만 남긴다(CI 게이트 아님).
// `MATRIX_CPU_THROTTLE=4`처럼 주면 CPU를 그만큼 느리게 흉내 낸다(오래된 사무실 PC).
const { test, expect } = require("@playwright/test");
const { emulatorLogin } = require("./helpers");

const LIMIT_MS = 500;
const RUNS = 3;
/** 시드 규모 — 지원인력별 줄 = 인력 수, 대상자별 줄 = 대상자 수. */
const ROWS = { worker: 120, client: 150 };

/** '표'를 누른 뒤 줄이 `rows`개 그려진 화면이 나올 때까지(ms). */
async function measureMatrixPaint(page, rows) {
  return page.evaluate(async (expectedRows) => {
    const button = [...document.querySelectorAll('[aria-label="달력 보기 방식"] button')].find((item) => item.textContent === "표");
    if (!button) throw new Error("'표' 단추를 찾지 못했습니다");
    const start = performance.now();
    button.click();
    await new Promise((resolve, reject) => {
      const deadline = start + 60_000;
      const check = () => {
        if (document.querySelectorAll("table tbody tr").length >= expectedRows) {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        } else if (performance.now() > deadline) {
          reject(new Error(`표 줄이 ${expectedRows}개가 되지 않았습니다`));
        } else {
          requestAnimationFrame(check);
        }
      };
      check();
    });
    return performance.now() - start;
  }, rows);
}

async function backToMonth(page) {
  await page.locator('[aria-label="달력 보기 방식"]').getByRole("button", { name: "월", exact: true }).click();
  await expect(page.locator("table tbody tr")).toHaveCount(0);
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * 고른 대상자의 이번 달 근무(`/api/schedules/by-clients` — 30명씩)를 다 받을 때까지 — 나간 요청이 다 끝나고 1.5초 동안 새 요청이 없을 때.
 * 실시간 구독이 연결을 늘 열어 두어 `networkidle`은 오지 않는다. `start` 전에 걸어야 첫 요청을 놓치지 않는다.
 */
function trackClientScheduleLoads(page) {
  const state = { pending: 0, finished: 0, changedAt: Date.now() };
  const matches = (request) => request.url().includes("/api/schedules/by-clients");
  page.on("request", (request) => { if (matches(request)) { state.pending += 1; state.changedAt = Date.now(); } });
  const settle = (request) => { if (matches(request)) { state.pending -= 1; state.finished += 1; state.changedAt = Date.now(); } };
  page.on("requestfinished", settle);
  page.on("requestfailed", settle);
  return () => expect.poll(() => state.finished > 0 && state.pending === 0 && Date.now() - state.changedAt > 1_500, {
    timeout: 180_000,
    message: "대상자 근무를 다 받지 못했습니다",
  }).toBe(true);
}

test("표 보기 첫 그리기 — 대상자 전원(설계 D7-07)", async ({ page }) => {
  const throttle = Number(process.env.MATRIX_CPU_THROTTLE ?? 1);
  if (throttle > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  }
  await emulatorLogin(page, "admin");
  await page.goto("/calendar", { waitUntil: "load" });
  await page.getByRole("button", { name: "월", exact: true }).click();
  const loaded = trackClientScheduleLoads(page);
  await page.getByRole("button", { name: "전체 대상자 표시" }).click();
  await loaded();

  const results = {};
  for (const axis of ["worker", "client"]) {
    await page.evaluate((value) => localStorage.setItem("calendarMatrixAxis", value), axis);
    const runs = [];
    for (let run = 0; run < RUNS; run += 1) {
      runs.push(await measureMatrixPaint(page, ROWS[axis]));
      await backToMonth(page);
    }
    results[axis] = { runs: runs.map((value) => Math.round(value)), median: Math.round(median(runs)) };
  }

  const worst = Math.max(results.worker.median, results.client.median);
  const label = { worker: "지원인력별", client: "대상자별" };
  for (const axis of ["worker", "client"]) {
    console.log(`[matrix-render] ${label[axis]} ${ROWS[axis]}줄: ${results[axis].runs.join(" · ")} ms (중앙값 ${results[axis].median} ms)`);
  }
  console.log(`[matrix-render] CPU 배율 ${throttle} · 기준 ${LIMIT_MS} ms → ${worst > LIMIT_MS
    ? "넘었다 — 표 가상화(CLAUDE.md 남은 과제 2)를 연다"
    : "넘지 않았다 — 가상화하지 않는다(D7-07)"}`);
  // 측정이 돌았는지만 확인한다 — 숫자는 판정하지 않는다(PC마다 다르다).
  expect(worst).toBeGreaterThan(0);
});
