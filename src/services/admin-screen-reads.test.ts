// src/services/admin-screen-reads.test.ts
// 관리 화면이 **그리는 만큼만** 읽는지 — 읽기 예산 규칙 1(B4 1차 1-a).
//
//  - 가입 승인 대기(A6-022): 홈 카드·관리 개요는 인원 수와 앞 3명 이름만 쓴다 → `limit(4)` + 집계.
//  - 관리 개요의 대상자(A6-052): 숫자 두 개만 쓴다 → 집계 쿼리 2건(문서 0건).
//  - 관리자 홈의 대상자(A6-084): 이름만 쓴다 → 요약 문서 1건(`directories/clients`), 원본 ≈150건 구독 없음.
// 여기서 limit이 빠지거나 원본 구독이 돌아오면 관리자 화면 진입마다 대기 인원·대상자 수만큼 다시 읽힌다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }
type Ref = { kind: "query" | "doc"; name: string; id?: string; constraints: Constraint[] };
type DocLike = { id: string; data: () => Record<string, unknown> };

const state = vi.hoisted(() => ({
  subscriptions: [] as Array<{
    ref: { kind: string; name: string; id?: string; constraints: Constraint[] };
    next: (snap: unknown) => void;
    error: (err: unknown) => void;
    closed: boolean;
  }>,
  counts: [] as Array<{ constraints: Constraint[] }>,
  countResult: vi.fn(),
  rebuildRequests: 0,
  toasts: 0,
}));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ kind: "query", name, constraints: [] })),
  doc: vi.fn((_db, name: string, id: string) => ({ kind: "doc", name, id, constraints: [] })),
  // 실제 SDK처럼 query(query(...), ...)는 조건을 이어 붙인다.
  query: vi.fn((ref: Ref, ...constraints: Constraint[]) => ({ ...ref, constraints: [...ref.constraints, ...constraints] })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ kind: "where", field, op, value })),
  orderBy: vi.fn((field: string) => ({ kind: "orderBy", field })),
  limit: vi.fn((value: number) => ({ kind: "limit", value })),
  getCountFromServer: vi.fn(async (ref: Ref) => {
    state.counts.push({ constraints: ref.constraints });
    const count = await state.countResult(ref.constraints);
    return { data: () => ({ count }) };
  }),
  onSnapshot: vi.fn((ref: Ref, next: (snap: unknown) => void, error: (err: unknown) => void) => {
    const subscription = { ref, next, error, closed: false };
    state.subscriptions.push(subscription);
    return () => { subscription.closed = true; };
  }),
}));

vi.mock("./directory.service", () => ({
  requestDerivedDocRebuild: () => { state.rebuildRequests += 1; },
}));
vi.mock("@/utils/subscriptionError", () => ({
  notifySubscriptionError: () => { state.toasts += 1; },
}));

import { countClients, subscribeDashboardClientsForUser } from "./client.service";
import { subscribePendingApprovalSummary, type PendingApprovalSummary } from "./user.service";

const userDoc = (id: string): DocLike => ({ id, data: () => ({ name: `신청-${id}`, approvalStatus: "pending" }) });
const where = (field: string, op: string, value: unknown) => ({ kind: "where", field, op, value });

beforeEach(() => {
  state.subscriptions = [];
  state.counts = [];
  state.countResult.mockReset();
  state.rebuildRequests = 0;
  state.toasts = 0;
});

describe("가입 승인 대기 — 앞 몇 명 + 인원 수만 (A6-022)", () => {
  it("대기 문서를 limit(4)로만 듣는다 — 전부 구독하지 않는다", () => {
    subscribePendingApprovalSummary(() => {});
    expect(state.subscriptions).toHaveLength(1);
    expect(state.subscriptions[0].ref.constraints).toEqual([
      where("approvalStatus", "==", "pending"),
      { kind: "limit", value: 4 },
    ]);
  });

  it("3명 이하면 집계 없이 그대로 센다", () => {
    const received: PendingApprovalSummary[] = [];
    subscribePendingApprovalSummary((summary) => received.push(summary));
    state.subscriptions[0].next({ docs: [userDoc("a"), userDoc("b")] });
    expect(received).toEqual([{ count: 2, preview: [expect.objectContaining({ uid: "a" }), expect.objectContaining({ uid: "b" })] }]);
    expect(state.counts).toEqual([]);
  });

  it("4명 이상이면 집계 쿼리로 인원을 세고, 이름은 앞 3명만 넘긴다", async () => {
    state.countResult.mockReturnValue(27);
    const received: PendingApprovalSummary[] = [];
    subscribePendingApprovalSummary((summary) => received.push(summary));
    state.subscriptions[0].next({ docs: ["a", "b", "c", "d"].map(userDoc) });
    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0].count).toBe(27);
    expect(received[0].preview.map((user) => user.uid)).toEqual(["a", "b", "c"]);
    // 집계는 limit 없는 대기 조건 그대로다.
    expect(state.counts).toEqual([{ constraints: [where("approvalStatus", "==", "pending")] }]);
  });

  it("늦게 온 옛 집계는 새 스냅샷의 값을 덮지 않는다", async () => {
    let resolveFirst: (value: number) => void = () => {};
    state.countResult.mockReturnValueOnce(new Promise<number>((resolve) => { resolveFirst = resolve; }));
    const received: PendingApprovalSummary[] = [];
    subscribePendingApprovalSummary((summary) => received.push(summary));
    state.subscriptions[0].next({ docs: ["a", "b", "c", "d"].map(userDoc) });
    state.subscriptions[0].next({ docs: [userDoc("a")] });
    resolveFirst(30);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(received.map((summary) => summary.count)).toEqual([1]);
  });
});

