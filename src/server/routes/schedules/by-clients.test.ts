// src/server/routes/schedules/by-clients.test.ts
// 고른 대상자의 월 근무 — 역할별 범위와 주거코치 응답 축소(B5-004·A3-011), id 형식(B5-006),
// 관리자 경로의 없는 id 캐시 쓰기 차단(A3-009).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Schedule, UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  getAll: vi.fn(),
  clientMonth: vi.fn(),
  /** `directories/clients` 요약 — 기본은 없음(원본 폴백). */
  directory: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminDb: () => ({
    getAll: mocks.getAll,
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        path: `${name}/${id}`,
        get: async () => ({ id, data: () => (name === "directories" && id === "clients" ? mocks.directory() : undefined) }),
      }),
    }),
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

  describe("역할 × 대상자 — 거부 대신 걸러 낸다(A3-006)", () => {
    // c-team: 1팀(내 팀) · c-assigned: 2팀이지만 내 담당 · c-other: 2팀·담당 아님 · c-gone: 내 담당이었던 지운 대상자.
    beforeEach(() => {
      mocks.getAll.mockImplementation(async (...refs: Array<{ id: string }>) => refs.map((ref) => clientSnap(ref.id, {
        "c-team": { name: "팀", isActive: true, team: "1팀", assignedStaffIds: [] },
        "c-assigned": { name: "담당", isActive: true, team: "2팀", assignedStaffIds: ["me"] },
        "c-other": { name: "남의", isActive: true, team: "2팀", assignedStaffIds: ["staff9"] },
        "c-gone": { name: "퇴소", isActive: false, team: "1팀", assignedStaffIds: ["me"] },
      }[ref.id])));
    });

    it.each<[string, UserRole[]]>([
      ["사회복지사", ["staff"]],
      ["사회복지사+지원인력", ["staff", "worker"]],
    ])("%s는 담당 ∪ 팀의 활성 대상자만 받는다 — 밖의 대상자는 캐시를 부르지도 않는다", async (_label, roles) => {
      mocks.user.mockResolvedValue(caller(roles, ["1팀"]));
      const response = await GET(request("c-team,c-assigned,c-other,c-gone,c-missing"));
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(Object.keys(body).sort()).toEqual(["clientIds", "schedules"]);
      expect(body.clientIds).toEqual(["c-team", "c-assigned"]);
      expect(mocks.clientMonth.mock.calls.map((call) => call[1])).toEqual(["c-team", "c-assigned"]);
      expect(body.schedules.map((row: Schedule) => row.clientId)).toEqual(["c-team", "c-assigned"]);
      // 받은 대상자는 원본 그대로(편집 화면이 메모를 쓴다).
      expect(body.schedules[0]).toHaveProperty("note");
    });

    it("하나도 볼 수 없으면 빈 응답이고 캐시를 부르지 않는다", async () => {
      mocks.user.mockResolvedValue(caller(["staff"], ["3팀"]));
      expect(await (await GET(request("c-team,c-other,c-gone"))).json()).toEqual({ schedules: [], clientIds: [] });
      expect(mocks.clientMonth).not.toHaveBeenCalled();
    });

    it("관리자+지원인력 겸직은 관리자로 — 담당과 무관하게 활성 대상자의 원본", async () => {
      mocks.user.mockResolvedValue(caller(["admin", "worker"]));
      mocks.directory.mockReturnValue({ complete: true, entries: { "c-other": { name: "남의" } } });
      const body = await (await GET(request("c-other,c-gone"))).json();
      expect(body.clientIds).toEqual(["c-other"]);
      expect(body.schedules[0]).toHaveProperty("note");
    });
  });

  it("주거코치 축소본의 키는 허용 목록 그대로 — 근무 문서의 다른 필드는 무엇이든 빠진다", async () => {
    mocks.user.mockResolvedValue(caller(["coach"]));
    // 문서가 가진 모든 필드를 채운다(선택 필드 포함) — 허용 목록 밖 필드가 하나라도 나가면 실패한다.
    mocks.clientMonth.mockResolvedValue([schedule("c1", {
      isOvernightEnd: true, isPublicHolidaySession: false, pairSupport: true, hasWarning: false,
      ...({ voucherType: "복지부", memoForStaff: "내부" } as Partial<Schedule>),
    })]);
    const body = await (await GET(request("c1"))).json();
    expect(Object.keys(body.schedules[0]).sort()).toEqual([
      "bonusHours", "clientId", "date", "endTime", "hasWarning", "hours", "id", "isOvernightEnd",
      "isPublicHolidaySession", "pairSupport", "service", "startTime", "workerId", "workerName",
    ]);
  });

  it.each(["a/b", "a/b/c", "..", "x".repeat(2000)])("이상한 id %s는 400 — 관리자 경로도(원본을 읽지 않으므로)", async (bad) => {
    mocks.user.mockResolvedValue(caller(["admin"]));
    const response = await GET(request(`c1,${bad}`));
    expect(response.status).toBe(400);
    expect(mocks.clientMonth).not.toHaveBeenCalled();
  });

  describe("관리자 — 없는 대상자 id로 캐시 문서를 만들지 않는다(A3-009)", () => {
    // 관리자는 인가 조회가 없어 받은 id를 그대로 캐시로 넘겼다 — 캐시 미스는 결과가 비어도
    // `reportCaches/clientMonth-{id}-{월}`을 쓴다. 지어낸 id 30개면 문서 30개다.
    it("요약이 완전하면 요약 1건으로 거른다 — 원본을 읽지 않는다", async () => {
      mocks.user.mockResolvedValue(caller(["admin"]));
      mocks.directory.mockReturnValue({ complete: true, entries: { c1: { name: "이름-c1" } } });
      const body = await (await GET(request("c1,ghost"))).json();
      expect(body.clientIds).toEqual(["c1"]);
      expect(mocks.clientMonth.mock.calls.map((call) => call[1])).toEqual(["c1"]);
      expect(mocks.getAll).not.toHaveBeenCalled();
    });

    it("요약이 조각이면 원본으로 — 없는 대상자·지운 대상자는 뺀다(다른 역할 경로와 같은 활성 범위)", async () => {
      mocks.user.mockResolvedValue(caller(["admin"]));
      mocks.directory.mockReturnValue({ entries: { c1: { name: "이름-c1" } } });
      mocks.getAll.mockImplementation(async (...refs: Array<{ id: string }>) =>
        refs.map((ref) => clientSnap(ref.id, ref.id === "c1" ? { name: "이름-c1", isActive: true } : ref.id === "gone"
          ? { name: "퇴소", isActive: false }
          : undefined)));
      const body = await (await GET(request("ghost,c1,gone"))).json();
      expect(body.clientIds).toEqual(["c1"]);
      expect(mocks.clientMonth.mock.calls.map((call) => call[1])).toEqual(["c1"]);
    });

    it("남는 대상자가 없으면 캐시를 부르지 않는다", async () => {
      mocks.user.mockResolvedValue(caller(["admin"]));
      mocks.directory.mockReturnValue({ complete: true, entries: {} });
      const body = await (await GET(request("ghost-1,ghost-2"))).json();
      expect(body).toEqual({ schedules: [], clientIds: [] });
      expect(mocks.clientMonth).not.toHaveBeenCalled();
    });
  });

  describe("쿼리 파싱(공용 파서로 옮기기 전 고정 — A3-042)", () => {
    it.each([
      ["슬래시", "c1,a/b"],
      ["상위 경로", "c1,.."],
      ["예약 id", "__x__"],
      ["31명", Array.from({ length: 31 }, (_, index) => `c${index}`).join(",")],
    ])("%s는 400 invalid-report-params이고 캐시를 건드리지 않는다", async (_label, ids) => {
      mocks.user.mockResolvedValue(caller(["admin"]));
      const response = await GET(request(ids));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid-report-params" });
      expect(mocks.clientMonth).not.toHaveBeenCalled();
    });

    it("공백을 다듬고 빈 칸·중복을 버린다 — 30명까지", async () => {
      mocks.user.mockResolvedValue(caller(["admin"]));
      const response = await GET(request(" c1 ,c1,,c2"));
      expect(response.status).toBe(200);
      expect((await response.json()).clientIds).toEqual(["c1", "c2"]);
      const full = await GET(request(Array.from({ length: 30 }, (_, index) => `c${index}`).join(",")));
      expect(full.status).toBe(200);
    });

    it("기간이 틀리면 400", async () => {
      mocks.user.mockResolvedValue(caller(["admin"]));
      const response = await GET(new NextRequest("https://example.test/api/schedules/by-clients?year=2019&month=1&clientIds=c1", {
        headers: { Authorization: "Bearer token" },
      }));
      expect(response.status).toBe(400);
    });
  });

  it("지원인력 전용 계정은 쓸 수 없다", async () => {
    mocks.user.mockResolvedValue(caller(["worker"]));
    expect((await GET(request("c1"))).status).toBe(403);
  });
});
