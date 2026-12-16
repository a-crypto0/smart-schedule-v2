// tests/e2e/calendar.emulator.spec.js
/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Playwright tests run as CommonJS */

// 달력 화면 e2e 안전망 (에뮬레이터 + 실제 로그인).
// UnifiedCalendar 분해(Phase 3) 중 렌더·뷰 전환·툴바 배선이 깨지지 않는지 지킨다.
// 실행: npm run test:e2e:emulator (auth+firestore 에뮬레이터 + 시드 후 구동).
const { test, expect } = require("@playwright/test");
const { emulatorLogin: login, fillStable } = require("./helpers");
const { getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldPath, FieldValue, getFirestore } = require("firebase-admin/firestore");

// 테스트 중에 사용자 문서를 지우고 만드는 시나리오용 — emulators:exec가 넘겨준
// FIRESTORE_EMULATOR_HOST·FIREBASE_AUTH_EMULATOR_HOST로 같은 에뮬레이터에 붙는다.
function emulatorAdmin() {
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-e2e" });
  return { auth: getAuth(), db: getFirestore() };
}

// 시드(`scripts/seed-e2e.js`)가 '오늘' 날짜로 넣는 문서 — 시드에 이 날짜 문서를 더하면 여기에도 적는다.
// 시드는 실행을 시작할 때 날짜를 한 번 정하고 홈·근무표는 테스트 때의 오늘을 본다 — 실행이 자정을 넘으면 '오늘' 테스트가
// 어제 데이터를 찾지 못한다(2026-12-08 CI: 시드 23:58 UTC, 홈 테스트 셋이 00:00 뒤). 그래서 테스트마다 오늘로 맞춘다.
const SEEDED_TODAY_DOCS = [
  ["schedules", "schedule-layout-e2e"],
  ["schedules", "schedule-coachworker-own-e2e"],
  ["schedules", "schedule-coachworker-other-e2e"],
  ["schedules", "schedule-workerview-e2e"],
  ["houseCoachShifts", "coach-shift-e2e"],
  ["todos", "todo-workerview-visible-e2e"],
  ["todos", "todo-workerview-hidden-e2e"],
  ["todos", "todo-workerview-legacy-e2e"],
];

/** 브라우저와 같은 기기 시간대의 `YYYY-MM-DD` — 시드와 같은 식. */
function localDateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

async function keepSeededTodayCurrent() {
  const { db } = emulatorAdmin();
  const today = localDateKey();
  const snapshots = await db.getAll(...SEEDED_TODAY_DOCS.map(([collection, id]) => db.collection(collection).doc(id)));
  const stale = snapshots.filter((snapshot) => snapshot.exists && snapshot.get("date") !== today);
  if (stale.length === 0) return;
  const batch = db.batch();
  for (const snapshot of stale) batch.update(snapshot.ref, { date: today });
  // 서버 월 캐시는 옮기기 전 날짜를 들고 있고 직접 쓴 날짜는 게이트를 올리지 않는다 — 지워 다음 요청이 원본으로 다시 만든다.
  const caches = await db.collection("reportCaches").get();
  for (const cache of caches.docs) batch.delete(cache.ref);
  await batch.commit();
}

test.beforeEach(async () => {
  await keepSeededTodayCurrent();
});

async function expectNoAppError(page) {
  await expect(page.getByText(/Application error|Unhandled Runtime Error/i)).toHaveCount(0);
}

test("관리자로 로그인하면 대시보드로 이동한다", async ({ page }) => {
  await login(page);
  await expect(page).toHaveURL(/\/dashboard/);
  const navigation = page.getByRole("navigation", { name: "주 메뉴" });
  await expect(page.getByText("스마트 근무표", { exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: /홈/ })).toHaveAttribute("aria-current", "page");
  // 메뉴는 한 겹이다 — 관리 화면이 "운영 관리" 안이 아니라 여기 바로 나온다.
  await expect(navigation.getByRole("link", { name: "근무표", exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "대상자", exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "급여", exact: true })).toHaveAttribute("href", "/settings/payroll");
  // 2026-07-16 재구조화로 인사말 헤딩(/님의 오늘/)이 "오늘의 운영 상태" 구성으로 대체됐다.
  await expect(page.getByRole("heading", { name: "오늘의 일정" })).toBeVisible();
  await expectNoAppError(page);
});

test("데스크톱 왼쪽 메뉴를 접고 다시 펼칠 수 있다", async ({ page }) => {
  await login(page);
  const sidebar = page.locator("aside");
  await expect(sidebar).toBeVisible();
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeGreaterThan(200);

  await page.getByRole("button", { name: "왼쪽 메뉴 접기" }).click();
  await expect(page.getByRole("button", { name: "왼쪽 메뉴 펼치기" })).toBeVisible();
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 999).toBeLessThan(100);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("smart-schedule:sidebar-collapsed"))).toBe("true");

  await page.getByRole("button", { name: "왼쪽 메뉴 펼치기" }).click();
  await expect.poll(async () => (await sidebar.boundingBox())?.width ?? 0).toBeGreaterThan(200);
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

