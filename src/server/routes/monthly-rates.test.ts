// src/server/routes/monthly-rates.test.ts
// 월 시급표 저장(A3-008) — 관리자 전용(역할 행렬은 `editRoutes.access.test.ts`). 문서 id는 `{scope}-{YYYY}-{MM}`로 서버가 정하고
// (같은 달은 한 문서), 다시 저장해도 처음 만든 시각을 지킨다. 감사 로그에는 표 전체가 아니라 건수만 남긴다.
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
    expect((await post(sheet({ scope: "selfPay", month: 11 }))).status).toBe(200);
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
    ["시급표가 배열", { rates: [12_000] }],
  ])("%s — 400 invalid-monthly-rate-input, 아무것도 쓰지 않는다", async (_label, over) => {
    const response = await post(sheet(over));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-monthly-rate-input" } });
    expect(fakeFirebase.writes).toEqual([]);
  });

  it("1,000건을 넘는 시급표는 400", async () => {
    const rates = Object.fromEntries(Array.from({ length: 1001 }, (_, n) => [`w${n}`, 10_000]));
    expect((await post(sheet({ rates }))).status).toBe(400);
  });
});