describe("관리 개요의 대상자 — 집계 2건 (A6-052)", () => {
  it("활성 대상자 수와 담당 없는 활성 대상자 수를 집계로 센다(목록 구독 없음)", async () => {
    state.countResult.mockImplementation((constraints: Constraint[]) => (constraints.length === 1 ? 150 : 4));
    expect(await countClients()).toEqual({ active: 150, unassigned: 4 });
    expect(state.subscriptions).toEqual([]);
    expect(state.counts.map((count) => count.constraints)).toEqual([
      [where("isActive", "==", true)],
      [where("isActive", "==", true), where("assignedStaffIds", "==", [])],
    ]);
  });
});

describe("관리자 홈의 대상자 — 요약 1건 (A6-084)", () => {
  const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"], isActive: true } as AppUser;
  const STAFF = { uid: "staff-1", role: "staff", roles: ["staff"], isActive: true } as AppUser;
  const COMPLETE = {
    complete: true,
    entries: { c2: { name: "나대상" }, c1: { name: "가대상", team: "1팀" } },
  };

  const directory = () => state.subscriptions.find((sub) => sub.ref.kind === "doc");
  const clientQueries = () => state.subscriptions.filter((sub) => sub.ref.kind === "query" && sub.ref.name === "clients");

  it("요약 문서 하나만 듣고 이름·팀만 있는 활성 대상자를 이름순으로 넘긴다 — 원본 대상자 구독 없음", () => {
    const received: Array<Array<{ id: string; name: string }>> = [];
    subscribeDashboardClientsForUser(ADMIN, (clients) => received.push(clients));
    expect(directory()?.ref).toMatchObject({ name: "directories", id: "clients" });

    directory()!.next({ data: () => COMPLETE });

    expect(clientQueries()).toEqual([]);
    expect(received.at(-1)).toEqual([
      { id: "c1", name: "가대상", team: "1팀", isActive: true },
      { id: "c2", name: "나대상", isActive: true },
    ]);
  });

  it("요약이 없거나 조각이면 재생성을 요청하고 그동안 원본으로 — 완전해지면 원본 구독을 끊는다", () => {
    subscribeDashboardClientsForUser(ADMIN, () => {});
    directory()!.next({ data: () => ({ entries: { c1: { name: "가대상" } } }) });
    expect(state.rebuildRequests).toBe(1);
    expect(clientQueries()).toHaveLength(1);
    expect(clientQueries()[0].ref.constraints).toEqual([where("isActive", "==", true)]);

    directory()!.next({ data: () => COMPLETE });
    expect(clientQueries()[0].closed).toBe(true);
  });

  it("요약 읽기가 거부되면(rules 배포 전) 알리지 않고 원본으로 대신한다", () => {
    const onError = vi.fn();
    subscribeDashboardClientsForUser(ADMIN, () => {}, onError);
    directory()!.error(Object.assign(new Error("denied"), { code: "permission-denied" }));
    expect(clientQueries()).toHaveLength(1);
    expect(state.toasts).toBe(0);
    expect(onError).not.toHaveBeenCalled();
    expect(state.rebuildRequests).toBe(0);
  });

  it("사회복지사는 요약을 읽지 않는다(rules가 막는다) — 담당 ∪ 팀 원본 구독 그대로", () => {
    subscribeDashboardClientsForUser(STAFF, () => {});
    expect(directory()).toBeUndefined();
    expect(clientQueries().length).toBeGreaterThan(0);
  });
});