test("근무표 상단에서 이달 채우기·인쇄·현황이 목적별로 보인다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "현황" })).toBeVisible();

  // 인쇄는 누르면 마지막 형식으로 바로, ▾에서 형식을 고른다.
  await expect(page.getByRole("button", { name: "인쇄 · 현재 달력 인쇄" })).toBeVisible();
  await page.getByRole("button", { name: "인쇄 형식 고르기" }).click();
  await expect(page.getByRole("menuitem", { name: /현재 달력 인쇄/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /엑셀식 근무표 인쇄/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // 여러 건을 만드는 다섯 가지는 "이달 채우기" 한 곳에.
  await page.getByRole("button", { name: "이달 채우기" }).click();
  await expect(page.getByRole("menuitem", { name: /지난달 복사/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /자동 생성/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // 고른 대상자 중 이달 근무가 없는 대상자가 있으면 달력 위에 채우기 버튼을 낸다.
  await page.getByRole("button", { name: "전체 대상자 표시" }).click();
  await expect(page.getByText(/근무가 아직 없습니다/)).toBeVisible();
  await expect(page.getByRole("button", { name: "지난달에서 복사" })).toBeVisible();

  // 끌기 모드는 메뉴 속 스위치가 아니라 늘 보이는 토글이다.
  await expect(page.getByRole("button", { name: "옮기기" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "복사", exact: true }).click();
  await expect(page.getByRole("button", { name: "복사", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expectNoAppError(page);
});

test("홈 바로 가기 ‘근무 추가’는 입력 창이 열린 근무표로 간다", async ({ page }) => {
  await login(page, "staff");
  await page.getByRole("navigation", { name: "바로 가기" }).getByRole("link", { name: /근무 추가/ }).click();
  await expect(page).toHaveURL(/\/calendar/);
  await expect(page.getByLabel("지원인력", { exact: true })).toBeVisible();
  // 연 뒤에는 주소에서 open을 지운다 — 새로고침해도 다시 열리지 않는다.
  await expect(page).not.toHaveURL(/open=add/);
  await expectNoAppError(page);
});

test("현황 패널과 모바일 화면에서도 달력 7열과 근무 카드가 셀 안에 맞는다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "전체 대상자 표시" }).click();
  await expect(page.locator('button[title*="10:00-18:00"]')).toBeVisible();

  await page.getByRole("button", { name: "현황" }).click();
  const desktopMetrics = await page.evaluate(() => {
    const printable = document.querySelector("#calendar-printable");
    const grid = document.querySelector(".calendar-grid");
    const card = document.querySelector(".calendar-schedule-card");
    const cell = card?.closest(".calendar-cell");
    if (!printable || !grid || !card || !cell) return null;
    const printableRect = printable.getBoundingClientRect();
    const gridRect = grid.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    return {
      gridFits: gridRect.right <= printableRect.right + 1,
      cardFits: cardRect.right <= cellRect.right + 1,
      columnCount: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
    };
  });
  expect(desktopMetrics).toEqual({ gridFits: true, cardFits: true, columnCount: 7 });

  await page.getByRole("button", { name: "현황 패널 닫기" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMetrics = await page.evaluate(() => {
    const headers = [...document.querySelectorAll(".calendar-header-row > div")];
    const cells = [...document.querySelectorAll(".calendar-cell")].slice(0, 7);
    const card = document.querySelector(".calendar-schedule-card");
    const cell = card?.closest(".calendar-cell");
    if (headers.length !== 7 || cells.length !== 7 || !card || !cell) return null;
    const headerWidths = headers.map((node) => node.getBoundingClientRect().width);
    const cellWidths = cells.map((node) => node.getBoundingClientRect().width);
    const cardRect = card.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    return {
      aligned: headerWidths.every((width, index) => Math.abs(width - cellWidths[index]) < 1),
      cardFits: cardRect.right <= cellRect.right + 1,
      columnCount: getComputedStyle(document.querySelector(".calendar-grid")).gridTemplateColumns.split(" ").length,
    };
  });
  expect(mobileMetrics).toEqual({ aligned: true, cardFits: true, columnCount: 7 });
});

test("사회복지사의 전체 선택은 담당 대상자만 선택한다", async ({ page }) => {
  await login(page, "staff");
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "담당 대상자 전체 표시" }).click();
  const clientFilterButton = page.getByRole("button", { name: "담당 대상자", exact: true }).first();
  await expect(clientFilterButton).toBeVisible();

  await clientFilterButton.click();
  const dropdown = page.getByLabel("대상자 검색").locator("../..");
  await expect(dropdown.locator('input[type="checkbox"]:checked')).toHaveCount(1);
  // 사회복지사의 대상자 구독이 담당 ∪ 팀으로 좁혀진 뒤로는 미담당 대상자가 목록에 아예 오르지 않는다
  // (예전에는 목록에 보이되 선택만 안 되는 구조였다).
  await expect(dropdown.getByText("미담당 대상자", { exact: true })).toHaveCount(0);
});

// 회귀 방지: 검증 조회에 대상자 스코프가 없으면 firestore.rules가 쿼리 전체를 거부해
// (범위 안에 담당 밖 근무 schedule-layout-e2e가 있다) 사회복지사는 저장 자체가 막힌다.
// 증상이 "중복 검사를 위한 근무 데이터를 불러오지 못했습니다"로 위장되므로 저장 성공까지 확인한다.
// 사회복지사의 저장 전 판정은 서버 사전 판정(POST /api/schedules/check, 3-4 3-b)이다 — 실제 서버·rules에서 통과해야 저장이 나간다.
test("사회복지사도 담당 대상자의 근무를 저장할 수 있다", async ({ page }) => {
  await login(page, "staff");
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "월", exact: true }).click();
  await page.getByRole("button", { name: "담당 대상자 전체 표시" }).click();

  await page.getByRole("button", { name: "근무 추가" }).first().click();
  await page.getByLabel("대상자", { exact: true }).selectOption("client-staff-e2e");
  await page.getByLabel("지원인력", { exact: true }).selectOption("worker-e2e");
  await page.getByLabel("시작", { exact: true }).fill("13:00");
  await page.getByLabel("종료", { exact: true }).fill("15:00");
  const checked = page.waitForResponse((response) => response.url().endsWith("/api/schedules/check")
    && response.request().method() === "POST");
  await page.getByRole("button", { name: "저장", exact: true }).click();

  const check = await checked;
  expect(check.status()).toBe(200);
  expect(await check.json()).toMatchObject({ ok: true, items: [{ hasWarning: false }] });
  await expect(page.getByText("중복 검사를 위한 근무 데이터를 불러오지 못했습니다.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await expect(page.locator('button[title*="13:00-15:00"]')).toBeVisible();
  await expectNoAppError(page);
});

test("관리 › 대상자를 열면 대상자 목록(지연 로드)이 렌더된다", async ({ page }) => {
  await login(page);
  // 주소 없는 /settings는 역할의 첫 화면(관리자: 관리 개요) 주소로 바뀐다.
  await page.goto("/settings", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/settings\/overview/);
  // 왼쪽 메뉴의 대상자 → 화면마다 주소가 있다 → 지연 로드된 ClientList가 헤더·시드 대상자를 렌더한다.
  await page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "대상자", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/clients/);
  // 지연 로드된 ClientList의 헤더가 뜨면 로드 성공.
  await expect(page.getByText("대상자 관리")).toBeVisible();
  await expect(page.getByPlaceholder("대상자 이름을 입력하세요")).toBeVisible();
  await expectNoAppError(page);
});

test("근무를 추가하면 달력에 나타나고 삭제할 수 있다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "월", exact: true }).click();
  // 대상자 미선택 시 관리자 달력은 근무를 숨기므로 전체 대상자를 표시한다.
  await page.getByRole("button", { name: "전체 대상자 표시" }).click();

  // 근무 추가 모달 — 대상자는 프리셋(1명), 지원인력·시간 입력 후 저장.
  await page.getByRole("button", { name: "근무 추가" }).first().click();
  await page.getByLabel("대상자", { exact: true }).selectOption("client-e2e");
  await page.getByLabel("지원인력", { exact: true }).selectOption("worker-e2e");
  await page.getByLabel("시작", { exact: true }).fill("09:00");
  await page.getByLabel("종료", { exact: true }).fill("12:00");
  await page.getByRole("button", { name: "저장", exact: true }).click();

  // 저장 성공: 모달이 닫히고 근무 카드가 달력에 나타난다(카드 title로 식별).
  await expect(page.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  const card = page.locator('button[title*="09:00-12:00"]');
  await expect(card).toBeVisible();
  await expectNoAppError(page);

  // 삭제(네이티브 confirm 수락) → 카드가 사라진다.
  page.on("dialog", (d) => d.accept());
  await card.click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page.locator('button[title*="09:00-12:00"]')).toHaveCount(0);
  await expectNoAppError(page);
});

// 창 접근성(useModalDialog) — 실제 브라우저의 Tab 이동·화면 크기로 감춘 칸(checkVisibility)·스크롤 막대까지. jsdom은 Tab 이동을 흉내 내지 않는다.
test("근무 창은 열면 포커스가 창으로 가고, Tab이 창 밖으로 새지 않고, 닫으면 연 단추로 돌아온다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  const opener = page.getByRole("button", { name: "근무 추가" }).first();
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "근무 추가" });
  await expect(dialog).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");

  const focusInsideDialog = () => page.evaluate(() => {
    const open = document.querySelector('[role="dialog"][aria-modal="true"]');
    return Boolean(open && open.contains(document.activeElement) && document.activeElement !== open);
  });
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    expect(await focusInsideDialog(), `Tab ${step + 1}번째`).toBe(true);
  }
  for (let step = 0; step < 10; step += 1) {
    await page.keyboard.press("Shift+Tab");
    expect(await focusInsideDialog(), `Shift+Tab ${step + 1}번째`).toBe(true);
  }

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  await expectNoAppError(page);
});

// 입력 중 닫기 확인(useDiscardConfirm, A6-046) — 실제 브라우저의 입력 이벤트·바탕 누름·네이티브 확인 창까지.
test("근무 창에 입력한 뒤 Esc·바탕으로 닫으려 하면 먼저 묻고, '취소'면 입력이 남는다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  const asked = [];
  let accept = false;
  page.on("dialog", (d) => {
    asked.push(d.message());
    void (accept ? d.accept() : d.dismiss());
  });
  const opener = page.getByRole("button", { name: "근무 추가" }).first();
  const dialog = page.getByRole("dialog", { name: "근무 추가" });

  // 입력하지 않았으면 묻지 않고 닫는다.
  await opener.click();
  await expect(dialog).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(asked).toEqual([]);

  await opener.click();
  await page.getByLabel("메모", { exact: true }).fill("입력 확인");
  await page.keyboard.press("Escape");
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toBe("입력한 내용이 저장되지 않았습니다. 닫을까요?");
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("메모", { exact: true })).toHaveValue("입력 확인");

  // 바탕(창 바깥 왼쪽 위)을 누르면 다시 묻고, '확인'이면 닫는다.
  accept = true;
  await page.mouse.click(5, 5);
  await expect.poll(() => asked.length).toBe(2);
  await expect(dialog).toHaveCount(0);
  await expectNoAppError(page);
});

