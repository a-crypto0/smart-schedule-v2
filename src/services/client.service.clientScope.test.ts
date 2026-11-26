// src/services/client.service.clientScope.test.ts
// "이 사회복지사가 볼 수 있는 대상자"를 실제로 정하는 곳은 이 구독이다.
//
// `domain/access/permissions.ts`는 **이 구독이 준 배열을 필터할 뿐**이라, 구독이 좁으면
// 거기 있는 올바른 합집합은 죽은 코드가 된다. rules(`담당 ∪ 팀`)와 `permissions.test.ts`는
// 합집합을 정확히 고정하고 있었는데 **구현만 그렇지 않았고, 그 구현에만 테스트가 없었다.**
//
// 좁으면 두 방향으로 아프다: 담당 대상자가 달력에서 사라지고, 저장 전 겹침·한도 조회 범위
// (`getValidationClientScope`)에서도 빠진다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Client } from "@/types";

interface Constraint { field: string; op: string; value: unknown }
type QueryRef = { name: string; constraints: Constraint[] };
type DocLike = { id: string; data: () => Record<string, unknown> };

const state = vi.hoisted(() => ({
  subscriptions: [] as Array<{
    constraints: { field: string; op: string; value: unknown }[];
    emit: (docs: DocLike[]) => void;
  }>,
}));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name, constraints: [] })),
  doc: vi.fn((_db, name: string, id: string) => ({ kind: "doc", name, id })),
  query: vi.fn((ref: QueryRef, ...constraints: Constraint[]) => ({ ...ref, constraints })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
  orderBy: vi.fn(() => ({ field: "__order", op: "", value: null })),
  getCountFromServer: vi.fn(),
  onSnapshot: vi.fn((ref: QueryRef, next: (snap: { docs: DocLike[] }) => void) => {
    state.subscriptions.push({
      constraints: ref.constraints ?? [],
      emit: (docs) => next({ docs }),
    });
    return () => {};
  }),
}));

vi.mock("./directory.service", () => ({ requestDerivedDocRebuild: () => {} }));

const assigned = vi.hoisted(() => ({ subscribe: vi.fn() }));
vi.mock("./assigned-clients.service", () => ({ subscribeAssignedClients: assigned.subscribe }));

import { subscribeClientsForUser, subscribeDashboardClientsForUser } from "./client.service";

const staff = (teams: string[]): AppUser => ({
  uid: "staff-1",
  loginId: "staff-1",
  name: "이복지",
  role: "staff",
  roles: ["staff"],
  email: "staff-1@center.local",
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...(teams.length > 0 && { teams }),
});

const clientDoc = (id: string, name: string, over: Partial<Client> = {}): DocLike => ({
  id,
  data: () => ({ name, isActive: true, assignedStaffIds: [], createdAt: "", ...over }),
});

/** 제약 조건으로 어떤 축의 구독인지 알아낸다 — 호출 순서에 기대지 않는다. */
const subscriptionFor = (field: string) =>
  state.subscriptions.find((sub) => sub.constraints.some((c) => c.field === field));

beforeEach(() => {
  state.subscriptions = [];
});

