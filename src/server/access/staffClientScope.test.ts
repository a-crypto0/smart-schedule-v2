// src/server/access/staffClientScope.test.ts
// 사회복지사 열람 범위(현황 이월 응답을 좁히는 데 쓴다) — 활성 대상자의 담당 ∪ 팀.
//
// 가짜 db는 쿼리 조건(==·array-contains·in)을 메모리 문서에 그대로 적용한다. 그래서 조건을 빼먹으면
// 실제 Firestore처럼 그 문서가 결과에 섞이고, 이 테스트가 그것을 잡는다.
import { describe, expect, it } from "vitest";
import type { Firestore } from "@/server/firebase/firestore";
import { readStaffVisibleClientIds } from "./staffClientScope";

type Filter = [field: string, op: string, value: unknown];

function matches(actual: unknown, op: string, value: unknown): boolean {
  if (op === "==") return actual === value;
  if (op === "array-contains") return Array.isArray(actual) && actual.includes(value);
  if (op === "in") return Array.isArray(value) && value.includes(actual);
  throw new Error(`unsupported op ${op}`);
}

function fakeDb(docs: Record<string, Record<string, unknown>>): Firestore {
  const query = (filters: Filter[]) => ({
    where: (field: string, op: string, value: unknown) => query([...filters, [field, op, value]]),
    get: async () => ({
      docs: Object.entries(docs)
        .filter(([, data]) => filters.every(([field, op, value]) => matches(data[field], op, value)))
        .map(([id, data]) => ({ id, data: () => data })),
    }),
  });
  return {
    collection: (name: string) => {
      if (name !== "clients") throw new Error(`unexpected collection ${name}`);
      return query([]);
    },
  } as unknown as Firestore;
}

const DOCS = {
  assigned: { assignedStaffIds: ["staff-1"], team: "2팀", isActive: true },
  team: { assignedStaffIds: [], team: "1팀", isActive: true },
  other: { assignedStaffIds: ["staff-9"], team: "2팀", isActive: true },
  // soft-delete는 assignedStaffIds·team을 지우지 않는다.
  deletedAssigned: { assignedStaffIds: ["staff-1"], team: "2팀", isActive: false },
  deletedTeam: { assignedStaffIds: [], team: "1팀", isActive: false },
};

describe("readStaffVisibleClientIds", () => {
  it("활성 대상자의 담당 ∪ 팀을 모은다", async () => {
    const ids = await readStaffVisibleClientIds(fakeDb(DOCS), { uid: "staff-1", teams: ["1팀"] });
    expect([...ids].sort()).toEqual(["assigned", "team"]);
  });

  it("지운 대상자는 담당·팀이 남아 있어도 빠진다 — rules가 이전 담당자에게 닫은 대상자다(B5-012)", async () => {
    // 이 조건이 없으면 이전 담당·팀 사회복지사가 지운 대상자의 월별 사용량을 계속 받는다.
    const ids = await readStaffVisibleClientIds(fakeDb(DOCS), { uid: "staff-1", teams: ["1팀"] });
    expect(ids.has("deletedAssigned")).toBe(false);
    expect(ids.has("deletedTeam")).toBe(false);
  });

  it("팀이 없으면 담당 축만 본다", async () => {
    const ids = await readStaffVisibleClientIds(fakeDb(DOCS), { uid: "staff-1" });
    expect([...ids]).toEqual(["assigned"]);
  });
});
