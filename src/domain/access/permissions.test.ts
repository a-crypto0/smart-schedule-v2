// src/domain/access/permissions.test.ts
import { describe, expect, it } from "vitest";
import type { AppUser, Client } from "@/types";
import {
  getAssignedClients,
  getCalendarSelectAllClientIds,
  getDefaultClientScope,
  getValidationClientScope,
  getViewableClients,
  getCalendarClientScope,
  historicalCacheKey,
  isAssignedToClient,
  staffCanViewClient,
  staffClientMutationError,
  staffLinkedToWorker,
  mergeClientSources,
} from "@/domain/access/permissions";

const admin = { uid: "admin-1", role: "admin" } as AppUser;
const staff = { uid: "staff-1", role: "staff" } as AppUser;
const worker = { uid: "worker-1", role: "worker" } as AppUser;
const clients = [
  { id: "assigned", assignedStaffIds: ["staff-1", "worker-1"] },
  { id: "other", assignedStaffIds: [] },
] as Client[];

describe("permission helpers", () => {
  it("allows administrators to edit clients without assignment", () => {
    expect(isAssignedToClient(admin, "other", clients)).toBe(true);
    expect(getAssignedClients(admin, clients)).toEqual(clients);
  });

  it("keys historical schedule caches by user and role", () => {
    expect(historicalCacheKey(admin, 2026, 6)).not.toBe(historicalCacheKey(worker, 2026, 6));
  });

  it("keeps staff subscriptions assigned by default but allows explicit read scope", () => {
    expect(getDefaultClientScope(staff, clients)).toEqual(["assigned"]);
    expect(getDefaultClientScope(admin, clients)).toBeNull();
  });

  it("never returns an unscoped calendar range — no selection means no query", () => {
    // ⚠️ 달력은 대상자를 고르기 전에 근무를 그리지 않는다. 예전에는 여기서 null(무스코프)이
    // 나와 admin·coach가 월 전체를 읽고 통째로 버렸다 — 최대 단일 소비원이었다.
    const coach = { uid: "coach-1", role: "coach", roles: ["coach"] } as AppUser;
    expect(getCalendarClientScope(admin, clients, [])).toEqual([]);
    expect(getCalendarClientScope(staff, clients, [])).toEqual([]);
    expect(getCalendarClientScope(coach, clients, [])).toEqual([]);
    // 고르면 그 대상자만.
    expect(getCalendarClientScope(admin, clients, ["other"])).toEqual(["other"]);
    expect(getCalendarClientScope(staff, clients, ["other"])).toEqual(["other"]);
    expect(getCalendarClientScope(coach, clients, ["assigned"])).toEqual(["assigned"]);
  });

  it("keeps a pure support worker on assigned clients (no client picker in that UI)", () => {
    expect(getCalendarClientScope(worker, clients, [])).toEqual(["assigned"]);
    // 겸직으로 상급 뷰어 권한이 있으면 선택 UI를 쓰므로 선택을 따른다.
    const staffWorker = { uid: "staff-1", role: "staff", roles: ["staff", "worker"] } as AppUser;
    expect(getCalendarClientScope(staffWorker, clients, [])).toEqual([]);
  });

  it("scopes a coach+worker to the clients actually opened (무스코프 아님)", () => {
    const coachWorker = { uid: "worker-1", role: "coach", roles: ["coach", "worker"] } as AppUser;
    // ⚠️ 예전에는 null(센터 전체)이었다. 지금은 **로드된 대상자**뿐이다 —
    // 주거코치는 검색으로 하나씩 열고, rules에서도 clients 전체 접근을 뺐다.
    expect(getDefaultClientScope(coachWorker, clients)).toEqual(["assigned", "other"]);
  });

  it("limits calendar select-all to a social worker's assigned clients", () => {
    expect(getCalendarSelectAllClientIds(staff, clients)).toEqual(["assigned"]);
    expect(getCalendarSelectAllClientIds(admin, clients)).toEqual(["assigned", "other"]);
  });

  it("keeps administrator scope when an administrator also has the staff role", () => {
    const adminStaff = { uid: "admin-1", role: "admin", roles: ["admin", "staff"] } as AppUser;
    expect(getCalendarSelectAllClientIds(adminStaff, clients)).toEqual(["assigned", "other"]);
  });
});

