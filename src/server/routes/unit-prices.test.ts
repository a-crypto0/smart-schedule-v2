// src/server/routes/unit-prices.test.ts
// 장기요양 단가표 저장·삭제(A3-008) — 관리자 전용(역할 행렬은 `editRoutes.access.test.ts`). 서비스는 방문형 장기요양만, 구간은
// 분 단위 정수 [min, max), 기본 단가는 양수. 요청은 한 트랜잭션이라 한 항목이라도 막히면 아무것도 쓰지 않는다.
// 같은 (연·서비스·등급) 구간의 겹침 검사가 없는 것은 대장 A3-029(미해결)라 여기서 고정하지 않는다.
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
import { DELETE, POST } from "./unit-prices";

function send(method: "POST" | "DELETE", body: unknown): Promise<Response> {
  const request = new NextRequest("https://example.test/api/unit-prices", {
    method,
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return method === "POST" ? POST(request) : DELETE(request);
}

const price = (over: Record<string, unknown> = {}) => ({
  year: 2026, service: "방문요양", grade: "1등급", minMinutes: 30, maxMinutes: 60, basePrice: 16_000, ...over,
});

async function expectRejected(response: Response, status: number, code: string) {
  expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error: code } });
  expect(fakeFirebase.writes).toEqual([]);
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  fakeFirebase.docs.set("unitPrices/up1", { ...price(), createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
});

describe("POST /api/unit-prices", () => {
  it("새 단가는 새 문서, 고친 단가는 만든 시각을 지킨다 — 항목마다 감사 로그", async () => {
    const response = await send("POST", { items: [price({ grade: "2등급", basePrice: 15_000 }), price({ id: "up1", basePrice: 16_500 })] });
    expect(response.status).toBe(200);
    expect(fakeFirebase.docs.get("unitPrices/up1")).toEqual({ ...price({ basePrice: 16_500 }), createdAt: "2026-01-01T00:00:00.000Z", updatedAt: expect.any(String) });
    expect(fakeWritesTo("unitPrices/").map((write) => write.data?.grade)).toEqual(["2등급", "1등급"]);
    expect(fakeWritesTo("auditLogs/").map((write) => write.data?.action)).toEqual(["unitPrice.create", "unitPrice.update"]);
  });

  it("없는 단가를 고치면 404 unit-price-not-found — 함께 보낸 새 단가도 쓰지 않는다", async () => {
    await expectRejected(await send("POST", { items: [price(), price({ id: "up-none" })] }), 404, "unit-price-not-found");
  });

  it.each([
    ["방문형 장기요양이 아닌 서비스", { service: "활동지원" }],
    ["모르는 등급", { grade: "6등급" }],
    ["끝이 시작보다 크지 않다", { minMinutes: 60, maxMinutes: 60 }],
    ["음수 시작", { minMinutes: -30 }],
    ["정수 아닌 분", { maxMinutes: 59.5 }],
    ["0원", { basePrice: 0 }],
    ["기간 밖 연도", { year: 2101 }],
    ["id 형식", { id: "a/b" }],
  ])("%s — 400 invalid-unit-price-input", async (_label, over) => {
    await expectRejected(await send("POST", { items: [price(over)] }), 400, "invalid-unit-price-input");
  });

  it.each([[[]], [Array.from({ length: 201 }, () => price())]])("항목이 0건이거나 200건을 넘으면 400 invalid-unit-price-batch", async (items) => {
    await expectRejected(await send("POST", { items }), 400, "invalid-unit-price-batch");
  });
});

describe("DELETE /api/unit-prices", () => {
  it("지우고 지운 내용을 감사 로그에 남긴다", async () => {
    expect((await send("DELETE", { ids: ["up1"] })).status).toBe(200);
    expect(fakeFirebase.docs.has("unitPrices/up1")).toBe(false);
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "unitPrice.delete", resourceId: "up1" });
  });

  it("없는 단가가 섞이면 404이고 아무것도 지우지 않는다", async () => {
    await expectRejected(await send("DELETE", { ids: ["up1", "up-none"] }), 404, "unit-price-not-found");
  });

  it.each([[[]], [["a/b"]]])("id 목록 %j는 400 invalid-unit-price-batch", async (ids) => {
    await expectRejected(await send("DELETE", { ids }), 400, "invalid-unit-price-batch");
  });
});
