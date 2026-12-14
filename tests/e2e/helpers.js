// tests/e2e/helpers.js
/* eslint-env node, browser */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright tests run as CommonJS */

const { expect } = require("@playwright/test");

const CRITICAL_PATHS = ["/login", "/dashboard", "/calendar", "/settings"];

function installErrorCollectors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function expectNoAppShellBreakage(page, errors) {
  await expect(page.locator("body")).toBeVisible();
  await expect(page.getByText(/Application error|Unhandled Runtime Error/i)).toHaveCount(0);
  const overflow = await page.evaluate(() => {
    const width = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    return width - window.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
}

async function maybeLogin(page) {
  const loginId = process.env.SMOKE_ADMIN_LOGIN_ID;
  const password = process.env.SMOKE_ADMIN_PASSWORD;
  if (!loginId || !password) return false;

  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("아이디").fill(loginId);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  await page.waitForURL(/\/(dashboard|change-password|login)/, { timeout: 15_000 }).catch(() => {});
  return !page.url().includes("/login");
}

// 값이 붙을 때까지 채운다 — Next 하이드레이션 전에 채우면 controlled input이 초기화되므로 재시도.
async function fillStable(locator, value) {
  await expect(async () => {
    await locator.fill(value);
    await expect(locator).toHaveValue(value);
  }).toPass({ timeout: 10_000 });
}

/** 에뮬레이터 시드 계정으로 로그인 — 비밀번호는 시드(`scripts/seed-e2e.js`·`scripts/seed-matrix-measure.js`)의 test1234. */
async function emulatorLogin(page, loginId = "admin") {
  // 첫 방문은 dev 온디맨드 컴파일과 경쟁해 청크 로드가 중단될 수 있다.
  // 한 번 더 로드해 이미 컴파일된 안정 청크로 하이드레이션을 보장한다.
  await page.goto("/login", { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await expect(page.getByRole("button", { name: "로그인" })).toBeEnabled();
  await fillStable(page.getByLabel("아이디", { exact: true }), loginId);
  await fillStable(page.getByLabel("비밀번호", { exact: true }), "test1234");
  await page.getByRole("button", { name: "로그인" }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
  // 첫 로그인 안내(FirstRunGuide)는 테스트 컨텍스트마다 새로 뜨고 렌더가 한 박자 늦을 수 있다.
  // isVisible()은 즉시 판정이라 그 순간을 놓치면 안내가 그대로 남고, 뒤이은 클릭을
  // backdrop(bg-black/40)이 가로채 관계없는 테스트가 타임아웃된다. 잠깐 기다렸다 닫는다.
  const welcomeDialog = page.getByRole("dialog", { name: "환영합니다 👋" });
  await welcomeDialog.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  if (await welcomeDialog.isVisible()) {
    await welcomeDialog.getByRole("button", { name: "닫기" }).click();
    await expect(welcomeDialog).toBeHidden();
  }
}

module.exports = {
  CRITICAL_PATHS,
  emulatorLogin,
  expectNoAppShellBreakage,
  fillStable,
  installErrorCollectors,
  maybeLogin,
};
