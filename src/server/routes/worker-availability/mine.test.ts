// src/server/routes/worker-availability/mine.test.ts
// 지원인력 '내 근무 불가'(설계 D8-08) — 근무 불가 문서는 한 달 1건에 전 인력분(사유 포함)이라, 응답에 본인 키 말고 다른 인력의
// 항목이 섞이면 이 경로가 사유 열람 범위를 넓힌다. 역할 행렬(겸직·인증 상태)은 `src/server/routes/readRoutes.access.test.ts`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  docs: new Map<string, Record<string, unknown>>(),
  reads: [] as string[],
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) }),
    getAll: async (...refs: Array<{ path: string }>) => refs.map((ref) => {
      mocks.reads.push(ref.path);
      return { data: () => mocks.docs.get(ref.path) };
    }),
  }),
}));

import { GET } from "./mine";

function request(query: string): NextRequest {
  return new NextRequest(`https://example.test/api/worker-availability/mine${query}`, {
    headers: { Authorization: "Bearer token" },
  });
}

function caller(roles: UserRole[], uid = "w1") {
  return { uid, name: "인력", role: roles[0], roles, teams: [] };
}

describe("GET /api/worker-availability/mine", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.docs.clear();
    mocks.reads.length = 0;
    mocks.user.mockResolvedValue(caller(["worker"]));
    mocks.docs.set("workerAvailability/2026-03", {
      byWorker: {
        w1: [{ date: "2026-03-10", reason: "병원" }, { date: "2026-03-12", startTime: "14:00", endTime: "18:00" }],
        w2: [{ date: "2026-03-11", reason: "다른 사람 사유" }],
      },
    });
    mocks.docs.set("workerAvailability/weekly", {
      byWorker: { w1: { 1: [{ startTime: "09:00", endTime: "18:00" }] }, w2: {} },
    });
  });

  it("본인 키만 잘라 준다 — 다른 인력의 날짜·사유는 응답에 없다", async () => {
    const response = await GET(request("?month=2026-03"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      month: "2026-03",
      blocks: [{ date: "2026-03-10", reason: "병원" }, { date: "2026-03-12", startTime: "14:00", endTime: "18:00" }],
      weekly: { 1: [{ startTime: "09:00", endTime: "18:00" }] },
    });
    expect(JSON.stringify(body)).not.toContain("다른 사람 사유");
    expect(mocks.reads).toEqual(["workerAvailability/weekly", "workerAvailability/2026-03"]);
  });

  it("문서·키가 없으면 빈 목록과 미설정(null) — `{}`(모든 요일 불가)와 구별한다", async () => {
    mocks.user.mockResolvedValue(caller(["worker"], "w3"));
    expect(await (await GET(request("?month=2026-03"))).json()).toEqual({ month: "2026-03", blocks: [], weekly: null });

    mocks.user.mockResolvedValue(caller(["worker"], "w2"));
    const body = await (await GET(request("?month=2026-04"))).json();
    expect(body).toEqual({ month: "2026-04", blocks: [], weekly: {} });
  });

  it("상속 속성 이름의 uid는 키로 보지 않는다", async () => {
    mocks.user.mockResolvedValue(caller(["worker"], "constructor"));
    expect(await (await GET(request("?month=2026-03"))).json()).toEqual({ month: "2026-03", blocks: [], weekly: null });
  });

  it.each(["", "?month=2026-13", "?month=2026-3", "?month=../weekly"])("달 형식이 틀리면 400이고 읽지 않는다 (%s)", async (query) => {
    const response = await GET(request(query));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-worker-availability-input" });
    expect(mocks.reads).toEqual([]);
  });

  it("지원인력 역할이 없으면 403 worker-required이고 읽지 않는다", async () => {
    mocks.user.mockResolvedValue(caller(["staff"]));
    const response = await GET(request("?month=2026-03"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "worker-required" });
    expect(mocks.reads).toEqual([]);
  });
});