// 끌기(옮기기) — 실제 브라우저의 마우스 센서(8px 움직여야 시작)·칸 판정·저장까지. 끄는 동안 다시 그리는 양을 줄이면서
// (U04 — 센서 설정 상수·칸의 놓기 상태 분리·카드 memo) 끌기 자체가 깨지지 않는지 지킨다.
test("근무 카드를 옆 날짜로 끌어 놓으면 그 날로 옮겨진다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "월", exact: true }).click();
  await page.getByRole("button", { name: "전체 대상자 표시" }).click();

  // 다른 테스트가 오늘 `인력`에게 넣는 시간(07:30–08:30·09–12·13–15·19–21)과 겹치지 않게 05–06시.
  await page.getByRole("button", { name: "근무 추가" }).first().click();
  await page.getByLabel("대상자", { exact: true }).selectOption("client-e2e");
  await page.getByLabel("지원인력", { exact: true }).selectOption("worker-e2e");
  await page.getByLabel("시작", { exact: true }).fill("05:00");
  await page.getByLabel("종료", { exact: true }).fill("06:00");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  const cards = page.locator('button[title*="05:00-06:00"]');
  await expect(cards).toHaveCount(1);

  // 오늘 칸 → 같은 달의 옆 날(1일이면 다음 날, 아니면 전날).
  const cells = page.locator(".calendar-cell");
  const todayIndex = await cells.evaluateAll((nodes) => nodes.findIndex((node) => node.classList.contains("is-today")));
  expect(todayIndex).toBeGreaterThanOrEqual(0);
  const isFirstDay = (await cells.nth(todayIndex).locator("span").first().textContent())?.trim() === "1";
  const targetIndex = isFirstDay ? todayIndex + 1 : todayIndex - 1;
  await expect(cells.nth(todayIndex).locator('button[title*="05:00-06:00"]')).toHaveCount(1);

  const from = await cards.boundingBox();
  const to = await cells.nth(targetIndex).boundingBox();
  if (!from || !to) throw new Error("카드나 칸의 위치를 읽지 못했습니다");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 16, from.y + from.height / 2, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();

  await expect(page.getByText("이동됐습니다.")).toBeVisible();
  await expect(cells.nth(targetIndex).locator('button[title*="05:00-06:00"]')).toHaveCount(1);
  await expect(cells.nth(todayIndex).locator('button[title*="05:00-06:00"]')).toHaveCount(0);
  await expectNoAppError(page);

  // 정리 — 옮긴 근무를 지운다.
  page.on("dialog", (d) => d.accept());
  await cells.nth(targetIndex).locator('button[title*="05:00-06:00"]').click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page.locator('button[title*="05:00-06:00"]')).toHaveCount(0);
});

