// src/server/routes/reports/monthly-usage.test.ts
// 현황 이월(월별 사용량) 경로의 역할 행렬 — 근무를 짜는 사람(admin·staff)만 받는다(A3-003).
//
// 달력(`useCalendarData`)이 같은 술어(`canEditScheduling`)로 이 요청을 보낼지 정한다. 여기서 역할을
// 넓히거나 좁히면 화면과 어긋나 403 토스트(또는 이월 없는 현황)가 다시 생기므로 행렬로 고정한다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { canEditScheduling } from "@/domain/access/roles";
import type { UserRole } from "@/types";

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  compute: vi.fn(),
  staffVisible: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireActiveUser: mocks.user,
  getAdminDb: () => ({}),
}));
vi.mock("@/server/cache/monthlyUsageCache", () => ({ getOrComputeMonthlyUsage: mocks.compute }));
vi.mock("@/server/access/staffClientScope", () => ({ readStaffVisibleClientIds: mocks.staffVisible }));

import { GET } from "./monthly-usage";

const ENTRIES = [
  { month: "2026-09", clientId: "c-mine", service: "활동지원", hours: 10 },
  { month: "2026-09", clientId: "c-other", service: "활동지원", hours: 7 },
];

function request(query = "year=2026&through=11"): NextRequest {
  return new NextRequest(`https://example.test/api/reports/monthly-usage?${query}`, {
    headers: { Authorization: "Bearer token" },
  });
}

function actor(roles: UserRole[]) {
  return { uid: "u1", name: "사용자", role: roles[0], roles, teams: [] };
}

describe("GET /api/reports/monthly-usage — 역할 행렬", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.compute.mockResolvedValue({ entries: ENTRIES, pendingMonths: [] });
    mocks.staffVisible.mockResolvedValue(new Set(["c-mine"]));
  });

  it.each<[string, UserRole[]]>([
    ["주거코치", ["coach"]],
    ["주거코치+지원인력", ["coach", "worker"]],
    ["지원인력", ["worker"]],
  ])("%s는 받지 않는다(403) — 조직 집계를 계산하지도 않는다", async (_label, roles) => {
    mocks.user.mockResolvedValue(actor(roles));
    const response = await GET(request("year=2026&through=11&clientIds=c-mine,c-other"));
    expect(response.status).toBe(403);
    expect(mocks.compute).not.toHaveBeenCalled();
    expect(canEditScheduling({ roles })).toBe(false); // 달력도 같은 술어로 요청하지 않는다
  });

  it.each([
    ["2019년", "year=2019"],
    ["연도 없음", ""],
    ["through=0", "year=2026&through=0"],
    ["through=13", "year=2026&through=13"],
    ["through=1.5", "year=2026&through=1.5"],
    ["through=빈 값", "year=2026&through="],
  ])("쿼리가 틀리면(%s) 400 invalid-report-params — 계산하지 않는다(공용 파서로 옮기기 전 고정)", async (_label, query) => {
    mocks.user.mockResolvedValue(actor(["admin"]));
    const response = await GET(request(query));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-report-params" });
    expect(mocks.compute).not.toHaveBeenCalled();
  });

  it("through가 없으면 당월까지 묻지 않는다(undefined), 있으면 그 달 이전까지", async () => {
    mocks.user.mockResolvedValue(actor(["admin"]));
    await GET(request("year=2026"));
    expect(mocks.compute).toHaveBeenLastCalledWith(expect.anything(), 2026, false, undefined);
    await GET(request("year=2026&through=11"));
    expect(mocks.compute).toHaveBeenLastCalledWith(expect.anything(), 2026, false, 11);
  });

  it("관리자는 전체를 받는다", async () => {
    mocks.user.mockResolvedValue(actor(["admin"]));
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).entries).toEqual(ENTRIES);
    expect(mocks.compute).toHaveBeenCalledWith({}, 2026, false, 11);
  });

  it.each<[string, UserRole[]]>([
    ["사회복지사", ["staff"]],
    ["주거코치+사회복지사", ["staff", "coach"]],
  ])("%s는 담당 ∪ 팀 대상자만 받는다(clientIds로 넓힐 수 없다)", async (_label, roles) => {
    mocks.user.mockResolvedValue(actor(roles));
    const response = await GET(request("year=2026&clientIds=c-other"));
    expect(response.status).toBe(200);
    expect((await response.json()).entries.map((entry: { clientId: string }) => entry.clientId)).toEqual(["c-mine"]);
    expect(canEditScheduling({ roles })).toBe(true);
  });

  it("재계산 예산에 걸린 달(pendingMonths)을 그대로 싣는다 — 달력이 부분 결과로 이월을 계산하지 않게(A3-004)", async () => {
    mocks.compute.mockResolvedValue({ entries: ENTRIES, pendingMonths: ["2026-03", "2026-04"] });
    for (const roles of [["admin"], ["staff"]] as UserRole[][]) {
      mocks.user.mockResolvedValue(actor(roles));
      const body = await (await GET(request())).json();
      expect(body.pendingMonths).toEqual(["2026-03", "2026-04"]);
    }
  });

  it("라우트가 시간 제한을 명시한다 — 재계산을 한 달씩 순서대로 하므로 플랫폼 기본값(짧을 수 있다)에 맡기지 않는다(A3-004)", async () => {
    // 끊기면 읽기는 소비된 채 일부 달만 캐시에 남고, 화면은 실패 토스트로 끝난다.
    const route: { maxDuration?: number } = await import("@/app/api/reports/monthly-usage/route");
    expect(route.maxDuration).toBe(60);
  });

  it("강제 재계산은 관리자만 — 사회복지사의 refresh=1은 무시한다", async () => {
    mocks.user.mockResolvedValue(actor(["staff"]));
    await GET(request("year=2026&refresh=1"));
    expect(mocks.compute).toHaveBeenCalledWith({}, 2026, false, undefined);
  });

  it("관리자의 refresh=1은 강제 재계산으로 넘긴다(겸직 관리자도)", async () => {
    mocks.user.mockResolvedValue(actor(["admin", "worker"]));
    await GET(request("year=2026&refresh=1"));
    expect(mocks.compute).toHaveBeenCalledWith({}, 2026, true, undefined);
  });

  describe("겸직은 합집합 — 응답 범위와 키(A3-006)", () => {
    it("관리자+지원인력은 전체를 받고 담당 범위를 읽지 않는다", async () => {
      mocks.user.mockResolvedValue(actor(["admin", "worker"]));
      const body = await (await GET(request())).json();
      expect(body).toEqual({ entries: ENTRIES, pendingMonths: [] });
      expect(mocks.staffVisible).not.toHaveBeenCalled();
    });

    it("사회복지사+지원인력은 사회복지사 범위(담당 ∪ 팀)로 좁힌다 — 그 사용자로 범위를 읽는다", async () => {
      const user = { ...actor(["staff", "worker"]), teams: ["1팀"] };
      mocks.user.mockResolvedValue(user);
      const body = await (await GET(request())).json();
      // 사용량 항목 말고는 아무것도 싣지 않는다 — 담당 범위(대상자 id 집합)를 돌려주지 않는다.
      expect(Object.keys(body).sort()).toEqual(["entries", "pendingMonths"]);
      expect(body.entries).toEqual([ENTRIES[0]]);
      expect(mocks.staffVisible).toHaveBeenCalledWith({}, user);
    });
  });
});
