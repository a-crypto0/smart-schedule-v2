// src/server/routes/clients/mine.test.ts
// 지원인력 담당 대상자 요약(B5-011) — 대상자 문서를 통째로 주던 것(rules worker 분기)을 닫고, 화면이 쓰는
// 이름·서비스 이름만 돌려준다. 등급·월 금액·바우처·한도 값이 응답에 섞이면 이 경계가 무의미하다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  where: vi.fn(),
  get: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminDb: () => ({
    collection: (name: string) => {
      const chain = {
        where: (field: string, op: string, value: unknown) => {
          mocks.where(name, field, op, value);
          return chain;
        },
        get: mocks.get,
      };
      return chain;
    },
  }),
}));

import { GET } from "./mine";

function request(): NextRequest {
  return new NextRequest("https://example.test/api/clients/mine", { headers: { Authorization: "Bearer token" } });
}

function caller(roles: UserRole[], uid = "w1") {
  return { uid, name: "인력", role: roles[0], roles, teams: [] };
}

const FULL_CLIENT_DOC = {
  name: "김대상",
  assigneeIds: ["staff-1", "w1", "w2"],
  isActive: true,
  team: "1팀",
  longTermCareGrade: "3등급",
  longTermCareMonthlyAmount: 1_500_000,
  activitySupportVoucher: { national: 120, metro: 20 },
  serviceLimits: { 활동지원: 140, 방문요양: 1_500_000 },
  careCoachAnnualLimit: 240,
};

describe("GET /api/clients/mine", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.user.mockResolvedValue(caller(["worker"]));
    mocks.get.mockResolvedValue({
      docs: [
        { id: "c2", data: () => ({ name: "하대상", serviceLimits: { 자부담: 10 } }) },
        { id: "c1", data: () => FULL_CLIENT_DOC },
      ],
    });
  });

  it("본인이 담당인 활성 대상자만 묻는다 — 예전 rules worker 분기와 같은 범위(B5-012 포함)", async () => {
    expect((await GET(request())).status).toBe(200);
    expect(mocks.where.mock.calls).toEqual([
      ["clients", "assigneeIds", "array-contains", "w1"],
      ["clients", "isActive", "==", true],
    ]);
  });

  it("이름·서비스 이름만 돌려준다 — 등급·금액·바우처·한도 값·팀·다른 담당자는 나가지 않는다", async () => {
    const body = await (await GET(request())).json();
    expect(body).toEqual({
      clients: [
        { id: "c1", name: "김대상", services: ["활동지원", "방문요양"] },
        { id: "c2", name: "하대상", services: ["자부담"] },
      ],
    });
    const text = JSON.stringify(body);
    for (const leaked of ["3등급", "1500000", "national", "140", "1팀", "staff-1", "w2", "240"]) {
      expect(text).not.toContain(leaked);
    }
  });

  it("주거코치+지원인력 겸직도 받는다 — 주거코치는 대상자를 못 읽으므로 이것이 유일한 경로다", async () => {
    mocks.user.mockResolvedValue(caller(["coach", "worker"], "cw1"));
    expect((await GET(request())).status).toBe(200);
    expect(mocks.where).toHaveBeenCalledWith("clients", "assigneeIds", "array-contains", "cw1");
  });

  it.each([[["staff"]], [["admin"]], [["coach"]]] as UserRole[][][])("지원인력이 아니면(%j) 403이고 대상자를 읽지 않는다", async (roles) => {
    mocks.user.mockResolvedValue(caller(roles));
    const response = await GET(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "worker-required" });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("인증이 없으면 401", async () => {
    mocks.user.mockRejectedValue(new Error("missing-token"));
    expect((await GET(request())).status).toBe(401);
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
