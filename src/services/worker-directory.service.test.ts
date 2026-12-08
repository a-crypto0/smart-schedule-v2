// src/services/worker-directory.service.test.ts
// 인력 디렉터리 요약의 **조각 문서 방어**와 **자가 치유 요청 조건**을 고정한다.
//
// 여기가 틀리면 두 방향 모두로 아프다.
//  ① 조각을 전체로 믿으면 → 지원인력 목록이 비어 근무 배정이 막힌다(조용히).
//  ② rules 미배포처럼 고칠 수 없는 실패에 재생성을 계속 요청하면 → 절감하려던 읽기를 더 태운다.
import { beforeEach, describe, expect, it, vi } from "vitest";

type DocSnap = { data: () => Record<string, unknown> | undefined };
type SnapHandler = (snap: DocSnap) => void;
type ErrHandler = (err: unknown) => void;

const state = vi.hoisted(() => ({
  docHandler: null as SnapHandler | null,
  docError: null as ErrHandler | null,
  usersQueries: 0,
  rebuildRequests: 0,
}));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  doc: vi.fn((_db, name: string, id: string) => ({ kind: "doc", name, id })),
  query: vi.fn((ref) => ref),
  where: vi.fn(() => ({ kind: "where" })),
  orderBy: vi.fn(() => ({ kind: "orderBy" })),
  getCountFromServer: vi.fn(),
  onSnapshot: vi.fn((ref: { kind?: string }, next: SnapHandler, error: ErrHandler) => {
    if (ref.kind === "doc") {
      state.docHandler = next;
      state.docError = error;
    } else {
      // users 폴백 쿼리 — 이게 걸렸다는 건 요약을 채택하지 않았다는 뜻이다.
      state.usersQueries += 1;
    }
    return () => {};
  }),
}));

vi.mock("./directory.service", () => ({
  requestDerivedDocRebuild: () => { state.rebuildRequests += 1; },
}));

import { subscribeWorkers } from "./worker-directory.service";

/** 문서 스냅샷을 흉내낸다. `data()`가 undefined면 문서가 없는 상태다. */
function emitDoc(data: Record<string, unknown> | undefined) {
  state.docHandler?.({ data: () => data });
}

/** users 목록을 읽을 수 있는 관리자 화면의 호출 모양. */
const ADMIN = { usersFallback: true };

describe("subscribeWorkers — 요약 채택 조건 (관리자: users 폴백 있음)", () => {
  beforeEach(() => {
    state.docHandler = null;
    state.docError = null;
    state.usersQueries = 0;
    state.rebuildRequests = 0;
  });

  it("요약이 없으면 users로 폴백하고 재생성을 요청한다", () => {
    subscribeWorkers(() => {}, ADMIN);
    emitDoc(undefined);
    expect(state.usersQueries).toBe(1);
    expect(state.rebuildRequests).toBe(1);
  });

  it("조각 요약(표시 없음)도 채택하지 않는다 — 이게 이 테스트의 요점", () => {
    // 관리자가 계정 1건만 수정해도 merge가 이런 문서를 만든다.
    subscribeWorkers(() => {}, ADMIN);
    emitDoc({ entries: { w1: { name: "가", roles: ["worker"] } }, updatedAt: "2026-08-25" });
    expect(state.usersQueries).toBe(1);
    expect(state.rebuildRequests).toBe(1);
  });

  it("완전한 요약이면 폴백도 재생성 요청도 하지 않는다", () => {
    const received: Array<{ id: string }> = [];
    subscribeWorkers((workers) => received.push(...workers), ADMIN);
    emitDoc({ entries: { w1: { name: "가", roles: ["worker"] } }, complete: true });
    expect(state.usersQueries).toBe(0);
    expect(state.rebuildRequests).toBe(0);
    expect(received.map((w) => w.id)).toEqual(["w1"]);
  });

  it("읽기 실패(rules 미배포·오프라인)에는 폴백만 하고 재생성을 요청하지 않는다", () => {
    // 재생성으로 고쳐지지 않는 실패다 — 매 세션 요청이 나가면 읽기만 더 태운다.
    subscribeWorkers(() => {}, ADMIN);
    state.docError?.({ code: "permission-denied" });
    expect(state.usersQueries).toBe(1);
    expect(state.rebuildRequests).toBe(0);
  });

  it("조각 → 완전으로 바뀌면 폴백이 풀린다 (자가 치유가 끝나는 지점)", () => {
    const received: Array<{ id: string }> = [];
    subscribeWorkers((workers) => { received.length = 0; received.push(...workers); }, ADMIN);
    emitDoc({ entries: { w1: { name: "가", roles: ["worker"] } } });
    expect(state.usersQueries).toBe(1);
    emitDoc({ entries: { w1: { name: "가", roles: ["worker"] }, w2: { name: "나", roles: ["coach"] } }, complete: true });
    expect(received.map((w) => w.id).sort()).toEqual(["w1", "w2"]);
  });
});

// 사회복지사·주거코치는 users를 읽을 수 없다(rules: users 목록은 admin만 — B5-003). 폴백 쿼리를 걸면
// 쿼리 전체가 거부돼 '실시간으로 불러오지 못했습니다' 토스트만 뜬다. 요약 재생성을 기다린다.
describe("subscribeWorkers — 관리자가 아닌 화면 (users 폴백 없음)", () => {
  beforeEach(() => {
    state.docHandler = null;
    state.docError = null;
    state.usersQueries = 0;
    state.rebuildRequests = 0;
  });

  it("요약이 없거나 조각이면 users를 구독하지 않고 재생성만 요청한다 — 조각은 목록으로 내보내지 않는다", () => {
    const calls: Array<Array<{ id: string }>> = [];
    subscribeWorkers((workers) => calls.push(workers));
    emitDoc(undefined);
    emitDoc({ entries: { w1: { name: "가", roles: ["worker"] } } });
    expect(state.usersQueries).toBe(0);
    expect(state.rebuildRequests).toBe(2);
    expect(calls).toEqual([]);
  });

  it("재생성이 끝나 요약이 완전해지면 그 스냅샷으로 목록이 채워진다", () => {
    const received: Array<{ id: string }> = [];
    subscribeWorkers((workers) => { received.length = 0; received.push(...workers); }, { usersFallback: false });
    emitDoc({ entries: { w1: { name: "가", roles: ["worker"] } } });
    emitDoc({ entries: { w1: { name: "가", roles: ["worker"] }, w2: { name: "나", roles: ["coach"] } }, complete: true });
    expect(state.usersQueries).toBe(0);
    expect(received.map((w) => w.id).sort()).toEqual(["w1", "w2"]);
  });

  it("요약 읽기가 실패해도 users로 폴백하지 않는다", () => {
    subscribeWorkers(() => {});
    state.docError?.({ code: "permission-denied" });
    expect(state.usersQueries).toBe(0);
    expect(state.rebuildRequests).toBe(0);
  });
});
