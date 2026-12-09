// src/server/routes/house-coach-shifts.test.ts
// 주거코치 근무 저장은 문서를 통째로 바꾼다(transaction.set) — 휴게 0분이 키째 남아야
// 급여가 레거시 기본값 60분을 공제하지 않는다(A6-001). 생성·수정 모두 0을 그대로 저장하는지 고정한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Ref = { id: string; path: string };

const mocks = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  writes: [] as Array<{ path: string; data: Record<string, unknown> }>,
  /** getAll로 읽은 문서 경로(호출 단위) — 락 문서를 어떤 순서로 읽는지 본다. */
  reads: [] as string[][],
  deletes: [] as string[],
  /** 이 값이 있으면 runTransaction이 함수를 돌리지 않고 던진다 — SDK가 경합 재시도를 다 쓴 경우. */
  transactionError: null as Error | null,
}));

vi.mock("@/server/firebase/admin", () => {
  let autoId = 0;
  const query = { where: () => query };
  const transaction = {
    getAll: async (...refs: Ref[]) => (mocks.reads.push(refs.map((ref) => ref.path)), refs).map((ref) => {
      const data = mocks.docs.get(ref.path);
      return { id: ref.id, exists: data !== undefined, data: () => data };
    }),
    get: async () => ({ docs: [] }),
    set: (ref: Ref, data: Record<string, unknown>) => { mocks.writes.push({ path: ref.path, data }); },
    delete: (ref: Ref) => { mocks.deletes.push(ref.path); },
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
      runTransaction: async (fn: (tx: typeof transaction) => Promise<unknown>) => {
        if (mocks.transactionError) throw mocks.transactionError;
        return fn(transaction);
      },
    }),
  };
});
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));
vi.mock("@/server/cache/reportCache", () => ({
  monthKeysFromCurrentAndPrevious: () => [],
  monthKeysFromDates: () => [],
  queueReportSourceBumps: () => {},
}));

import { DELETE, POST } from "./house-coach-shifts";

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

describe("house-coach-shifts 락 — 근무 저장과 같은 date-* 락(+ 저장은 주 락)을 읽고 쓰기 단계에서 지운다", () => {
  // 락 헬퍼로 옮기기 전에 고정한다(A3-040): 읽는 락(순서 포함)과 지우는 락이 같아야 한다.
  // 주 락은 저장할 근무의 (코치·주)만 — 날짜 락 뒤에 한 번에 읽는다(E39 ⑤).
  const lockReads = () => mocks.reads.filter((paths) => paths.every((path) => path.startsWith("scheduleMutationLocks/")));
  const lockDeletes = () => mocks.deletes.filter((path) => path.startsWith("scheduleMutationLocks/"));

  beforeEach(() => {
    mocks.docs.clear();
    mocks.writes.length = 0;
    mocks.reads.length = 0;
    mocks.deletes.length = 0;
    mocks.docs.set("users/coach-1", { name: "김코치", role: "coach", roles: ["coach"], isActive: true });
    mocks.docs.set("houseCoachShifts/old", {
      ...workItem, date: "2026-07-05", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, coachName: "김코치",
      createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z",
    });
    mocks.docs.set("houseCoachShifts/gone", {
      ...workItem, date: "2026-07-09", coachName: "김코치",
      createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z",
    });
  });

  it("저장 — 새 항목(자정 넘김은 익일까지)·수정 전 날짜·함께 지울 근무의 날짜, 그리고 저장할 근무의 (코치·주)", async () => {
    const response = await POST(new NextRequest("https://example.test/api/house-coach-shifts", {
      method: "POST",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [
          { ...workItem, date: "2026-07-02", startTime: "22:00", endTime: "06:00", isOvernightEnd: true },
          { ...workItem, id: "old", date: "2026-07-03" },
        ],
        deleteIds: ["gone"],
      }),
    }));
    expect(response.status).toBe(200);
    const expected = [
      "scheduleMutationLocks/date-2026-07-02",
      "scheduleMutationLocks/date-2026-07-03",
      "scheduleMutationLocks/date-2026-07-05",
      "scheduleMutationLocks/date-2026-07-06",
      "scheduleMutationLocks/date-2026-07-09",
      "scheduleMutationLocks/coachWeek-2026-06-29-coach-1",
    ];
    expect(lockReads()).toEqual([expected]);
    expect(lockDeletes()).toEqual(expected);
  });

  it("삭제 — 지울 근무의 날짜(자정 넘김은 익일까지)", async () => {
    const response = await DELETE(new NextRequest("https://example.test/api/house-coach-shifts", {
      method: "DELETE",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ["gone", "old"] }),
    }));
    expect(response.status).toBe(200);
    const expected = [
      "scheduleMutationLocks/date-2026-07-09",
      "scheduleMutationLocks/date-2026-07-05",
      "scheduleMutationLocks/date-2026-07-06",
    ];
    expect(lockReads()).toEqual([expected]);
    expect(lockDeletes()).toEqual(expected);
  });
});

// 주거코치 근무도 근무 저장과 같은 date-* 락을 잡으므로, 같은 날짜를 여럿이 동시에 저장하면 SDK가 재시도를 다 쓰고
// `10 ABORTED`를 던진다. 예전에는 이 원문이 코드가 아니라 500 `Internal server error`로 나가 화면이 서버 오류로 보였다 —
// 근무 저장(/api/schedules)과 같은 409 `schedule-busy`로 돌려주고, 화면은 잠시 후 다시 시도하라고 안내한다(사용자 결정 2026-11-18).
describe("house-coach-shifts 락 경합 — SDK 재시도를 넘긴 ABORTED는 409 schedule-busy", () => {
  const aborted = () => Object.assign(
    new Error("10 ABORTED: Too much contention on these documents. Please try again."), { code: 10 },
  );

  beforeEach(() => {
    mocks.docs.clear();
    mocks.writes.length = 0;
    mocks.deletes.length = 0;
    mocks.docs.set("users/coach-1", { name: "김코치", role: "coach", roles: ["coach"], isActive: true });
    mocks.transactionError = aborted();
  });
  afterEach(() => {
    mocks.transactionError = null;
  });

  it("저장", async () => {
    const response = await POST(request([workItem]));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 409, body: { error: "schedule-busy" } });
    expect(mocks.writes).toEqual([]);
  });

  it("삭제", async () => {
    const response = await DELETE(new NextRequest("https://example.test/api/house-coach-shifts", {
      method: "DELETE",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ["shift-1"] }),
    }));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 409, body: { error: "schedule-busy" } });
    expect(mocks.deletes).toEqual([]);
  });

  it("경합이 아닌 SDK 오류는 지금처럼 코드 없는 500", async () => {
    mocks.transactionError = Object.assign(new Error("9 FAILED_PRECONDITION: index"), { code: 9 });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await POST(request([workItem]));
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 500, body: { error: "Internal server error" } });
    spy.mockRestore();
  });
});
