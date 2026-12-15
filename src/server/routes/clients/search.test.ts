// src/server/routes/clients/search.test.ts
// 대상자 이름 검색 — 주거코치가 1글자 질의를 반복해 전 대상자 명단(id·이름·팀)을 모으던 것(A3-011·B5-004).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  directoryGet: vi.fn(),
  rateLimit: vi.fn(),
  rebuild: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => ({ id, path: `${name}/${id}`, get: mocks.directoryGet }) }),
  }),
}));
vi.mock("@/server/security/rateLimit", () => ({ consumeScopedRateLimit: mocks.rateLimit }));
vi.mock("@/server/directory/rebuildDerivedDocs", () => ({ rebuildDerivedDocs: mocks.rebuild }));

import { GET, MIN_QUERY_LENGTH, SEARCH_RATE_LIMIT } from "./search";

function request(q: string): NextRequest {
  return new NextRequest(`https://example.test/api/clients/search?q=${encodeURIComponent(q)}`, {
    headers: { Authorization: "Bearer token" },
  });
}

function caller(roles: UserRole[]) {
  return { uid: "coach1", name: "코치", role: roles[0], roles, teams: [] };
}

const DIRECTORY = {
  complete: true,
  entries: {
    c1: { name: "김대상", team: "1팀" },
    c2: { name: "김민수" },
    c3: { name: "이영희", team: "2팀" },
  },
};

describe("GET /api/clients/search", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.user.mockResolvedValue(caller(["coach"]));
    mocks.directoryGet.mockResolvedValue({ data: () => DIRECTORY });
    mocks.rateLimit.mockResolvedValue(undefined);
  });

  it("최소 질의 길이는 2, 사용자별 한도는 10분 60회다(CLAUDE.md·주석과 상수가 같다)", () => {
    expect(MIN_QUERY_LENGTH).toBe(2);
    expect(SEARCH_RATE_LIMIT).toEqual({ maxAttempts: 60, windowMs: 10 * 60 * 1000 });
  });

  it.each(["김", "ㄱ", " 김 "])("1글자 질의 %s는 빈 결과 — 요약을 읽지도 한도를 쓰지도 않는다", async (q) => {
    const response = await GET(request(q));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ clients: [] });
    expect(mocks.directoryGet).not.toHaveBeenCalled();
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it("2글자부터 찾고, 사용자별 한도를 소모한다", async () => {
    const body = await (await GET(request("김민"))).json();
    expect(body.clients).toEqual([{ id: "c2", name: "김민수" }]);
    expect(mocks.rateLimit).toHaveBeenCalledWith(expect.anything(), "client-search", "coach1", expect.any(String), SEARCH_RATE_LIMIT);
    // 한도 확인이 요약 읽기보다 먼저다 — 넘은 요청은 요약을 읽지 않는다.
    expect(mocks.rateLimit.mock.invocationCallOrder[0]).toBeLessThan(mocks.directoryGet.mock.invocationCallOrder[0]);
  });

  it("한도를 넘으면 429이고 요약을 읽지 않는다", async () => {
    mocks.rateLimit.mockRejectedValue(new Error("rate-limit-exceeded"));
    const response = await GET(request("김민"));
    expect(response.status).toBe(429);
    expect(mocks.directoryGet).not.toHaveBeenCalled();
  });

  describe("응답은 id·이름·팀뿐이고 20건까지(A3-006)", () => {
    it("요약 항목에 다른 필드가 섞여 있어도 id·이름·팀만 나간다", async () => {
      // 요약은 이름·팀만 담도록 만들지만, 예전 형식이나 잘못 쓴 항목이 남아 있어도 응답은 늘지 않아야 한다.
      mocks.directoryGet.mockResolvedValue({ data: () => ({
        complete: true,
        entries: { c9: { name: "김민지", team: "3팀", longTermCareGrade: "2등급", assigneeIds: ["w1"], activitySupportVoucher: { national: 120 } } },
      }) });
      const response = await GET(request("김민"));
      expect(await response.json()).toEqual({ clients: [{ id: "c9", name: "김민지", team: "3팀" }] });
    });

    it("맞는 대상자가 많아도 20건만 — 목록을 통째로 훑는 통로가 되지 않게", async () => {
      const entries = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`c${index}`, { name: `김민${String(index).padStart(2, "0")}` }]));
      mocks.directoryGet.mockResolvedValue({ data: () => ({ complete: true, entries }) });
      const body = await (await GET(request("김민"))).json();
      expect(body.clients).toHaveLength(20);
      expect(body.clients[0]).toEqual({ id: "c0", name: "김민00" });
    });

    it("요약이 조각이면 원본에서 다시 만든 뒤 다시 읽는다 — 검색이 조용히 비지 않게", async () => {
      mocks.directoryGet
        .mockResolvedValueOnce({ data: () => ({ entries: {} }) })
        .mockResolvedValueOnce({ data: () => DIRECTORY });
      const body = await (await GET(request("김민"))).json();
      expect(mocks.rebuild).toHaveBeenCalledTimes(1);
      expect(mocks.directoryGet).toHaveBeenCalledTimes(2);
      expect(body.clients).toEqual([{ id: "c2", name: "김민수" }]);
    });
  });

  it("사회복지사·지원인력은 쓸 수 없다", async () => {
    for (const roles of [["staff"], ["worker"]] as UserRole[][]) {
      mocks.user.mockResolvedValue(caller(roles));
      expect((await GET(request("김민"))).status).toBe(403);
    }
  });
});
