// src/server/routes/schedules/by-workers.test.ts
// 인력 축 조회 — 받은 id가 캐시 문서 id로 들어가므로 형식·존재를 먼저 확인한다(B5-006).
// 캐시 미스는 `reportCaches`에 문서를 쓴다: 없는 id마다 문서가 생기고, `a/b/c`는 하위 경로 문서를 만들었다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Schedule } from "@/types";

const mocks = vi.hoisted(() => ({
  editor: vi.fn(),
  directoryGet: vi.fn(),
  getAll: vi.fn(),
  workerMonth: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.editor,
  getAdminDb: () => ({
    getAll: mocks.getAll,
    collection: (name: string) => ({
      doc: (id: string) => ({ id, path: `${name}/${id}`, get: mocks.directoryGet }),
    }),
  }),
}));
vi.mock("@/server/cache/reportCache", () => ({ getOrComputeWorkerMonthSchedules: mocks.workerMonth }));

import { GET } from "./by-workers";

function request(workerIds: string): NextRequest {
  const params = new URLSearchParams({ year: "2026", month: "11", workerIds });
  return new NextRequest(`https://example.test/api/schedules/by-workers?${params}`, {
    headers: { Authorization: "Bearer token" },
  });
}

function shift(workerId: string): Schedule {
  return {
    id: `s-${workerId}`, date: "2026-11-03", clientId: "c1", clientName: "대상자", service: "활동지원",
    workerId, workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 3, note: "메모",
    createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
  };
}

const COMPLETE_DIRECTORY = {
  complete: true,
  entries: { w1: { name: "가", roles: ["worker"] }, w2: { name: "나", roles: ["worker", "coach"] } },
};

describe("GET /api/schedules/by-workers", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editor.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff" });
    mocks.directoryGet.mockResolvedValue({ data: () => COMPLETE_DIRECTORY });
    mocks.workerMonth.mockImplementation(async (_db: unknown, workerId: string) => [shift(workerId)]);
  });

  it.each([
    ["a/b", "슬래시(문서 경로가 깨져 SDK 원문 500)"],
    ["a/b/c", "슬래시 둘(다른 컬렉션의 하위 문서)"],
    ["..", "상위 경로"],
    ["x".repeat(2000), "2000자"],
    ["__name__", "예약 id"],
  ])("이상한 id %s(%s)는 400이고 캐시를 건드리지 않는다", async (bad) => {
    const response = await GET(request(`w1,${bad}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-report-params" });
    expect(mocks.directoryGet).not.toHaveBeenCalled();
    expect(mocks.workerMonth).not.toHaveBeenCalled();
  });

  it("31명은 400, 공백·중복·빈 칸은 다듬어 30명까지 받는다(공용 파서로 옮기기 전 고정 — A3-042)", async () => {
    const tooMany = await GET(request(Array.from({ length: 31 }, (_, index) => `w${index}`).join(",")));
    expect(tooMany.status).toBe(400);
    expect(await tooMany.json()).toEqual({ error: "invalid-report-params" });
    const trimmed = await GET(request(" w1 ,w1,,w2"));
    expect(trimmed.status).toBe(200);
    expect((await trimmed.json()).workerIds).toEqual(["w1", "w2"]);
  });

  it("디렉터리에 없는 id(없는 사람·비활성·공백 근무)는 캐시 조회 없이 뺀다 — 캐시 문서 0건", async () => {
    const response = await GET(request("w1,ghost,vacant,w2"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.workerIds).toEqual(["w1", "w2"]);
    expect(mocks.workerMonth.mock.calls.map((call) => call[1])).toEqual(["w1", "w2"]);
    // 대상자 식별자는 여전히 빠진다.
    expect(JSON.stringify(body.shifts)).not.toMatch(/clientId|clientName|메모/);
    // 디렉터리가 완전하면 users를 낱개로 읽지 않는다(문서 1건).
    expect(mocks.getAll).not.toHaveBeenCalled();
  });

  it("모르는 id뿐이면 캐시 조회 0건", async () => {
    const body = await (await GET(request("ghost1,ghost2"))).json();
    expect(body).toEqual({ shifts: [], workerIds: [] });
    expect(mocks.workerMonth).not.toHaveBeenCalled();
  });

  describe("응답 키 허용 목록 — 대상자 식별자를 빼는 것이 이 경로를 여는 근거다(A3-006)", () => {
    // 근무 문서가 가진 필드를 모두 채운다 — 겹침·주 52시간·가용성 판정에 쓰는 것만 나가야 한다.
    const fullShift = (over: Partial<Schedule>): Schedule => ({
      ...shift("w1"), bonusHours: 1, splitBonusAtMidnight: true, hasWarning: true, isPublicHolidaySession: false,
      pairSupport: true, createdBy: "staff9", updatedBy: "staff9", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
      ...over,
    });

    it("근무 한 건은 id·날짜·인력·시각·서비스·시간만 — 자정 넘김 표시는 있을 때만", async () => {
      mocks.workerMonth.mockImplementation(async (_db: unknown, workerId: string) => (workerId === "w1"
        ? [fullShift({ id: "late", date: "2026-11-04", startTime: "22:00", endTime: "06:00", isOvernightEnd: true }), fullShift({ id: "plain", isOvernightEnd: false })]
        : [fullShift({ id: "no-hours", workerId: "w2", date: "2026-11-04", startTime: "08:00", hours: undefined as unknown as number })]));

      const response = await GET(request("w1,w2"));
      const body = await response.json();
      expect(Object.keys(body).sort()).toEqual(["shifts", "workerIds"]);
      // 날짜 → 시작 시각 순. 시간이 없는 문서는 0으로(판정이 NaN을 더하지 않게).
      expect(body.shifts).toEqual([
        { id: "plain", date: "2026-11-03", workerId: "w1", startTime: "09:00", endTime: "12:00", service: "활동지원", hours: 3 },
        { id: "no-hours", date: "2026-11-04", workerId: "w2", startTime: "08:00", endTime: "12:00", service: "활동지원", hours: 0 },
        { id: "late", date: "2026-11-04", workerId: "w1", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, service: "활동지원", hours: 3 },
      ]);
    });
  });

  it("디렉터리가 조각이면 users 원본으로 같은 술어(활성·지원인력/주거코치)를 판정한다", async () => {
    mocks.directoryGet.mockResolvedValue({ data: () => ({ entries: { w1: { name: "가", roles: ["worker"] } } }) });
    mocks.getAll.mockResolvedValue([
      { id: "w1", data: () => ({ name: "가", roles: ["worker"], isActive: true }) },
      { id: "off", data: () => ({ name: "퇴사", roles: ["worker"], isActive: false }) },
      { id: "staff9", data: () => ({ name: "직원", roles: ["staff"], isActive: true }) },
      { id: "ghost", data: () => undefined },
    ]);
    const body = await (await GET(request("w1,off,staff9,ghost"))).json();
    expect(body.workerIds).toEqual(["w1"]);
    expect(mocks.workerMonth.mock.calls.map((call) => call[1])).toEqual(["w1"]);
  });
});
