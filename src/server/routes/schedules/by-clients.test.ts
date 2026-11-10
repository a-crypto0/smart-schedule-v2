// src/server/routes/schedules/by-clients.test.ts
// 고른 대상자의 월 근무 — 역할별 범위와 주거코치 응답 축소(B5-004·A3-011), id 형식(B5-006).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Schedule, UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  getAll: vi.fn(),
  clientMonth: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminDb: () => ({
    getAll: mocks.getAll,
    collection: (name: string) => ({ doc: (id: string) => ({ id, path: `${name}/${id}` }) }),
  }),
}));
vi.mock("@/server/cache/reportCache", () => ({ getOrComputeClientMonthSchedules: mocks.clientMonth }));

import { GET } from "./by-clients";

function request(clientIds: string): NextRequest {
  const params = new URLSearchParams({ year: "2026", month: "11", clientIds });
  return new NextRequest(`https://example.test/api/schedules/by-clients?${params}`, {
    headers: { Authorization: "Bearer token" },
  });
}

function schedule(clientId: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id: `s-${clientId}`, date: "2026-11-03", clientId, clientName: `이름-${clientId}`, service: "활동지원",
    workerId: "w1", workerName: "김지원", startTime: "09:00", endTime: "12:00", hours: 3, bonusHours: 1,
    note: "보호자와 갈등 — 사회복지사 메모", createdBy: "staff1", updatedBy: "staff1",
    createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
    splitBonusAtMidnight: true, hasWarning: true,
    ...over,
  };
}

function caller(roles: UserRole[], teams: string[] = []) {
  return { uid: "me", name: "나", role: roles[0], roles, teams };
}

function clientSnap(id: string, data: Record<string, unknown> | undefined) {
  return { id, data: () => data };
}

describe("GET /api/schedules/by-clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.clientMonth.mockImplementation(async (_db: unknown, clientId: string) => [schedule(clientId)]);
    mocks.getAll.mockImplementation(async (...refs: Array<{ id: string }>) =>
      refs.map((ref) => clientSnap(ref.id, ref.id === "gone"
        ? { name: "퇴소", isActive: false }
        : { name: `이름-${ref.id}`, isActive: true, team: ref.id === "c-team" ? "1팀" : "2팀", assignedStaffIds: [] })));
  });

  it("주거코치 응답에는 메모·대상자 이름·작성자 기록이 없다 — 겹침·카드에 쓰는 필드만", async () => {
    mocks.user.mockResolvedValue(caller(["coach"]));
    const response = await GET(request("c1,gone"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.clientIds).toEqual(["c1"]);
    expect(body.schedules).toHaveLength(1);
    const [row] = body.schedules;
    for (const key of ["note", "clientName", "createdBy", "updatedBy", "createdAt", "updatedAt", "splitBonusAtMidnight"]) {
      expect(row).not.toHaveProperty(key);
    }
    // 카드가 그리는 경고 표시(hasWarning)는 남긴다.
    expect(row).toEqual({
      id: "s-c1", date: "2026-11-03", clientId: "c1", service: "활동지원", workerId: "w1", workerName: "김지원",
      startTime: "09:00", endTime: "12:00", hours: 3, bonusHours: 1, hasWarning: true,
    });
  });

  it("사회복지사·관리자는 원본 그대로 받는다(편집 화면이 메모를 쓴다)", async () => {
    mocks.user.mockResolvedValue(caller(["staff"], ["1팀"]));
    const staffBody = await (await GET(request("c-team"))).json();
    expect(staffBody.schedules[0]).toMatchObject({ note: "보호자와 갈등 — 사회복지사 메모", clientName: "이름-c-team" });

    mocks.user.mockResolvedValue(caller(["admin"]));
    const adminBody = await (await GET(request("c1"))).json();
    expect(adminBody.schedules[0]).toMatchObject({ note: "보호자와 갈등 — 사회복지사 메모" });
  });

  it("주거코치+사회복지사 겸직은 담당·팀 대상자는 원본, 그 밖은 주거코치 축소본", async () => {
    mocks.user.mockResolvedValue(caller(["staff", "coach"], ["1팀"]));
    const body = await (await GET(request("c-team,c-other"))).json();
    const byClient = Object.fromEntries(body.schedules.map((row: Schedule) => [row.clientId, row]));
    expect(byClient["c-team"]).toHaveProperty("note");
    expect(byClient["c-other"]).not.toHaveProperty("note");
    expect(byClient["c-other"]).not.toHaveProperty("clientName");
  });

  it("주거코치+지원인력 겸직은 담당 대상자의 본인 근무만 원본(메모 포함) — rules의 worker 분기와 같다", async () => {
    mocks.user.mockResolvedValue({ ...caller(["coach", "worker"]), uid: "w1" });
    mocks.getAll.mockImplementation(async (...refs: Array<{ id: string }>) =>
      refs.map((ref) => clientSnap(ref.id, { name: ref.id, isActive: true, assignedStaffIds: ref.id === "mine" ? ["w1"] : [] })));
    mocks.clientMonth.mockImplementation(async (_db: unknown, clientId: string) => [
      schedule(clientId, { id: `own-${clientId}`, workerId: "w1" }),
      schedule(clientId, { id: `other-${clientId}`, workerId: "w2" }),
    ]);
    const body = await (await GET(request("mine,notmine"))).json();
    const byId = Object.fromEntries(body.schedules.map((row: Schedule) => [row.id, row]));
    expect(byId["own-mine"]).toHaveProperty("note");
    expect(byId["other-mine"]).not.toHaveProperty("note");
    // 담당이 아닌 대상자에서는 본인 근무여도 rules가 원본을 허락하지 않는다.
    expect(byId["own-notmine"]).not.toHaveProperty("note");
  });

  it.each(["a/b", "a/b/c", "..", "x".repeat(2000)])("이상한 id %s는 400 — 관리자 경로도(원본을 읽지 않으므로)", async (bad) => {
    mocks.user.mockResolvedValue(caller(["admin"]));
    const response = await GET(request(`c1,${bad}`));
    expect(response.status).toBe(400);
    expect(mocks.clientMonth).not.toHaveBeenCalled();
  });

  it("지원인력 전용 계정은 쓸 수 없다", async () => {
    mocks.user.mockResolvedValue(caller(["worker"]));
    expect((await GET(request("c1"))).status).toBe(403);
  });
});
