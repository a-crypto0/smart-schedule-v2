// src/server/routes/holidays/api-key.test.ts
// 공휴일 API 키는 "저장됨" 여부만 돌려준다(B5-027). 예전에는 관리자 브라우저가 settings/apiConfig를 직접 읽어
// 키 원문이 화면 입력칸에 채워졌다 — 이제 rules가 브라우저 읽기를 막고 이 라우트가 참·거짓만 준다.
// 어느 역할이 부를 수 있는지는 실제 인증 경계로 `editRoutes.access.test.ts`가 본다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), apiConfig: vi.fn() }));

vi.mock("@/server/firebase/admin", () => ({
  requireAdmin: mocks.admin,
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({ get: () => (name === "settings" && id === "apiConfig" ? mocks.apiConfig() : Promise.reject(new Error(`unexpected ${name}/${id}`))) }),
    }),
  }),
}));

import { GET } from "./api-key";

const SECRET = "secret-holiday-key%2B";

function get(): Promise<Response> {
  return GET(new NextRequest("https://example.test/api/holidays/api-key", { headers: { Authorization: "Bearer token" } }));
}

describe("GET /api/holidays/api-key — 저장 여부만", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.admin.mockResolvedValue({ uid: "admin1", name: "관리자" });
  });

  it("키가 있으면 configured: true — 응답 어디에도 키 원문이 없다", async () => {
    mocks.apiConfig.mockResolvedValue({ data: () => ({ holidayApiKey: SECRET }) });
    const response = await get();
    const raw = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(raw)).toEqual({ configured: true });
    expect(raw).not.toContain("secret");
    expect(raw).not.toContain(String(SECRET.length));
  });

  it.each([
    ["문서가 없다", undefined],
    ["키 필드가 없다", {}],
    ["빈 키", { holidayApiKey: "" }],
    ["공백뿐인 키", { holidayApiKey: "   " }],
    ["문자열이 아닌 키", { holidayApiKey: 7 }],
  ])("%s → configured: false", async (_label, data) => {
    mocks.apiConfig.mockResolvedValue({ data: () => data });
    expect(await (await get()).json()).toEqual({ configured: false });
  });

  it("관리자가 아니면 인증 경계의 코드 그대로 — 설정 문서를 읽지 않는다", async () => {
    mocks.admin.mockRejectedValue(new Error("admin-required"));
    const response = await get();

    expect({ status: response.status, body: await response.json() }).toEqual({ status: 403, body: { error: "admin-required" } });
    expect(mocks.apiConfig).not.toHaveBeenCalled();
  });
});
