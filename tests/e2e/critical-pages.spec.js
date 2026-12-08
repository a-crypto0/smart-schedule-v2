// tests/e2e/critical-pages.spec.js
/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright tests run as CommonJS */

const { test } = require("@playwright/test");
const { CRITICAL_PATHS, expectNoAppShellBreakage, installErrorCollectors, maybeLogin } = require("./helpers");

for (const pathname of CRITICAL_PATHS) {
  test(`loads ${pathname} without console errors or horizontal overflow`, async ({ page }) => {
    const errors = installErrorCollectors(page);
    await page.goto(pathname, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    await expectNoAppShellBreakage(page, errors);
  });
}

test("calendar view controls and settings tabs are reachable after optional login", async ({ page }) => {
  const errors = installErrorCollectors(page);
  const loggedIn = await maybeLogin(page);
  test.skip(!loggedIn, "SMOKE_ADMIN_LOGIN_ID/PASSWORD not set or login failed; read-only authenticated UI check skipped.");

  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "목록" }).click();
  await page.getByRole("button", { name: "월" }).click();
  await expectNoAppShellBreakage(page, errors);

  // 관리 화면은 왼쪽 메뉴의 링크다(화면마다 `/settings/{화면}` 주소).
  await page.goto("/settings", { waitUntil: "domcontentloaded" });
  await page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: /지원인력·계정|대상자|반복 패턴/ }).first().click();
  await expectNoAppShellBreakage(page, errors);
});
