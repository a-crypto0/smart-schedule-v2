// src/domain/access/assignmentFilters.test.ts
// "담당 대상자만 / 대상자에 배정된 인력만 / 볼 수 있는 근무만" 거르는 식이 화면 여러 곳에 인라인으로 복제돼 있었다(B1-003 · A5-054).
// 역할 × 겸직마다 각 자리의 기대값을 먼저 고정하고(아래 `SITES` — 옮기기 전 식 그대로), 정본 함수가 같은 값을 내는지 본다.
// 의미가 다른 자리(달력 '내 담당' 단추, 대상자 목록·패턴의 getAssignedClients)는 따로 두고 이유를 적는다.
import { describe, expect, it } from "vitest";
import {
  filterSchedulesForUser,
  getAssignableClients,
  getAssignableWorkers,
  getAssignedClients,
  getViewableClients,
} from "@/domain/access/permissions";
import { canReadAllClients, hasRole, isWorkerOnlyUser } from "@/domain/access/roles";
import type { AppUser, Client, Schedule, UserRole, Worker } from "@/types";

const UID = "u1";

function user(roles: UserRole[], teams?: string[]): AppUser {
  return { uid: UID, role: roles[0], roles, ...(teams && { teams }), isActive: true } as AppUser;
}

const ROLE_CASES: Array<[string, AppUser | null]> = [
  ["admin", user(["admin"])],
  ["staff", user(["staff"], ["A팀"])],
  ["worker", user(["worker"])],
  ["coach", user(["coach"])],
  ["staff+admin", user(["staff", "admin"])],
  ["staff+worker", user(["staff", "worker"])],
  ["coach+staff", user(["coach", "staff"])],
  ["coach+worker", user(["coach", "worker"])],
  ["admin+worker", user(["admin", "worker"])],
  ["로그아웃", null],
];

const clients = [
  { id: "mine", name: "담당", assignedStaffIds: [UID, "w1"], team: "B팀" },
  { id: "team", name: "같은 팀", assignedStaffIds: ["w2"], team: "A팀" },
  { id: "other", name: "다른", assignedStaffIds: [] },
] as unknown as Client[];

const ids = (list: Array<{ id: string }>) => list.map((entry) => entry.id);

/** 옮기기 전 각 자리의 대상자 식 — 옮긴 뒤에도 이 값이 기대값이다. */
const SITES = {
  // BulkSchedulePanel·ScheduleModal·TodoModal의 availableClients(셋이 글자까지 같았다).
  editorChoices: (u: AppUser | null) =>
    (hasRole(u, "staff") && !hasRole(u, "admin") ? clients.filter((c) => c.assignedStaffIds?.includes(u!.uid!)) : clients),
  // UnifiedCalendar의 importClients(CSV 가져오기 — 편집 권한이 있을 때만 열린다).
  importClients: (u: AppUser | null) =>
    (hasRole(u, "admin") ? clients : clients.filter((client) => client.assignedStaffIds?.includes(u?.uid ?? ""))),
};

describe("getAssignableClients — 근무·할 일을 새로 넣을 수 있는 대상자 (B1-003)", () => {
  const EXPECTED: Record<string, string[]> = {
    admin: ["mine", "team", "other"],
    staff: ["mine"],
    worker: ["mine", "team", "other"],
    coach: ["mine", "team", "other"],
    "staff+admin": ["mine", "team", "other"],
    "staff+worker": ["mine"],
    "coach+staff": ["mine"],
    "coach+worker": ["mine", "team", "other"],
    "admin+worker": ["mine", "team", "other"],
    로그아웃: ["mine", "team", "other"],
  };

  it.each(ROLE_CASES)("%s — 일괄 작성·근무 창·할 일 창이 같은 값", (name, u) => {
    expect(ids(SITES.editorChoices(u))).toEqual(EXPECTED[name]);
    expect(ids(getAssignableClients(u, clients))).toEqual(EXPECTED[name]);
  });

  it.each(ROLE_CASES.filter(([, u]) => hasRole(u, "admin") || hasRole(u, "staff")))(
    "%s — CSV 가져오기(편집 권한자만 열린다)도 같은 값",
    (name, u) => {
      expect(ids(SITES.importClients(u))).toEqual(EXPECTED[name]);
    },
  );

  it("CSV 가져오기 식은 편집 권한이 없는 역할에서만 다르다 — 그 역할에게는 패널이 열리지 않는다(canWrite)", () => {
    const differing = ROLE_CASES
      .filter(([, u]) => JSON.stringify(ids(SITES.importClients(u))) !== JSON.stringify(ids(SITES.editorChoices(u))))
      .map(([name]) => name);
    expect(differing).toEqual(["worker", "coach", "coach+worker", "로그아웃"]);
  });

  it("getAssignedClients(담당 축 조회 범위)와는 의미가 다르다 — 주거코치 겸직·지원인력에서 갈린다", () => {
    const differing = ROLE_CASES
      .filter(([, u]) => JSON.stringify(ids(getAssignedClients(u, clients))) !== JSON.stringify(ids(SITES.editorChoices(u))))
      .map(([name]) => name);
    // getAssignedClients는 coach에게 전체를, worker에게 담당을, 로그아웃에게 빈 목록을 준다.
    expect(differing).toEqual(["worker", "coach+staff", "로그아웃"]);
  });
});