// 2인 동시 지원(예외): 체크 없이는 같은 대상자·같은 시간 두 번째 근무가 막히고, 체크하면 먼저 있던
// 근무에도 표시를 함께 붙여 한 번에 저장한다. 짝 하나를 지우면 남은 쪽이 "짝 없음"(2인?)이 된다.
test("2인 동시 지원은 체크해야 겹쳐 저장되고 두 근무 모두 표시된다", async ({ page }) => {
  await login(page);
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "월", exact: true }).click();
  await page.getByRole("button", { name: "전체 대상자 표시" }).click();

  // 같은 날 다른 테스트가 `인력`에게 넣는 근무(09–12·13–15)와 겹치지 않는 시간이어야 한다 —
  // 겹치면 인력 축 검사(2인 지원이어도 그대로)에 걸린다.
  const addShift = async (workerId) => {
    await page.getByRole("button", { name: "근무 추가" }).first().click();
    await page.getByLabel("대상자", { exact: true }).selectOption("client-pair-e2e");
    await page.getByLabel("지원인력", { exact: true }).selectOption(workerId);
    await page.getByLabel("시작", { exact: true }).fill("19:00");
    await page.getByLabel("종료", { exact: true }).fill("21:00");
  };

  await addShift("worker-e2e");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  // 저장 중에는 단추 이름이 "저장 중..."이라 "저장" 단추 0개로는 끝났는지 알 수 없다 — 카드로 확인한다.
  await expect(page.locator('button[title*="두명지원대상자"][title*="19:00-21:00"]')).toHaveCount(1);

  // 체크 없이 같은 시간에 두 번째 인력 → 막히고, 예외가 있다는 것을 알려 준다.
  await addShift("worker2-e2e");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "2인 동시 지원" })).toBeVisible();

  // 체크하면 경고와 짝이 보이고, 저장하면 두 근무 모두 2인으로 표시된다.
  await page.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }).check();
  const warning = page.getByRole("status").filter({ hasText: "지원인력 2명이 함께 배정됩니다" });
  await expect(warning).toContainText("함께 지원: 인력 19:00~21:00");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  const paired = page.locator('button[title*="두명지원대상자"][title*="2인 동시 지원(예외)"]');
  await expect(paired).toHaveCount(2);
  await expectNoAppError(page);

  // 짝 하나를 지우면 남은 근무가 "짝 없음"으로 바뀐다. 남은 것도 지워 정리한다.
  page.on("dialog", (d) => d.accept());
  await paired.first().click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  const alone = page.locator('button[title*="두명지원대상자"][title*="함께 지원하는 근무 없음"]');
  await expect(alone).toHaveCount(1);
  await expect(alone.getByText("2인?")).toBeVisible();
  await alone.click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page.locator('button[title*="두명지원대상자"]')).toHaveCount(0);
});

// 모바일에서 상단 크롬이 다시 부풀지 않게 막는 선. 예전에는 명령 툴바가 3줄로 접히고
// 그 아래 필터 토글·내 담당 칩·팀 칩·범례가 각각 한 줄씩 쌓여 844px 화면의 절반 가까이를
// 먹었다 — 정작 일정은 두세 건만 보였다. 지금은 한 줄(연월·오늘·보기 방식·더보기)이고
// 근무 추가·현황·일괄 작업은 "더보기" 안에 있다.
test("모바일 달력은 상단이 한 줄이고 일정 영역이 화면 대부분을 쓴다", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "더보기" })).toBeVisible();

  const layout = await page.evaluate(() => {
    const list = document.querySelector(".calendar-root")?.lastElementChild;
    return {
      listTop: Math.round(list?.getBoundingClientRect().top ?? -1),
      listHeight: Math.round(list?.getBoundingClientRect().height ?? 0),
      pageOverflowX: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      pageOverflowY: document.documentElement.scrollHeight - window.innerHeight,
    };
  });
  // 앱셸 헤더(64) + 명령 한 줄(57) + 필터 토글 줄(41) = 162. 명령 줄이 두 줄로 접히거나
  // 칩·범례 줄이 되살아나면 한 줄당 40px 이상 늘어 이 값을 넘는다.
  expect(layout.listTop).toBeGreaterThan(0);
  expect(layout.listTop).toBeLessThanOrEqual(175);
  // 일정이 화면의 3분의 2 이상을 쓴다 — 이게 이 화면의 목적이다.
  expect(layout.listHeight).toBeGreaterThan(560);
  // 명령 줄은 자기 안에서만 가로 스크롤한다 — 페이지가 옆으로 밀리면 안 된다.
  expect(layout.pageOverflowX).toBeLessThanOrEqual(2);
  // 세로로도 밀리면 안 된다. 밀리면 스크롤할 때 명령 줄이 sticky 앱셸 헤더 뒤로 숨는다
  // (예전에 main의 min-h-screen이 헤더 높이를 안 빼서 정확히 64px씩 밀렸다).
  expect(layout.pageOverflowY).toBeLessThanOrEqual(2);

  // 근무 추가는 툴바가 아니라 더보기 안에 있고, 일괄 작업은 모바일에서 감춘다.
  await expect(page.getByRole("button", { name: "근무 추가" })).toBeHidden();
  await page.getByRole("button", { name: "더보기" }).click();
  await expect(page.getByRole("menuitem", { name: "근무 추가" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "현황" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "이달 삭제" })).toBeHidden();
  await expectNoAppError(page);
});

test("사용 설명서에서 따라 하기를 시작하면 단계 창이 근무표까지 따라온다", async ({ page }) => {
  await login(page, "staff");
  await page.getByRole("link", { name: "사용 설명서 · 연습" }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole("heading", { name: "사용 설명서" })).toBeVisible();
  // 사회복지사는 연습장(시나리오) 연습까지 본다.
  await expect(page.getByRole("heading", { name: "근무 넣기 연습 (복사본에서)" })).toBeVisible();

  await page.locator("#lesson-practice-add").getByRole("button", { name: "따라 하기 시작" }).click();
  await page.waitForURL(/\/calendar/);
  const coach = page.getByRole("region", { name: "따라 하기: 근무 넣기 연습 (복사본에서)" });
  await expect(coach).toBeVisible();
  await coach.getByRole("checkbox", { name: "1단계 했어요" }).check();
  await expect(coach.getByText("따라 하기 · 1/8단계")).toBeVisible();

  // 다른 화면으로 가도, 새로 고쳐도 이어진다.
  await page.reload({ waitUntil: "load" });
  await expect(coach.getByText("따라 하기 · 1/8단계")).toBeVisible();
  await coach.getByRole("button", { name: "그만하기" }).click();
  await expect(coach).toBeHidden();
  await expectNoAppError(page);
});

// ── 보안 헤더(B5-018) ─────────────────────────────────────────────────────────
// CSP는 보고 전용이라 막지 않는다 — 대신 실제 로그인·근무표·관리·설명서 흐름에서 위반이 0인지 본다.
// 위반이 생기면 앱이 정책에 없는 것을 불러온다는 뜻이다: security-headers.js 목록을 고친다(나중에 강제할 때 깨지지 않게).

