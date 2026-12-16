// tests/e2e/matrix-render.measure.js
/* eslint-env node, browser */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright tests run as CommonJS */

// 표 보기 첫 그리기 측정(설계 D7-07 · 실행 목록 E53) — 관리자가 대상자를 다 고른 근무표(시드 `scripts/seed-matrix-measure.js`)에서
// '월' → '표'를 누른 때부터 표가 그려진 화면이 나올 때(두 번의 animation frame 뒤)까지를 브라우저 시계로 잰다. 근무는 '월'에서
// 다 받은 뒤라 서버 왕복은 들지 않는다 — 표 그리기의 몫만 잰다.
// 표는 보이는 줄만 그린다(가상화 — `src/features/calendar/components/useMatrixRowWindow.ts`). 그래서 '그려졌다'는 표가 전체 줄 수(`aria-rowcount`)를
// 알리고 줄이 하나라도 그려진 때이고, 맨 아래로 넘겨 마지막 줄이 그려지는 시간(`scrollToLastRow`)도 함께 잰다 — 가상화가 줄을 빠뜨리면 여기서 실패한다.
// 판정은 축마다 첫 그리기 중앙값이 0.5초(`LIMIT_MS`)를 넘는지 — 숫자만 남긴다(CI 게이트 아님).
// `MATRIX_CPU_THROTTLE=4`처럼 주면 CPU를 그만큼 느리게 흉내 낸다(오래된 사무실 PC).
const { test, expect } = require("@playwright/test");
const { emulatorLogin } = require("./helpers");

const LIMIT_MS = 500;
const RUNS = 3;
/** 시드 규모 — 지원인력별 줄 = 인력 수, 대상자별 줄 = 대상자 수. */
const ROWS = { worker: 120, client: 150 };

/** '표'를 누른 뒤 `rows`줄짜리 표가 그려진 화면이 나올 때까지(ms) — 보이는 줄만 그리므로 줄 수는 `aria-rowcount`(머리줄 포함)로 확인한다. */
async function measureMatrixPaint(page, rows) {
  return page.evaluate(async (expectedRows) => {
    const button = [...document.querySelectorAll('[aria-label="달력 보기 방식"] button')].find((item) => item.textContent === "표");
    if (!button) throw new Error("'표' 단추를 찾지 못했습니다");
    const start = performance.now();
    button.click();
    await new Promise((resolve, reject) => {
      const deadline = start + 60_000;
      const check = () => {
        const table = document.querySelector(`table[aria-rowcount="${expectedRows + 1}"]`);
        if (table && table.querySelector("tbody tr[aria-rowindex]")) {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        } else if (performance.now() > deadline) {
          reject(new Error(`${expectedRows}줄짜리 표가 그려지지 않았습니다`));
        } else {
          requestAnimationFrame(check);
        }
      };
      check();
    });
    return performance.now() - start;
  }, rows);
}

/**
 * 표를 맨 아래로 넘긴 뒤 마지막 줄(`aria-rowindex` = 줄 수 + 1)이 그려진 화면이 나올 때까지(ms)와, 그 사이 머리칸 너비가 가장 많이 바뀐 값(px) —
 * 그린 줄이 바뀌어도 열이 옆으로 흔들리지 않아야 한다(머리칸 최소 너비 — `src/features/calendar/components/MatrixTable.tsx`).
 */
async function scrollToLastRow(page, rows) {
  return page.evaluate(async (expectedRows) => {
    const scroller = document.querySelector('[data-testid="matrix-scroll"]');
    if (!scroller) throw new Error("표 스크롤 칸을 찾지 못했습니다");
    const headWidths = () => [...scroller.querySelectorAll("thead th")].map((th) => th.getBoundingClientRect().width);
    const before = headWidths();
    const start = performance.now();
    scroller.scrollTop = scroller.scrollHeight;
    await new Promise((resolve, reject) => {
      const deadline = start + 10_000;
      const check = () => {
        if (scroller.querySelector(`tbody tr[aria-rowindex="${expectedRows + 1}"]`)) {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        } else if (performance.now() > deadline) {
          reject(new Error("맨 아래로 넘겨도 마지막 줄이 그려지지 않았습니다"));
        } else {
          requestAnimationFrame(check);
        }
      };
      check();
    });
    const elapsed = performance.now() - start;
    const widthShift = Math.max(...headWidths().map((width, index) => Math.abs(width - before[index])));
    return { elapsed, widthShift };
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
    const scrolls = [];
    for (let run = 0; run < RUNS; run += 1) {
      runs.push(await measureMatrixPaint(page, ROWS[axis]));
      const scrolled = await scrollToLastRow(page, ROWS[axis]);
      expect(scrolled.widthShift, "맨 아래로 넘기는 동안 열 너비가 바뀌었습니다(px)").toBeLessThan(1);
      scrolls.push(scrolled.elapsed);
      await backToMonth(page);
    }
    results[axis] = {
      runs: runs.map((value) => Math.round(value)),
      median: Math.round(median(runs)),
      scrollMedian: Math.round(median(scrolls)),
    };
  }

  const worst = Math.max(results.worker.median, results.client.median);
  const label = { worker: "지원인력별", client: "대상자별" };
  for (const axis of ["worker", "client"]) {
    console.log(`[matrix-render] ${label[axis]} ${ROWS[axis]}줄: ${results[axis].runs.join(" · ")} ms (중앙값 ${results[axis].median} ms) · 맨 아래로 중앙값 ${results[axis].scrollMedian} ms`);
  }
  console.log(`[matrix-render] CPU 배율 ${throttle} · 기준 ${LIMIT_MS} ms → ${worst > LIMIT_MS ? "넘었다" : "넘지 않았다"}`);
  // 측정이 돌았는지만 확인한다 — 숫자는 판정하지 않는다(PC마다 다르다).
  expect(worst).toBeGreaterThan(0);
});
