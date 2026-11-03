// src/server/routes/house-coach-shifts.test.ts
// 주거코치 근무 저장은 문서를 통째로 바꾼다(transaction.set) — 휴게 0분이 키째 남아야
// 급여가 레거시 기본값 60분을 공제하지 않는다(A6-001). 생성·수정 모두 0을 그대로 저장하는지 고정한다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Ref = { id: string; path: string };

const mocks = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  writes: [] as Array<{ path: string; data: Record<string, unknown> }>,
}));

vi.mock("@/server/firebase/admin", () => {
  let autoId = 0;
  const query = { where: () => query };
  const transaction = {
    getAll: async (...refs: Ref[]) => refs.map((ref) => {
      const data = mocks.docs.get(ref.path);
      return { id: ref.id, exists: data !== undefined, data: () => data };
    }),
    get: async () => ({ docs: [] }),
    set: (ref: Ref, data: Record<string, unknown>) => { mocks.writes.push({ path: ref.path, data }); },
    delete: () => {},
  };
  return {
    requireAdmin: async () => ({ uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"] }),
    getAdminDb: () => ({
      collection: (name: string) => ({
        doc: (id?: string) => {
          const docId = id ?? `auto-${++autoId}`;
          return { id: docId, path: `${name}/${docId}` };
        },
        where: () => query,
      }),
      runTransaction: async (fn: (tx: typeof transaction) => Promise<unknown>) => fn(transaction),
    }),
  };
});
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));
vi.mock("@/server/cache/reportCache", () => ({
  monthKeysFromCurrentAndPrevious: () => [],
  monthKeysFromDates: () => [],
  queueReportSourceBumps: () => {},
}));

import { POST } from "./house-coach-shifts";

function request(items: unknown[]): NextRequest {
  return new NextRequest("https://example.test/api/house-coach-shifts", {
    method: "POST",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
}

const workItem = {
  coachId: "coach-1",
  date: "2026-07-02",
  startTime: "09:00",
  endTime: "13:00",
  isOvernightEnd: false,
  note: "",
};

const savedShift = () => mocks.writes.find((write) => write.path.startsWith("houseCoachShifts/"))?.data;

describe("house-coach-shifts POST 휴게 0분", () => {
  beforeEach(() => {
    mocks.docs.clear();
    mocks.writes.length = 0;
    mocks.docs.set("users/coach-1", { name: "김코치", role: "coach", roles: ["coach"], isActive: true });
  });

  it("새 근무의 휴게 0분을 키째 0으로 저장한다", async () => {
    const response = await POST(request([{ ...workItem, shiftCode: "D0", breakMinutes: 0, nightBreakMinutes: 0 }]));
    expect(response.status).toBe(200);
    expect(savedShift()).toMatchObject({ shiftCode: "D0", breakMinutes: 0, nightBreakMinutes: 0 });
  });

  it("휴게 60분이던 근무를 0분으로 고치면 0이 남는다", async () => {
    mocks.docs.set("houseCoachShifts/shift-1", {
      ...workItem, coachName: "김코치", breakMinutes: 60, nightBreakMinutes: 0,
      createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z",
    });
    const response = await POST(request([{ ...workItem, id: "shift-1", breakMinutes: 0, nightBreakMinutes: 0 }]));
    expect(response.status).toBe(200);
    expect(mocks.writes.find((write) => write.path === "houseCoachShifts/shift-1")?.data)
      .toMatchObject({ breakMinutes: 0, nightBreakMinutes: 0 });
  });
});