/** 이 문서에서 일어난 CSP 위반(보고 전용 포함). 화면을 옮기면 새로 센다. */
async function cspViolations(page) {
  return page.evaluate(() => window.__cspViolations ?? []);
}

test("보안 헤더가 붙고, 보고 전용 CSP는 로그인·근무표·관리·설명서에서 위반을 내지 않는다", async ({ page }) => {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations.push(`${event.disposition} ${event.effectiveDirective} ${event.blockedURI}`);
    });
  });

  const loginResponse = await page.goto("/login", { waitUntil: "load" });
  const headers = loginResponse.headers();
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["content-security-policy-report-only"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toBeUndefined();
  expect(await cspViolations(page)).toEqual([]);

  // 로그인(Auth 에뮬레이터) → 홈(Firestore 구독)
  await login(page);
  await expect(page.getByRole("heading", { name: "오늘의 일정" })).toBeVisible();
  expect(await cspViolations(page)).toEqual([]);

  // 근무표 — Firestore 요청이 나간 뒤에 센다(연결 주소 검사는 요청 전에 일어난다).
  const firestoreRequest = page.waitForRequest((request) => request.url().includes(":8085/"), { timeout: 15_000 });
  await page.goto("/calendar", { waitUntil: "load" });
  await firestoreRequest;
  await expect(page.getByRole("button", { name: "표", exact: true })).toBeVisible();
  expect(await cspViolations(page)).toEqual([]);

  await page.goto("/settings/clients", { waitUntil: "load" });
  await expect(page.getByText("대상자 관리")).toBeVisible();
  expect(await cspViolations(page)).toEqual([]);

  await page.goto("/help", { waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "사용 설명서" })).toBeVisible();
  expect(await cspViolations(page)).toEqual([]);
  await expectNoAppError(page);
});

// ── 막다른 화면(2-4): 역할 조합마다 쓸 수 있는 화면이나 분명한 안내에 닿는다 ─────────────
// 계정은 scripts/seed-e2e.js가 만든다 — coach(주거코치 전용), coachworker(주거코치+지원인력),
// relogin(사용자 문서 없음).

/** 현황을 열 때 이월 요청이 나가는지 — 나가면 주거코치·지원인력은 403과 오류 토스트를 본다(A3-003). */
async function openSummaryCatchingUsageRequest(page) {
  const usage = page.waitForRequest((request) => request.url().includes("/api/reports/monthly-usage"), { timeout: 5_000 })
    .then(() => "requested", () => "none");
  await page.getByRole("button", { name: "현황", exact: true }).click();
  return usage;
}

test("주거코치+지원인력 겸직의 홈은 로딩에서 끝나고 본인 근무만 보인다", async ({ page }) => {
  // 담당 대상자에 다른 지원인력의 근무가 있다 — 근무 구독에 workerId 조건이 없으면 rules가 쿼리 전체를
  // 거부해 홈이 스켈레톤에서 끝나지 않았다(A6-004).
  await login(page, "coachworker");
  await expect(page.getByRole("heading", { name: "오늘의 일정" })).toBeVisible();
  await expect(page.getByText("겸직코치 · 06:00~07:00")).toBeVisible();
  await expect(page.getByText("인력 · 07:30~08:30")).toHaveCount(0);
  await expect(page.getByText("일부 정보를 불러오지 못했습니다", { exact: false })).toHaveCount(0);
  await expectNoAppError(page);
});

test("주거코치 홈은 대상자 배정 요청 대신 오늘 내 주거코치 근무를 보인다", async ({ page }) => {
  await login(page, "coach");
  await expect(page.getByRole("heading", { name: "오늘 내 주거코치 근무" })).toBeVisible();
  await expect(page.getByText("09:00 ~ 18:00")).toBeVisible();
  await expect(page.getByText(/대상자 배정을 요청/)).toHaveCount(0);
  await expect(page.getByText("오늘 예정된 일정이 없습니다")).toHaveCount(0);
  await expectNoAppError(page);
});

// 주거코치 전용은 대상자 배정 현황(이월을 뺀 안내), 겸직은 지원인력 본인 요약을 본다 — 어느 쪽도 이월을 묻지 않는다.
for (const [loginId, summaryText] of [["coach", /실제 잔여는 이보다 클 수 있습니다/], ["coachworker", /내 근무 현황/]]) {
  test(`${loginId} — 근무표 현황을 열어도 이월 요청(403)이 나가지 않는다`, async ({ page }) => {
    await login(page, loginId);
    await page.goto("/calendar", { waitUntil: "domcontentloaded" });
    expect(await openSummaryCatchingUsageRequest(page)).toBe("none");
    await expect(page.getByText(summaryText)).toBeVisible();
    await expect(page.getByText(/지난 근무를 불러오지 못해/)).toHaveCount(0);
    await expectNoAppError(page);
  });
}

test("주거코치+지원인력 겸직의 현황은 지원인력 본인 요약만 보인다 — 대상자 배정·이월·남의 근무 없이", async ({ page }) => {
  // 겸직은 대상자 한도·바우처를 읽지 못해(B5-011, 주거코치는 대상자 숫자를 받지 않는다) 대상자 배정 표가 '—'뿐이었다.
  // 업무 결정(2026-11-10): 겸직은 지원인력 전용과 같은 본인 요약만 본다. 근무표는 고른 대상자 축이지만 요약은
  // 본인 월 근무를 따로 받으므로, 대상자를 고르기 전에도 본인 근무가 집계되고 담당 대상자의 남의 근무는 세지 않는다.
  await login(page, "coachworker");
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "현황", exact: true }).click();
  await expect(page.getByRole("heading", { name: /내 근무 현황/ })).toBeVisible();
  // 본인 06:00~07:00 1건만 — 같은 대상자의 다른 지원인력 근무(07:30~08:30)가 섞이면 2건이 된다.
  await expect(page.getByText("총 1건", { exact: true })).toBeVisible();

  // 대상자를 골라 근무표에 남의 근무가 올라와도 요약은 그대로다.
  await page.getByRole("button", { name: "전체 대상자 표시" }).click();
  await expect(page.locator('button[title*="07:30-08:30"]')).toBeVisible();
  await expect(page.getByText("총 1건", { exact: true })).toBeVisible();
  await expect(page.getByText("총 2건", { exact: true })).toHaveCount(0);

  // 대상자 배정 표·이월은 없다.
  await expect(page.getByRole("columnheader", { name: "잔여" })).toHaveCount(0);
  await expect(page.getByText(/이월 \d+(\.\d+)?h 포함/)).toHaveCount(0);
  await expect(page.getByText("일부 정보를 불러오지 못했습니다", { exact: false })).toHaveCount(0);
  await expectNoAppError(page);
});