describe("team-scoped viewing (getViewableClients)", () => {
  const staffWithTeam = { uid: "staff-2", role: "staff", roles: ["staff"], teams: ["1팀"] } as AppUser;
  const teamClients = [
    { id: "a", assignedStaffIds: ["staff-3"], team: "1팀" },      // 팀만
    { id: "b", assignedStaffIds: [], team: "2팀" },               // 타 팀
    { id: "c", assignedStaffIds: ["staff-2"], team: "2팀" },      // 담당(팀 외)
  ] as Client[];

  it("lets a social worker view their team's clients plus assigned off-team clients", () => {
    expect(getViewableClients(staffWithTeam, teamClients).map((c) => c.id).sort()).toEqual(["a", "c"]);
  });

  it("falls back to assigned-only when a social worker has no teams", () => {
    const noTeamStaff = { uid: "staff-2", role: "staff" } as AppUser;
    expect(getViewableClients(noTeamStaff, teamClients).map((c) => c.id)).toEqual(["c"]);
  });

  it("gives admin all clients regardless of team", () => {
    expect(getViewableClients(admin, teamClients).map((c) => c.id)).toEqual(["a", "b", "c"]);
  });
});

describe("getValidationClientScope", () => {
  const teamClients = [
    { id: "a", assignedStaffIds: ["staff-3"], team: "1팀" },
    { id: "b", assignedStaffIds: [], team: "2팀" },
    { id: "c", assignedStaffIds: ["staff-2"], team: "2팀" },
  ] as Client[];

  it("returns null for admin only — coach는 편집하지 않으므로 빈 스코프", () => {
    // admin은 rules가 전체 읽기를 허용하므로 스코프를 걸 이유가 없다.
    expect(getValidationClientScope({ uid: "a1", role: "admin", roles: ["admin"] } as AppUser, teamClients)).toBeNull();
    // 주거코치는 근무를 편집하지 않는다 — 검증 조회 자체가 필요 없고 rules도 막는다.
    expect(getValidationClientScope({ uid: "c1", role: "coach", roles: ["coach"] } as AppUser, teamClients)).toEqual([]);
  });

  it("matches the rules read scope for staff (담당 ∪ 팀)", () => {
    const staffWithTeam = { uid: "staff-2", role: "staff", roles: ["staff"], teams: ["1팀"] } as AppUser;
    expect(getValidationClientScope(staffWithTeam, teamClients)?.sort()).toEqual(["a", "c"]);
  });

  it("ignores the calendar filter — validation must see the whole readable range", () => {
    // getCalendarClientScope와의 핵심 차이: 화면에서 대상자 한 명만 골라도 좁아지지 않는다.
    const staff = { uid: "staff-2", role: "staff", roles: ["staff"], teams: ["1팀"] } as AppUser;
    expect(getCalendarClientScope(staff, teamClients, ["c"])).toEqual(["c"]);
    expect(getValidationClientScope(staff, teamClients)?.sort()).toEqual(["a", "c"]);
  });

  it("scopes a worker to assigned clients and returns an empty scope for no user", () => {
    const worker = { uid: "staff-2", role: "worker", roles: ["worker"] } as AppUser;
    expect(getValidationClientScope(worker, teamClients)).toEqual(["c"]);
    expect(getValidationClientScope(null, teamClients)).toEqual([]);
  });
});

describe("staffCanViewClient — rules·구독·서버가 함께 보는 술어", () => {
  const user = { uid: "staff-1", teams: ["1팀"] };

  it("담당이면 팀이 달라도 볼 수 있다", () => {
    // 이 케이스가 A5의 핵심이다 — 구독이 팀만 보던 시절 이 대상자가 통째로 사라졌다.
    expect(staffCanViewClient(user, { assignedStaffIds: ["staff-1"], team: "2팀" })).toBe(true);
  });

  it("담당이 아니어도 같은 팀이면 볼 수 있다", () => {
    expect(staffCanViewClient(user, { assignedStaffIds: [], team: "1팀" })).toBe(true);
  });

  it("담당도 아니고 팀도 다르면 볼 수 없다", () => {
    expect(staffCanViewClient(user, { assignedStaffIds: ["staff-9"], team: "2팀" })).toBe(false);
  });

  it("팀이 없는 대상자는 담당일 때만 볼 수 있다", () => {
    expect(staffCanViewClient(user, { assignedStaffIds: ["staff-1"] })).toBe(true);
    expect(staffCanViewClient(user, { assignedStaffIds: [] })).toBe(false);
  });

  it("팀 미설정 사회복지사는 담당만 본다", () => {
    expect(staffCanViewClient({ uid: "staff-1" }, { assignedStaffIds: [], team: "1팀" })).toBe(false);
    expect(staffCanViewClient({ uid: "staff-1" }, { assignedStaffIds: ["staff-1"] })).toBe(true);
  });
});