describe("subscribeClientsForUser — 사회복지사 스코프", () => {
  it("팀이 설정돼 있으면 담당과 팀 **둘 다** 구독한다", () => {
    subscribeClientsForUser(staff(["1팀"]), () => {});

    // 예전에는 팀이 있으면 팀 쿼리 하나만 걸어 담당 대상자가 통째로 빠졌다.
    expect(subscriptionFor("assignedStaffIds")).toBeTruthy();
    expect(subscriptionFor("team")).toBeTruthy();
  });

  it("담당이지만 다른 팀인 대상자를 결과에 넣는다", () => {
    const received: Client[][] = [];
    subscribeClientsForUser(staff(["1팀"]), (clients) => received.push(clients));

    subscriptionFor("team")!.emit([clientDoc("b", "나대상", { team: "1팀" })]);
    // ⚠️ 이 대상자가 핵심이다 — 2팀이지만 이 사회복지사가 담당이다.
    subscriptionFor("assignedStaffIds")!.emit([
      clientDoc("c", "다대상", { team: "2팀", assignedStaffIds: ["staff-1"] }),
    ]);

    expect(received.at(-1)!.map((client) => client.id).sort()).toEqual(["b", "c"]);
  });

  it("두 축에 모두 걸린 대상자를 한 번만 내보낸다", () => {
    const received: Client[][] = [];
    subscribeClientsForUser(staff(["1팀"]), (clients) => received.push(clients));

    const both = clientDoc("a", "가대상", { team: "1팀", assignedStaffIds: ["staff-1"] });
    subscriptionFor("team")!.emit([both]);
    subscriptionFor("assignedStaffIds")!.emit([both]);

    expect(received.at(-1)!.map((client) => client.id)).toEqual(["a"]);
  });

  it("이름순으로 내보낸다 — 두 축을 합쳐도 목록 순서가 흔들리지 않는다", () => {
    const received: Client[][] = [];
    subscribeClientsForUser(staff(["1팀"]), (clients) => received.push(clients));

    subscriptionFor("team")!.emit([clientDoc("z", "하대상", { team: "1팀" })]);
    subscriptionFor("assignedStaffIds")!.emit([
      clientDoc("a", "가대상", { assignedStaffIds: ["staff-1"] }),
    ]);

    expect(received.at(-1)!.map((client) => client.name)).toEqual(["가대상", "하대상"]);
  });

  it("팀이 없으면 담당 축 하나만 구독한다 — 불필요한 리스너를 늘리지 않는다", () => {
    subscribeClientsForUser(staff([]), () => {});

    expect(state.subscriptions).toHaveLength(1);
    expect(subscriptionFor("assignedStaffIds")).toBeTruthy();
    expect(subscriptionFor("team")).toBeFalsy();
  });

  it("팀이 9개를 넘으면 브라우저 `in` 청크(9개씩)로 쪼갠다", () => {
    // MAX_TEAMS(30)가 Firestore `in` 한도(30)와 정확히 같아 여유가 0이었다.
    // 다른 `in` 사용처는 전부 청크 헬퍼를 거치는데 여기만 빠져 있었다. 브라우저 `in`은 한 헬퍼(9개씩, B5-024)로 모은다.
    const teams = Array.from({ length: 23 }, (_, index) => `${index + 1}팀`);
    subscribeClientsForUser(staff(teams), () => {});

    const teamSubs = state.subscriptions.filter((sub) =>
      sub.constraints.some((c) => c.field === "team"));
    expect(teamSubs).toHaveLength(3); // 9 + 9 + 5
    for (const sub of teamSubs) {
      const teamConstraint = sub.constraints.find((c) => c.field === "team")!;
      expect((teamConstraint.value as string[]).length).toBeLessThanOrEqual(9);
    }
  });
});

// B5-011: 지원인력은 대상자 문서를 직접 읽지 못한다(rules가 닫았다). 담당 쿼리를 걸면 거부되므로
// 서버 요약(`/api/clients/mine`)으로 받아야 한다 — 주거코치를 겸해도 같다(주거코치는 대상자를 못 읽는다).
describe("subscribeClientsForUser·subscribeDashboardClientsForUser — 지원인력", () => {
  const worker = (roles: AppUser["roles"]): AppUser => ({ ...staff([]), uid: "w1", role: roles![0], roles });

  beforeEach(() => {
    assigned.subscribe.mockReset();
    assigned.subscribe.mockImplementation((_uid: string, cb: (clients: Client[]) => void) => {
      cb([{ id: "c1", name: "가대상", isActive: true, assignedStaffIds: ["w1"], createdAt: "" }]);
      return () => {};
    });
  });

  it.each([[["worker"]], [["coach", "worker"]]] as AppUser["roles"][][])("%j는 대상자 문서 구독 없이 요약을 받는다", (roles) => {
    const received: Client[][] = [];
    subscribeClientsForUser(worker(roles), (clients) => received.push(clients));
    subscribeDashboardClientsForUser(worker(roles), (clients) => received.push(clients));

    expect(state.subscriptions).toHaveLength(0);
    expect(assigned.subscribe).toHaveBeenCalledTimes(2);
    expect(assigned.subscribe.mock.calls[0][0]).toBe("w1");
    expect(received.map((clients) => clients.map((client) => client.id))).toEqual([["c1"], ["c1"]]);
  });

  it("사회복지사를 겸하면 사회복지사 권한으로 문서를 직접 읽는다(겸직은 합집합)", () => {
    subscribeClientsForUser(worker(["staff", "worker"]), () => {});
    expect(assigned.subscribe).not.toHaveBeenCalled();
    expect(subscriptionFor("assignedStaffIds")).toBeTruthy();
  });
});