describe("getAssignableWorkers — 대상자에 배정된 지원인력 (B1-003 · A5-020)", () => {
  const workers = [
    { id: "w2", name: "나" }, { id: "w1", name: "가" }, { id: "w3", name: "다" },
  ] as unknown as Worker[];

  /** BulkSchedulePanel·ScheduleModal·PatternModal의 availableWorkers(정렬 전) — 셋이 같은 식이었다. */
  const before = (client: Client | undefined) =>
    (client?.assignedStaffIds ? workers.filter((w) => client.assignedStaffIds?.includes(w.id)) : workers);

  it("대상자를 고르기 전에는 모든 인력, 고르면 배정된 인력만", () => {
    expect(ids(before(undefined))).toEqual(["w2", "w1", "w3"]);
    expect(ids(getAssignableWorkers(undefined, workers))).toEqual(["w2", "w1", "w3"]);
    for (const client of clients) {
      expect(ids(getAssignableWorkers(client, workers))).toEqual(ids(before(client)));
    }
    expect(ids(getAssignableWorkers(clients[0], workers))).toEqual(["w1"]);
    expect(ids(getAssignableWorkers(clients[2], workers))).toEqual([]);
  });

  it("담당 목록이 아예 없는 옛 대상자 문서는 서버처럼 아무도 배정할 수 없다(A5-020)", () => {
    // 서버는 `assignedStaffIds?.includes(workerId)`가 거짓이면 공백 아닌 인력을 모두 거부한다(invalid-assignment).
    // 예전 화면은 이때 전체 인력을 보여 줘, 고른 인력이 저장에서 이유 없이 거부됐다.
    const legacy = { id: "legacy", name: "옛 문서" } as unknown as Client;
    expect(ids(before(legacy))).toEqual(["w2", "w1", "w3"]);
    expect(ids(getAssignableWorkers(legacy, workers))).toEqual([]);
  });
});

describe("filterSchedulesForUser — 역할별로 볼 수 있는 근무 (A5-054)", () => {
  const schedules = [
    { id: "s-mine", clientId: "mine", workerId: "w1" },
    { id: "s-team", clientId: "team", workerId: UID },
    { id: "s-other", clientId: "other", workerId: "w9" },
  ] as unknown as Schedule[];

  /** useCalendarViewModel의 authFilteredSchedules · useScenarioActions의 복제 원본 — 두 곳이 같은 분기였다. */
  const before = (u: AppUser | null) => {
    if (!u) return [];
    if (canReadAllClients(u)) return schedules;
    if (isWorkerOnlyUser(u)) return schedules.filter((s) => s.workerId === u.uid);
    const viewableIds = new Set(getViewableClients(u, clients).map((c) => c.id));
    return schedules.filter((s) => viewableIds.has(s.clientId));
  };

  const EXPECTED: Record<string, string[]> = {
    admin: ["s-mine", "s-team", "s-other"],
    staff: ["s-mine", "s-team"],
    worker: ["s-team"],
    coach: ["s-mine", "s-team", "s-other"],
    "staff+admin": ["s-mine", "s-team", "s-other"],
    "staff+worker": ["s-mine"],
    // 주거코치 겸직은 getViewableClients가 "로드된 목록 전체"를 준다 — 로드 자체가 rules 범위라 그대로 둔다.
    "coach+staff": ["s-mine", "s-team", "s-other"],
    "coach+worker": ["s-mine", "s-team", "s-other"],
    "admin+worker": ["s-mine", "s-team", "s-other"],
    로그아웃: [],
  };

  it.each(ROLE_CASES)("%s", (name, u) => {
    expect(ids(before(u))).toEqual(EXPECTED[name]);
    expect(ids(filterSchedulesForUser(u, schedules, clients))).toEqual(EXPECTED[name]);
  });
});