describe("mergeClientSources — 축을 나눠 구독한 결과 합치기", () => {
  const client = (id: string, name: string): Client => ({
    id, name, assignedStaffIds: [], isActive: true, createdAt: "",
  });

  it("두 축에 모두 걸린 대상자를 한 번만 내보낸다", () => {
    const both = client("a", "가대상");
    expect(mergeClientSources([[both], [both]]).map((c) => c.id)).toEqual(["a"]);
  });

  it("이름순으로 정렬한다 — 축 순서가 목록 순서를 흔들지 않는다", () => {
    const merged = mergeClientSources([
      [client("z", "하대상")],
      [client("a", "가대상"), client("m", "마대상")],
    ]);
    expect(merged.map((c) => c.name)).toEqual(["가대상", "마대상", "하대상"]);
  });

  it("빈 축을 섞어도 문제없다 — 아직 도착하지 않은 축은 빈 배열이다", () => {
    expect(mergeClientSources([[], [client("a", "가대상")], []]).map((c) => c.id)).toEqual(["a"]);
  });
});

// 사용자 결정 2026-11-25: 사회복지사에게 지운(비활성) 대상자는 없는 대상자다 — 고치거나 지우려 해도 같은 답(`client-not-found`).
describe("staffLinkedToWorker — 사회복지사가 다룰 지원인력(설계 D3-05)", () => {
  const shared = { isActive: true, assignedStaffIds: ["staff-1", "w1"] };

  it("활성 대상자를 함께 담당하면 이어진다", () => {
    expect(staffLinkedToWorker("staff-1", "w1", [{ isActive: true, assignedStaffIds: ["staff-1"] }, shared])).toBe(true);
  });

  it.each([
    ["함께 맡은 대상자가 없다", [{ isActive: true, assignedStaffIds: ["staff-1", "w2"] }, { isActive: true, assignedStaffIds: ["staff-2", "w1"] }]],
    ["지운(비활성) 대상자로만 이어졌다", [{ ...shared, isActive: false }]],
    ["활성 표시가 없는 옛 문서로만 이어졌다", [{ assignedStaffIds: ["staff-1", "w1"] }]],
    ["대상자가 없다", []],
  ])("%s면 이어지지 않는다", (_label, clients) => {
    expect(staffLinkedToWorker("staff-1", "w1", clients)).toBe(false);
  });
});

describe("staffClientMutationError — 이미 있는 대상자의 데이터를 고칠 때", () => {
  const STAFF_EDITOR = { uid: "staff-1", role: "staff" as const };
  const ADMIN_EDITOR = { uid: "admin-1", role: "admin" as const };

  it.each([
    ["담당인 활성 대상자", { isActive: true, assignedStaffIds: ["staff-1"] }, null],
    ["담당 밖 활성 대상자", { isActive: true, assignedStaffIds: ["staff-2"] }, "unassigned-client"],
    ["담당인 지운 대상자", { isActive: false, assignedStaffIds: ["staff-1"] }, "client-not-found"],
    // 범위(담당)를 먼저 본다 — 범위 밖이면 지웠는지가 드러나지 않는다(설계 D3-05).
    ["담당 밖 지운 대상자 — 지웠는지 드러나지 않는다", { isActive: false, assignedStaffIds: ["staff-2"] }, "unassigned-client"],
    ["활성 표시가 없는 문서", { assignedStaffIds: ["staff-1"] }, "client-not-found"],
    ["없는 대상자 — 범위 밖", undefined, "unassigned-client"],
  ] as const)("사회복지사 — %s → %s", (_label, client, expected) => {
    expect(staffClientMutationError(STAFF_EDITOR, client as { isActive?: boolean; assignedStaffIds?: string[] } | undefined)).toBe(expected);
  });

  it("관리자는 보지 않는다 — 지운 대상자의 정리는 관리자가 한다", () => {
    expect(staffClientMutationError(ADMIN_EDITOR, { isActive: false, assignedStaffIds: [] })).toBeNull();
    expect(staffClientMutationError(ADMIN_EDITOR, undefined)).toBeNull();
  });
});
