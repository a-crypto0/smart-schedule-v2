// src/server/routes/monthly-rates.test.ts
// 월 시급표 저장(A3-008) — 관리자 전용(역할 행렬은 `editRoutes.access.test.ts`). 문서 id는 `{scope}-{YYYY}-{MM}`로 서버가 정하고
// (같은 달은 한 문서), 다시 저장해도 처음 만든 시각을 지킨다. 감사 로그에는 표 전체가 아니라 건수만 남긴다.
// 새로 넣는 키는 가리키는 사람이 있어야 한다 — 급여는 사용자, 자부담은 대상자(400 invalid-monthly-rate-target, 설계 D3-03). 역할·활성은
// 보지 않는다(그 달 기록의 사람). 이번 달·지난달 저장분에 이미 있는 키는 대조하지 않는다('지난달 불러오기').
// 급여 키는 인력 id(옛 키) 또는 `인력 id/급여 종류`다(설계 D6-09) — 종류는 급여 종류 목록 안, 자부담은 종류 키를 받지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { POST } from "./monthly-rates";

function post(body: unknown): Promise<Response> {
  return POST(new NextRequest("https://example.test/api/monthly-rates", {
    method: "POST",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

const sheet = (over: Record<string, unknown> = {}) => ({
  scope: "payroll", year: 2026, month: 3, defaultRate: 10_030, rates: { w1: 12_000, w2: 11_000 }, ...over,
});

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("w1", ["worker"]);
  // w2: 그 뒤 사용 중지되고 역할도 바뀐 사람 — 그 달 시급은 정할 수 있다.
  seedFakeUser("w2", ["staff"], { isActive: false });
  fakeFirebase.docs.set("clients/c1", { name: "김민수", isActive: true });
  fakeFirebase.docs.set("clients/c-gone", { name: "이지움", isActive: false });
});

describe("POST /api/monthly-rates", () => {
  it("같은 달은 한 문서(`{scope}-{YYYY}-{MM}`) — 다시 저장하면 표를 바꾸되 만든 시각은 지킨다", async () => {
    fakeFirebase.docs.set("monthlyRates/payroll-2026-03", { ...sheet({ rates: { w1: 9_000 } }), createdAt: "2026-03-01T00:00:00.000Z" });
    expect((await post(sheet())).status).toBe(200);
    expect(fakeFirebase.docs.get("monthlyRates/payroll-2026-03")).toEqual({
      ...sheet(), createdAt: "2026-03-01T00:00:00.000Z", updatedAt: expect.any(String),
    });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({
      action: "monthlyRate.update", resourceId: "payroll-2026-03", summary: { scope: "payroll", defaultRate: 10_030, entryCount: 2 },
    });
  });

  it("범위가 다르면(자부담) 다른 문서다", async () => {
    expect((await post(sheet({ scope: "selfPay", month: 11, rates: { c1: 3_000, "c-gone": 2_500 } }))).status).toBe(200);
    expect(fakeWritesTo("monthlyRates/").map((write) => write.path)).toEqual(["monthlyRates/selfPay-2026-11"]);
  });

  it.each([
    ["모르는 범위", { scope: "bonus" }],
    ["13월", { month: 13 }],
    ["정수 아닌 달", { month: 2.5 }],
    ["기간 밖 연도", { year: 2019 }],
    ["음수 기본 시급", { defaultRate: -1 }],
    ["상한(1억)을 넘는 시급", { rates: { w1: 100_000_001 } }],
    ["문자열 시급", { rates: { w1: "12000" } }],
    ["빈 키", { rates: { "": 12_000 } }],
    ["경로가 깨지는 키", { rates: { "a/b": 12_000 } }],
    ["모르는 급여 종류", { rates: { "w1/방문요양": 12_000 } }],
    ["종류 뒤에 또 '/'", { rates: { "w1/돌봄코치/x": 12_000 } }],
    ["자부담의 종류 키", { scope: "selfPay", rates: { "c1/돌봄코치": 3_000 } }],
    ["시급표가 배열", { rates: [12_000] }],
  ])("%s — 400 invalid-monthly-rate-input, 아무것도 쓰지 않는다", async (_label, over) => {
    const response = await post(sheet(over));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-monthly-rate-input" } });
    expect(fakeFirebase.writes).toEqual([]);
  });

  it.each([
    ["급여 — 없는 계정", sheet({ rates: { w1: 12_000, ghost: 11_000 } })],
    ["급여 — 대상자 id", sheet({ rates: { c1: 12_000 } })],
    ["급여 — 없는 계정의 종류 키", sheet({ rates: { "ghost/돌봄코치": 11_000 } })],
    ["자부담 — 사용자 id", sheet({ scope: "selfPay", rates: { w1: 3_000 } })],
    ["자부담 — 없는 대상자", sheet({ scope: "selfPay", rates: { c1: 3_000, ghost: 3_000 } })],
  ])("%s를 새로 넣으면 400 invalid-monthly-rate-target — 아무것도 쓰지 않는다(설계 D3-03)", async (_label, body) => {
    const response = await post(body);
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-monthly-rate-target" } });
    expect(fakeFirebase.writes).toEqual([]);
  });

  it("이번 달·지난달 저장분에 이미 있는 키는 대조하지 않는다 — '지난달 불러오기'로 옮긴 키가 저장을 막지 않는다", async () => {
    fakeFirebase.docs.set("monthlyRates/payroll-2026-02", { ...sheet({ month: 2, rates: { gone1: 9_000 } }) });
    fakeFirebase.docs.set("monthlyRates/payroll-2026-03", { ...sheet({ rates: { gone2: 9_000 } }) });
    fakeFirebase.log.length = 0;
    expect((await post(sheet({ rates: { gone1: 9_000, gone2: 9_500, w1: 12_000 } }))).status).toBe(200);
    // 새 키(w1)만 사용자 문서를 읽는다. 1월은 지난해 12월을 본다.
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx."))).toEqual([
      "tx.get monthlyRates/payroll-2026-03", "tx.get monthlyRates/payroll-2026-02", "tx.getAll users/w1",
    ]);
    fakeFirebase.docs.set("monthlyRates/payroll-2025-12", { ...sheet({ year: 2025, month: 12, rates: { gone3: 9_000 } }) });
    expect((await post(sheet({ month: 1, rates: { gone3: 9_000 } }))).status).toBe(200);
  });

  it("급여 종류 키를 받는다 — 옛 인력 키가 있던 사람에게 종류 키를 더해도 사용자 문서를 다시 읽지 않는다(설계 D6-09)", async () => {
    fakeFirebase.docs.set("monthlyRates/payroll-2026-03", { ...sheet({ rates: { w1: 12_000 } }) });
    fakeFirebase.log.length = 0;
    const rates = { w1: 12_000, "w1/돌봄코치": 15_000, "w2/주거코치 근무": 13_000 };
    expect((await post(sheet({ rates }))).status).toBe(200);
    expect(fakeFirebase.docs.get("monthlyRates/payroll-2026-03")?.rates).toEqual(rates);
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx."))).toEqual([
      "tx.get monthlyRates/payroll-2026-03", "tx.get monthlyRates/payroll-2026-02", "tx.getAll users/w2",
    ]);
  });

  it("1,000건을 넘는 시급표는 400", async () => {
    const rates = Object.fromEntries(Array.from({ length: 1001 }, (_, n) => [`w${n}`, 10_000]));
    expect((await post(sheet({ rates }))).status).toBe(400);
  });
});
