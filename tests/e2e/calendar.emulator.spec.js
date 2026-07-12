/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright tests run as CommonJS */

// 달력 화면 e2e 안전망 (에뮬레이터 + 실제 로그인).
// UnifiedCalendar 분해(Phase 3) 중 렌더·뷰 전환·툴바 배선이 깨지지 않는지 지킨다.
// 실행: npm run test:e2e:emulator (auth+firestore 에뮬레이터 + 시드 후 구동).
const { test, expect } = require("@playwright/test");

// 값이 붙을 때까지 채운다 — Next 하이드레이션 전에 채우면 controlled input이 초기화되므로 재시도.
async function fillStable(locator, value) {
  await expect(async () => {
    await locator.fill(value);
    await expect(locator).toHaveValue(value);
  }).toPass({ timeout: 10_000 });
}

async function login(page) {
  // 첫 방문은 dev 온디맨드 컴파일과 경쟁해 청크 로드가 중단될 수 있다.
  // 한 번 더 로드해 이미 컴파일된 안정 청크로 하이드레이션을 보장한다.
  await page.goto("/login", { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await expect(page.getByRole("button", { name: "로그인" })).toBeEnabled();
  await fillStable(page.getByLabel("아이디", { exact: true }), "admin");
  await fillStable(page.getByLabel("비밀번호", { exact: true }), "test1234");
  await page.getByRole("button", { name: "로그인" }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
}

async function expectNoAppError(page) {
  await expect(page.getByText(/Application error|Unhandled Runtime Error/i)).toHaveCount(0);
}

test("관리자로 로그인하면 대시보드로 이동한다", async ({ page }) => {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard/);
  await expectNoAppError(page);
});

test("달력이 렌더되고 월/목록/표 뷰를 전환할 수 있다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });

  // 월 뷰: 요일 헤더와 뷰 토글 버튼이 보인다.
  await expect(page.getByRole("button", { name: "표", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "목록", exact: true })).toBeVisible();

  // 목록(아젠다) → 표(매트릭스) → 월 순서로 전환 — 각 전환 후 앱 셸이 깨지지 않는다.
  await page.getByRole("button", { name: "목록", exact: true }).click();
  await expectNoAppError(page);
  await page.getByRole("button", { name: "표", exact: true }).click();
  await expectNoAppError(page);
  await page.getByRole("button", { name: "월", exact: true }).click();
  await expectNoAppError(page);
});

test("달력 툴바에서 인쇄·현황 등 컨트롤이 보인다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "인쇄" })).toBeVisible();
  await expectNoAppError(page);
});
