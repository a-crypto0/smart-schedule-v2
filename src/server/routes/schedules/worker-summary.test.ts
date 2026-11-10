// src/server/routes/schedules/worker-summary.test.ts
// 지원인력 대상자별 현황 경로 — 역할 제한, 담당·팀 밖 대상자 익명화, 필요할 때만 단가를 읽는지.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Schedule } from "@/types";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  workerMonth: vi.fn(),
  getAll: vi.fn(),
  unitPrices: vi.fn(),
  holidays: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminDb: () => ({
    getAll: mocks.getAll,
    collection: (name: string) => ({
      doc: (id: string) => ({ id, path: `${name}/${id}` }),
      where: () => {
        const query = { where: () => query, get: name === "unitPrices" ? mocks.unitPrices : mocks.holidays };
        return query;
      },
    }),
  }),
}));
vi.mock("@/server/cache/reportCache", () => ({ getOrComputeWorkerMonthSchedules: mocks.workerMonth }));

import { GET } from "./worker-summary";

function schedule(over: Partial<Schedule>): Schedule {
  return {
    id: "s1", date: "2026-09-07", clientId: "c-team", clientName: "팀대상자", service: "활동지원",
    workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 3,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

function request(query = "workerId=w1&year=2026&month=9"): NextRequest {
  return new NextRequest(`https://example.test/api/schedules/worker-summary?${query}`, {
    headers: { Authorization: "Bearer token" },
  });
}

function clientSnap(id: string, data: Record<string, unknown> | undefined) {
  return { id, data: () => data };
}

describe("worker-summary route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.user.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff", roles: ["staff"], teams: ["1팀"] });
    mocks.workerMonth.mockResolvedValue([
      schedule({}),
      schedule({ id: "s2", clientId: "c-other", clientName: "남의대상자", hours: 2 }),
      schedule({ id: "ctx", date: "2026-08-31" }), // 캐시의 앞뒤 하루 문맥은 집계하지 않는다
    ]);
    mocks.getAll.mockResolvedValue([
      clientSnap("c-team", { name: "팀대상자", team: "1팀", isActive: true }),
      clientSnap("c-other", { name: "남의대상자", team: "2팀", isActive: true }),
    ]);
  });

  it("사회복지사에게 팀 대상자는 이름으로, 다른 팀 대상자는 익명으로 돌려준다", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.clients.map((row: { name: string }) => row.name)).toEqual(["팀대상자", "다른 팀 대상자 A"]);
    expect(body.totalCount).toBe(2);
    expect(JSON.stringify(body)).not.toContain("남의대상자");
    expect(JSON.stringify(body)).not.toContain("c-other");
    // 요양급여 근무가 없으면 단가·공휴일을 읽지 않는다.
    expect(mocks.unitPrices).not.toHaveBeenCalled();
    expect(mocks.holidays).not.toHaveBeenCalled();
  });

  it("관리자에게는 모든 대상자 이름을 보여준다", async () => {
    mocks.user.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin", roles: ["admin"], teams: [] });
    const body = await (await GET(request())).json();
    expect(body.clients.map((row: { name: string }) => row.name)).toEqual(["팀대상자", "남의대상자"]);
  });

  it("지운 대상자는 담당·팀이 남아 있어도 이전 담당 사회복지사에게 익명으로 돌려준다(B5-012)", async () => {
    // soft-delete는 assignedStaffIds·team을 지우지 않는다. rules는 비활성 대상자를 admin에게만 보여 주므로
    // 여기서도 실명이 나가면 안 된다 — 담당 술어만 보던 때는 "팀대상자"가 그대로 나갔다.
    mocks.getAll.mockResolvedValue([
      clientSnap("c-team", { name: "팀대상자", team: "1팀", assignedStaffIds: ["staff1"], isActive: false }),
      clientSnap("c-other", { name: "남의대상자", team: "2팀", isActive: true }),
    ]);
    const body = await (await GET(request())).json();
    expect(body.clients.map((row: { name: string }) => row.name)).toEqual(["다른 팀 대상자 A", "다른 팀 대상자 B"]);
    expect(JSON.stringify(body)).not.toContain("팀대상자");
    expect(JSON.stringify(body)).not.toContain("c-team");

    // 관리자는 rules에서도 지운 대상자를 읽는다(복구 화면) — 이름을 그대로 본다.
    mocks.user.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin", roles: ["admin"], teams: [] });
    const adminBody = await (await GET(request())).json();
    expect(adminBody.clients.map((row: { name: string }) => row.name)).toEqual(["팀대상자", "남의대상자"]);
  });

  it("요양급여 근무가 있으면 그 해 단가와 그 달 공휴일로 금액을 계산한다", async () => {
    mocks.workerMonth.mockResolvedValue([schedule({ clientId: "c-other", service: "방문요양", hours: 2 })]);
    mocks.getAll.mockResolvedValue([clientSnap("c-other", { name: "남의대상자", team: "2팀", isActive: true, 장기요양Grade: "3등급" })]);
    mocks.unitPrices.mockResolvedValue({ docs: [{ id: "p1", data: () => ({ year: 2026, service: "방문요양", grade: "3등급", minMinutes: 120, maxMinutes: 150, basePrice: 40000 }) }] });
    mocks.holidays.mockResolvedValue({ docs: [] });
    const body = await (await GET(request())).json();
    expect(body.clients[0]).toMatchObject({ name: "다른 팀 대상자 A", amount: 40000 });
    expect(JSON.stringify(body)).not.toContain("3등급");
  });

  it("지원인력·주거코치는 쓸 수 없다", async () => {
    mocks.user.mockResolvedValue({ uid: "w1", name: "인력", role: "worker", roles: ["worker", "coach"], teams: [] });
    expect((await GET(request())).status).toBe(403);
    expect(mocks.workerMonth).not.toHaveBeenCalled();
  });

  it.each(["workerId=&year=2026&month=9", "workerId=a/b&year=2026&month=9", "workerId=w1&year=2026&month=13"])(
    "잘못된 요청 %s는 조회 전에 거부한다",
    async (query) => {
      expect((await GET(request(query))).status).toBe(400);
      expect(mocks.workerMonth).not.toHaveBeenCalled();
    },
  );
});
