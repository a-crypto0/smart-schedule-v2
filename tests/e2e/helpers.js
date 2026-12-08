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

module.exports = {
  CRITICAL_PATHS,
  expectNoAppShellBreakage,
  installErrorCollectors,
  maybeLogin,
};