// B5-011·B5-013 — 지원인력은 대상자 문서를 직접 읽지 않고(요약 `/api/clients/mine`), 할 일은 '담당 지원인력에게도
// 보이기'를 체크한 것만 본다. 담당 대상자 조회가 rules에 거부되면 홈이 '일부 정보를 불러오지 못했습니다'를 띄운다.
test("지원인력 홈·근무표 — 대상자는 요약으로, 할 일은 공개한 것만 보인다", async ({ page }) => {
  const summary = page.waitForResponse((response) => response.url().includes("/api/clients/mine"));
  await login(page, "workerview");
  const body = await (await summary).text();
  expect(body).toContain("열람담당대상자");
  // 등급·데이케어 가산·한도 값은 응답에 없다(서비스 이름만).
  expect(body).not.toContain("2등급");
  expect(body).not.toContain("longTermCareDaycareBonus");
  expect(body).not.toContain("80");

  await expect(page.getByRole("heading", { name: "오늘의 일정" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "담당 대상자" })).toBeVisible();
  await expect(page.getByText("열람담당대상자", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("서비스 미등록")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "오늘의 할 일" })).toBeVisible();
  await expect(page.getByText("지원인력 공개 할 일")).toBeVisible();
  await expect(page.getByText("사회복지사 전용 메모")).toHaveCount(0);
  await expect(page.getByText("공개 범위 없는 예전 할 일")).toHaveCount(0);
  await expect(page.getByText("일부 정보를 불러오지 못했습니다", { exact: false })).toHaveCount(0);

  // 근무표(지원인력은 목록 보기로 연다) — 본인 근무와 공개한 할 일만, 구독 오류 안내 없이.
  await page.goto("/calendar", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("지원인력 공개 할 일")).toBeVisible();
  await expect(page.getByText("사회복지사 전용 메모")).toHaveCount(0);
  await expect(page.getByText("공개 범위 없는 예전 할 일")).toHaveCount(0);
  await expect(page.getByText(/데이터를 실시간으로 불러오지 못했습니다/)).toHaveCount(0);
  await expectNoAppError(page);
});

test("사용자 문서를 못 읽어도 막다른 화면이 없다 — 이유 안내, 같은 계정 재로그인, 다시 시도, 로그아웃", async ({ page }) => {
  const { auth, db } = emulatorAdmin();
  const profile = db.collection("users").doc((await auth.getUserByEmail("relogin@center.local")).uid);
  const profileData = {
    loginId: "relogin", name: "재로그인", role: "worker", roles: ["worker"],
    email: "relogin@center.local", isActive: true, createdAt: new Date().toISOString(),
  };
  await profile.delete();

  // ① 비밀번호는 맞지만 사용자 문서가 없다 — 로그인 화면에 머물며 이유를 보인다(왕복 없음).
  await page.goto("/login", { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await fillStable(page.getByLabel("아이디", { exact: true }), "relogin");
  await fillStable(page.getByLabel("비밀번호", { exact: true }), "test1234");
  await page.getByRole("button", { name: "로그인" }).click();
  // (Next의 경로 안내 영역도 role=alert라 문구로 고른다.)
  await expect(page.getByRole("alert").filter({ hasText: "계정 정보를 찾을 수 없습니다" })).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  // ② 문서가 생긴 뒤 **같은 계정**으로 다시 로그인한다. 세션이 살아 있는 같은 uid라 Firebase가
  //    onAuthStateChanged를 다시 부르지 않는다 — 예전에는 여기서 /login ↔ /dashboard를 오갔다(A4-001).
  await profile.set(profileData);
  await page.getByRole("button", { name: "로그인" }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "오늘의 일정" })).toBeVisible();

  // ③ 세션이 살아 있는 채 문서를 못 읽으면 로그인 화면으로 보내지 않고 이유와 '다시 시도'를 준다.
  await profile.delete();
  await page.reload({ waitUntil: "load" });
  await expect(page.getByRole("alert").filter({ hasText: "계정 정보를 찾을 수 없습니다" })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard/);
  await profile.set(profileData);
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.getByRole("heading", { name: "오늘의 일정" })).toBeVisible();

  // ④ '로그아웃하고 다시 로그인'은 로그인 화면으로 간다.
  await profile.delete();
  await page.reload({ waitUntil: "load" });
  await page.getByRole("button", { name: "로그아웃하고 다시 로그인" }).click();
  await page.waitForURL(/\/login/);
  await expect(page.getByRole("button", { name: "로그인" })).toBeVisible();
});

/**
 * 첫 그림 기록 — 문서가 만들어질 때마다(새로 고침 포함) 앱 틀 뼈대(aria-hidden인 왼쪽 메뉴 자리)와 앱 틀 없는 가운데 준비 표시가
 * 한 번이라도 **보였는지** sessionStorage에 남긴다. 파서가 서버 HTML을 넣는 순간부터 MutationObserver로 본다.
 */
async function recordFirstPaint(page) {
  await page.addInitScript(() => {
    const key = "e2e-first-paint";
    const seen = JSON.parse(sessionStorage.getItem(key) || "{}");
    const shown = (element) => Boolean(element && element.checkVisibility());
    const check = () => {
      let changed = false;
      if (!seen.skeleton && shown(document.querySelector("aside[aria-hidden]"))) changed = seen.skeleton = true;
      const preparing = [...document.querySelectorAll('[role="status"]')]
        .some((element) => shown(element) && !element.closest("main") && element.textContent.includes("업무 공간을 준비하고 있습니다"));
      if (!seen.neutral && preparing) changed = seen.neutral = true;
      if (changed) sessionStorage.setItem(key, JSON.stringify(seen));
    };
    new MutationObserver(check).observe(document, { childList: true, subtree: true, attributes: true });
  });
}

const firstPaint = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("e2e-first-paint") || "{}"));

