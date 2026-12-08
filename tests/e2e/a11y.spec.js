// tests/e2e/a11y.spec.js
/* eslint-env node, browser */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright tests run as CommonJS */

const { test, expect } = require("@playwright/test");
const AxeCore = require("axe-core");
const { CRITICAL_PATHS } = require("./helpers");

for (const pathname of CRITICAL_PATHS) {
  test(`has no critical accessibility violations on ${pathname}`, async ({ page }) => {
    await page.goto(pathname, { waitUntil: "domcontentloaded" });
    await page.addScriptTag({ content: AxeCore.source });
    const results = await page.evaluate(async () => {
      return window.axe.run(document, {
        resultTypes: ["violations"],
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
      });
    });
    const critical = results.violations.filter((violation) => violation.impact === "critical");
    expect(critical).toEqual([]);
  });
}
