// src/services/todo.service.test.ts
// 지원인력의 할 일 구독은 `visibleToWorkers == true`를 함께 건다(B5-013). rules는 필터가 아니라 거부기라,
// 조건 없이 물으면 담당 대상자에 사회복지사 전용 할 일이 한 건만 있어도 홈·근무표의 할 일 쿼리가 통째로 거부된다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";

interface Constraint { field: string; op: string; value: unknown }

const state = vi.hoisted(() => ({ queries: [] as Constraint[][] }));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  query: vi.fn((ref: object, ...constraints: Constraint[]) => ({ ...ref, constraints })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
  orderBy: vi.fn((field: string) => ({ field: `orderBy:${field}`, op: "", value: null })),
  onSnapshot: vi.fn((ref: { constraints: Constraint[] }) => {
    state.queries.push(ref.constraints);
    return () => {};
  }),
}));

import { subscribeTodosByDateRangeForUser, subscribeTodosByMonthForUser } from "./todo.service";

const user = (roles: AppUser["roles"]): AppUser => ({
  uid: "u1", loginId: "u1", name: "사용자", role: roles![0], roles, email: "", isActive: true, createdAt: "",
});

const visibilityFilter = (constraints: Constraint[]) => constraints.find((c) => c.field === "visibleToWorkers");

describe("할 일 구독 — 지원인력 공개 범위", () => {
  beforeEach(() => {
    state.queries = [];
  });

  it.each([[["worker"]], [["coach", "worker"]]] as AppUser["roles"][][])("%j는 홈·근무표 모두 공개된 할 일만 묻는다", (roles) => {
    subscribeTodosByDateRangeForUser("2026-11-10", "2026-11-10", user(roles), ["c1"], () => {});
    subscribeTodosByMonthForUser(2026, 11, user(roles), ["c1"], () => {});
    expect(state.queries).toHaveLength(2);
    for (const constraints of state.queries) {
      expect(visibilityFilter(constraints)).toEqual({ field: "visibleToWorkers", op: "==", value: true });
      expect(constraints.find((c) => c.field === "clientId")).toEqual({ field: "clientId", op: "in", value: ["c1"] });
    }
  });

  it.each([[["staff"]], [["staff", "worker"]], [["admin", "worker"]]] as AppUser["roles"][][])("%j는 사회복지사 권한으로 전부 묻는다", (roles) => {
    subscribeTodosByDateRangeForUser("2026-11-10", "2026-11-10", user(roles), ["c1"], () => {});
    for (const constraints of state.queries) expect(visibilityFilter(constraints)).toBeUndefined();
    expect(state.queries.length).toBeGreaterThan(0);
  });
});