// 사용자 결정 2026-11-24 — 로그인 상태를 모르는 동안의 첫 그림은 세션 표시(lib/session-hint)로 고른다.
test("로그아웃한 브라우저가 (main) 주소를 열면 앱 틀 뼈대 없이 가운데 준비 표시 뒤 로그인 화면으로 간다", async ({ page }) => {
  await recordFirstPaint(page);
  await page.goto("/dashboard");
  await page.waitForURL(/\/login/, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "로그인" })).toBeVisible();
  const seen = await firstPaint(page);
  expect(seen.skeleton ?? false).toBe(false);
  expect(seen.neutral).toBe(true);
});

test("로그인한 브라우저는 새로 고침 때 첫 그림부터 앱 틀 뼈대이고, 로그아웃하면 표시가 지워져 다음 방문은 준비 표시다", async ({ page }) => {
  await login(page);
  const hint = () => page.evaluate(() => localStorage.getItem("smart-schedule:session-hint"));
  expect(await hint()).toBe("1");

  await recordFirstPaint(page);
  await page.reload({ waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "오늘의 일정" })).toBeVisible();
  const reloaded = await firstPaint(page);
  expect(reloaded.skeleton).toBe(true);
  expect(reloaded.neutral ?? false).toBe(false);

  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.getByRole("dialog", { name: "로그아웃" }).getByRole("button", { name: "로그아웃" }).click();
  await page.waitForURL(/\/login/);
  expect(await hint()).toBeNull();

  await page.evaluate(() => sessionStorage.removeItem("e2e-first-paint"));
  await page.goto("/calendar");
  await page.waitForURL(/\/login/, { timeout: 20_000 });
  const afterLogout = await firstPaint(page);
  expect(afterLogout.skeleton ?? false).toBe(false);
  expect(afterLogout.neutral).toBe(true);
});

test("휴대폰에서 따라 하기 창이 근무표 ‘더보기’와 머리줄 ‘가+’를 가리지 않는다", async ({ page }) => {
  // 휴대폰 연습(근무표 읽기)이 바로 이 두 단추를 누르라고 한다. 창이 머리줄 바로 밑에 뜨면 접은 알약까지
  // 그 자리를 덮어 클릭이 창에 가로채였다(A6-009). Playwright의 click은 덮인 단추를 누르지 못한다.
  await login(page, "staff");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/help", { waitUntil: "domcontentloaded" });
  await page.locator("#lesson-read-schedule").getByRole("button", { name: "따라 하기 시작" }).click();
  await page.waitForURL(/\/calendar/);
  const coach = page.getByRole("region", { name: "따라 하기: 근무표 읽기" });
  await expect(coach).toBeVisible();

  const moreMenu = async () => {
    await page.getByRole("button", { name: "더보기" }).click({ timeout: 5_000 });
    await expect(page.getByRole("menuitem", { name: "오늘로" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "오늘로" })).toHaveCount(0);
  };
  await moreMenu(); // 창을 펼친 채로
  await coach.getByRole("button", { name: "따라 하기 작게 접기" }).click();
  await moreMenu(); // 접은 알약으로

  await page.getByRole("button", { name: "화면 글자 크기 설정" }).click({ timeout: 5_000 });
  const larger = page.getByRole("dialog", { name: "화면 글자 크기" }).getByRole("button", { name: "가 크게", exact: true });
  await larger.click({ timeout: 5_000 });
  await expect(larger).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("dialog", { name: "화면 글자 크기" }).getByRole("button", { name: "가 보통", exact: true }).click();

  await page.getByRole("button", { name: /따라 하기 펼치기/ }).click();
  await coach.getByRole("button", { name: "그만하기" }).click();
  await expect(coach).toBeHidden();
  await expectNoAppError(page);
});

// 지난달 복사의 원본은 브라우저 원본 쿼리가 아니라 대상자-월 서버 캐시(`/api/schedules/by-clients`)로 받는다(3-4 3-a · B4-001).
// 실제 경로(토큰 · 30명 나눔 · 서버 거름 — 관리자는 활성 대상자 요약, 사회복지사는 담당 ∪ 팀 · 응답의 앞뒤 1일 자르기)를 거쳐
// 미리보기 건수가 화면이 볼 수 있는 대상자의 **지난달** 근무와 같아야 한다. 지난달 바로 앞날·이번 달 1일 근무는 서버가 함께 돌려주지만
// 원본이 아니다 — 남으면 '날짜 없음'·'겹침 건너뜀'이 생긴다. 근무 시각·인력은 다른 테스트의 근무와 겹치지 않게 따로 둔다.
test.describe("지난달 복사 원본 — 대상자-월 서버 캐시", () => {
  const TEAM = "복사검증팀";
  const CLIENTS = {
    "client-copy-mine-e2e": { name: "복사담당대상자", days: [3, 10, 17] },
    "client-copy-team-e2e": { name: "복사팀대상자", days: [4, 11], team: TEAM },
    "client-copy-other-e2e": { name: "복사미담당대상자", days: [5, 12, 19, 26] },
  };
  const created = [];
  let staffUid = "";

  test.beforeAll(async () => {
    const { auth, db } = emulatorAdmin();
    const now = new Date();
    const pad2 = (value) => String(value).padStart(2, "0");
    const ymd = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    // 지난달 1~28일은 이번 달 같은 주차·요일이 늘 있다(5주차 소멸 없음).
    const lastMonthDay = (day) => ymd(new Date(now.getFullYear(), now.getMonth() - 1, day));
    staffUid = (await auth.getUserByEmail("staff@center.local")).uid;
    await db.collection("users").doc(staffUid).update({ teams: [TEAM] });
    const shift = async (id, clientId, date, startTime, endTime) => {
      const index = Object.keys(CLIENTS).indexOf(clientId);
      await db.collection("schedules").doc(id).set({
        date, clientId, clientName: CLIENTS[clientId].name, service: "활동지원",
        workerId: `worker-copy-${index}-e2e`, workerName: `복사인력${index}`, startTime, endTime, hours: 1, bonusHours: 0, note: "",
        createdBy: staffUid, updatedBy: staffUid, createdAt: now.toISOString(), updatedAt: now.toISOString(),
      });
      created.push(id);
    };
    // 대상자는 원래 `/api/clients`가 만들며 같은 트랜잭션에서 검색용 요약(`directories/clients`)도 고친다 — 관리자 by-clients는 그 요약으로
    // "있는 대상자"를 거르므로(`knownClientIds`), 앞 테스트에서 요약이 이미 만들어졌으면 항목을 함께 넣는다.
    const directory = db.collection("directories").doc("clients");
    const hasDirectory = (await directory.get()).exists;
    for (const [clientId, { name, days, team }] of Object.entries(CLIENTS)) {
      await db.collection("clients").doc(clientId).set({
        name, isActive: true, createdAt: now.toISOString(), ...(team && { team }),
        assigneeIds: clientId === "client-copy-mine-e2e" ? [staffUid] : [],
      });
      if (hasDirectory) await directory.update(new FieldPath("entries", clientId), { name, ...(team && { team }) });
      for (const day of days) await shift(`${clientId}-${day}`, clientId, lastMonthDay(day), "10:00", "11:00");
    }
    await shift("copy-boundary-before-e2e", "client-copy-mine-e2e", ymd(new Date(now.getFullYear(), now.getMonth() - 1, 0)), "05:00", "06:00");
    await shift("copy-boundary-after-e2e", "client-copy-mine-e2e", ymd(new Date(now.getFullYear(), now.getMonth(), 1)), "05:00", "06:00");
  });

  test.afterAll(async () => {
    const { db } = emulatorAdmin();
    for (const id of created) await db.collection("schedules").doc(id).delete();
    const directory = db.collection("directories").doc("clients");
    const hasDirectory = (await directory.get()).exists;
    for (const clientId of Object.keys(CLIENTS)) {
      await db.collection("clients").doc(clientId).delete();
      if (hasDirectory) await directory.update(new FieldPath("entries", clientId), FieldValue.delete());
    }
    if (staffUid) await db.collection("users").doc(staffUid).update({ teams: FieldValue.delete() });
  });

  async function openMonthCopy(page) {
    await page.getByRole("button", { name: "이달 채우기" }).click();
    await page.getByRole("menuitem", { name: /지난달 복사/ }).click();
    const panel = page.getByRole("dialog", { name: /^지난달 복사 —/ });
    await expect(panel.getByText("지난달 근무를 불러오는 중...")).toHaveCount(0);
    return panel;
  }

  /** 대상자별 미리보기 줄(이름 + 건수). */
  const row = (page, panel, name) => panel.locator("div").filter({ has: page.getByText(name, { exact: true }) }).last();

  test("관리자는 고른 대상자 전원의 지난달 근무를 센다 — 앞뒤 달 경계 근무는 원본이 아니다", async ({ page }) => {
    await login(page);
    await page.goto("/calendar", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "전체 대상자 표시" }).click();
    const panel = await openMonthCopy(page);

    await expect(row(page, panel, "복사담당대상자")).toContainText("3건");
    await expect(row(page, panel, "복사팀대상자")).toContainText("2건");
    await expect(row(page, panel, "복사미담당대상자")).toContainText("4건");
    await expect(panel.getByText(/^복사 예정:/)).toHaveText("복사 예정: 9건");
    await expect(panel.getByText(/겹침 건너뜀/)).toHaveCount(0);
    await expect(panel.getByText(/날짜 없음\/공휴일/)).toHaveCount(0);
    await expectNoAppError(page);
  });

  // 서랍 패널(Drawer — useModalDialog) — 실제 브라우저의 Tab 이동. 메뉴 항목으로 연 서랍은 닫으면 그 메뉴 단추로 돌아온다
  // (항목은 메뉴와 함께 사라진다 — CommandMenu가 포커스를 메뉴 단추로 돌려준다).
  test("서랍 패널은 열면 포커스가 서랍으로 가고, Tab이 서랍 밖으로 새지 않고, Esc로 닫으면 메뉴 단추로 돌아온다", async ({ page }) => {
    await login(page);
    await page.goto("/calendar", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "전체 대상자 표시" }).click();
    const panel = await openMonthCopy(page);
    await expect(panel).toBeFocused();
    await expect(panel).toHaveAttribute("aria-modal", "true");
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");

    const focusInsidePanel = () => page.evaluate(() => {
      const open = document.querySelector('[role="dialog"][aria-modal="true"]');
      return Boolean(open && open.contains(document.activeElement) && document.activeElement !== open);
    });
    for (let step = 0; step < 30; step += 1) {
      await page.keyboard.press("Tab");
      expect(await focusInsidePanel(), `Tab ${step + 1}번째`).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole("button", { name: "이달 채우기" })).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
    await expectNoAppError(page);
  });

  // 사회복지사의 일괄 채우기는 고른 대상자가 **모두 담당**일 때만 열린다(`canWriteSelectedClient`) — 팀 대상자를 섞으면 메뉴가 안내로 바뀐다.
  // 팀 대상자의 지난달 근무는 같은 서버 캐시(by-clients — 사회복지사는 담당 ∪ 팀으로 거른다)로 달력에 보인다.
  test("사회복지사는 담당 대상자의 지난달만 복사하고, 팀 대상자는 같은 서버 캐시로 보기만 — 담당 밖 대상자는 고를 수 없다", async ({ page }) => {
    await login(page, "staff");
    await page.goto("/calendar", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "월", exact: true }).click();
    await page.getByRole("button", { name: "담당 대상자 전체 표시" }).click();
    const panel = await openMonthCopy(page);
    await expect(row(page, panel, "복사담당대상자")).toContainText("3건");
    await expect(panel.getByText("복사팀대상자", { exact: true })).toHaveCount(0);
    await expect(panel.getByText("복사미담당대상자", { exact: true })).toHaveCount(0);
    await expect(panel.getByText(/^복사 예정:/)).toHaveText("복사 예정: 3건");
    await expect(panel.getByText(/겹침 건너뜀/)).toHaveCount(0);
    await expect(panel.getByText(/날짜 없음\/공휴일/)).toHaveCount(0);
    await panel.getByRole("button", { name: "닫기", exact: true }).click();

    // 팀 대상자를 더 고른다(대상자 고르기 단추는 '보는 대상'의 첫 단추 — 고른 수에 따라 이름이 바뀐다). 담당 밖 대상자는 목록에 없다.
    await page.getByRole("group", { name: "보는 대상" }).getByRole("button").first().click();
    const dropdown = page.getByLabel("대상자 검색").locator("../..");
    await dropdown.getByText("복사팀대상자", { exact: true }).click();
    await expect(dropdown.getByText("복사미담당대상자", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "이달 채우기" }).click();
    await expect(page.getByText(/담당 대상자를 고르면 지난달 복사/)).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /지난달 복사/ })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // 지난달로 가면 팀 대상자의 근무 2건이 by-clients로 보인다.
    await page.getByRole("button", { name: "이전 달" }).click();
    await expect(page.locator('button[title*="복사팀대상자"]')).toHaveCount(2);
    await expect(page.locator('button[title*="복사담당대상자"][title*="10:00-11:00"]')).toHaveCount(3);
    await expectNoAppError(page);
  });
});
