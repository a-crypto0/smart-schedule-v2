// src/server/routes/house-coach-shifts.writes.test.ts
// 주거코치 근무 저장·삭제의 커밋 전 쓰기 수(E9 — 설계 D2-04)와 주 락(E39 ⑤).
// ① 서버가 세는 수(`houseCoachSaveWriteCount`)가 트랜잭션에 실제로 올린 쓰기(set·delete — 게이트 포함)와 같다 — 근무표 가져오기가 같은 식으로 묶음을 나눈다.
// ② 상한을 넘으면 아무것도 쓰지 않고 409 `schedule-batch-writes-exceeded`(예전에는 커밋에서 불투명한 500).
// ③ 같은 코치·같은 주의 근무끼리는 날짜가 달라도 같은 주 락을 읽는다 — 마커·삭제는 주 락이 없다.
// 게이트(`reportSources`) 쓰기까지 세려고 `@/server/cache/reportCache`는 흉내 내지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { houseCoachSaveWriteCount } from "@/domain/coach/houseCoachWriteCost";
import { shiftDate } from "@/domain/shared/dateHelpers";

type Ref = { id: string; path: string };

const mocks = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  sets: [] as string[],
  deletes: [] as string[],
  reads: [] as string[][],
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
    set: (ref: Ref) => { mocks.sets.push(ref.path); },
    delete: (ref: Ref) => { mocks.deletes.push(ref.path); },
  };
  const collection = (name: string) => ({
    doc: (id?: string) => {
      const docId = id ?? `auto-${++autoId}`;
      return { id: docId, path: `${name}/${docId}` };
    },
    where: () => query,
  });
  return {
    requireAdmin: async () => ({ uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"] }),
    getAdminDb: () => ({
      collection,
      runTransaction: async (fn: (tx: typeof transaction) => Promise<unknown>) => fn(transaction),
    }),
  };
});
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { DELETE, POST } from "./house-coach-shifts";

const COACH = { name: "김코치", role: "coach", roles: ["coach"], isActive: true };
const stamp = { coachName: "김코치", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z" };
const work = (coachId: string, date: string, extra: Record<string, unknown> = {}) => ({
  coachId, date, startTime: "09:00", endTime: "13:00", isOvernightEnd: false, note: "", ...extra,
});
const marker = (coachId: string, date: string) => ({ ...work(coachId, date), startTime: "00:00", endTime: "00:00", dayType: "weeklyRest" });

function send(method: "POST" | "DELETE", body: Record<string, unknown>): Promise<Response> {
  const request = new NextRequest("https://example.test/api/house-coach-shifts", {
    method,
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return method === "POST" ? POST(request) : DELETE(request);
}

const lockReads = () => mocks.reads.filter((paths) => paths.every((path) => path.startsWith("scheduleMutationLocks/")));
const writeCount = () => mocks.sets.length + mocks.deletes.length;

beforeEach(() => {
  mocks.docs.clear();
  mocks.sets.length = 0;
  mocks.deletes.length = 0;
  mocks.reads.length = 0;
  mocks.docs.set("users/coach-1", COACH);
  mocks.docs.set("users/coach-2", { ...COACH, name: "이코치" });
});

describe("주거코치 근무 — 서버가 세는 쓰기 수 = 실제 쓰기", () => {
  it("저장(새 근무·수정·함께 지우기, 자정 넘김·두 달·두 코치)", async () => {
    mocks.docs.set("houseCoachShifts/old", { ...work("coach-1", "2026-06-30", { endTime: "08:00", startTime: "22:00", isOvernightEnd: true }), ...stamp });
    mocks.docs.set("houseCoachShifts/gone", { ...work("coach-2", "2026-07-09"), ...stamp });
    const items = [
      work("coach-1", "2026-07-02", { startTime: "22:00", endTime: "06:00", isOvernightEnd: true }),
      { ...work("coach-1", "2026-07-03"), id: "old" },
      work("coach-2", "2026-07-06"),
      marker("coach-2", "2026-07-07"),
    ];
    const response = await send("POST", { items, deleteIds: ["gone"] });
    expect(response.status).toBe(200);
    const previous = [mocks.docs.get("houseCoachShifts/old")!] as Array<{ date: string; isOvernightEnd: boolean }>;
    const deleted = [mocks.docs.get("houseCoachShifts/gone")!] as Array<{ date: string; isOvernightEnd: boolean }>;
    // 근무·변경 이력 2×(4 + 1) + 날짜 락 7(07-01·02·03·06·07·09, 수정 전 06-30) + 주 락 2(06-29 코치1, 07-06 코치2 — 마커 빼고) + 월 2(06·07)
    expect(houseCoachSaveWriteCount({ saves: items, previous, deleted })).toBe(10 + 7 + 2 + 2);
    expect(writeCount()).toBe(houseCoachSaveWriteCount({ saves: items, previous, deleted }));
  });

  it("삭제", async () => {
    mocks.docs.set("houseCoachShifts/a", { ...work("coach-1", "2026-07-31", { startTime: "22:00", endTime: "06:00", isOvernightEnd: true }), ...stamp });
    mocks.docs.set("houseCoachShifts/b", { ...work("coach-1", "2026-07-30"), ...stamp });
    const response = await send("DELETE", { ids: ["a", "b"] });
    expect(response.status).toBe(200);
    const deleted = ["a", "b"].map((id) => mocks.docs.get(`houseCoachShifts/${id}`)!) as Array<{ date: string; isOvernightEnd: boolean }>;
    // 2×2 + 날짜 락 3(07-30·31, 08-01) + 월 1(07 — 게이트는 시작일의 달)
    expect(houseCoachSaveWriteCount({ saves: [], deleted })).toBe(4 + 3 + 1);
    expect(writeCount()).toBe(houseCoachSaveWriteCount({ saves: [], deleted }));
  });
});

describe("주거코치 근무 — 쓰기 상한을 넘으면 아무것도 쓰지 않고 409", () => {
  // 200건(항목 상한 안)이 서로 다른 날의 자정 넘김이면 근무·이력 400 + 날짜 락 400을 넘는다.
  const spread = Array.from({ length: 200 }, (_, index) =>
    work("coach-1", shiftDate("2026-01-01", index * 2), { startTime: "22:00", endTime: "02:00", isOvernightEnd: true }));

  it("저장", async () => {
    const response = await send("POST", { items: spread });
    expect({ status: response.status, body: await response.json() })
      .toEqual({ status: 409, body: { error: "schedule-batch-writes-exceeded" } });
    expect(mocks.sets).toEqual([]);
    expect(mocks.deletes).toEqual([]);
    expect(lockReads()).toEqual([]);
  });

  it("삭제", async () => {
    spread.forEach((shift, index) => mocks.docs.set(`houseCoachShifts/s${index}`, { ...shift, ...stamp }));
    const response = await send("DELETE", { ids: spread.map((_, index) => `s${index}`) });
    expect({ status: response.status, body: await response.json() })
      .toEqual({ status: 409, body: { error: "schedule-batch-writes-exceeded" } });
    expect(mocks.sets).toEqual([]);
    expect(mocks.deletes).toEqual([]);
  });
});

describe("주거코치 근무 — 주 락(같은 코치·같은 주는 날짜가 달라도 같은 락)", () => {
  const weekLocks = () => lockReads().flat().filter((path) => path.includes("/coachWeek-"));

  it("월요일과 일요일 근무는 같은 주 락 하나, 다른 코치·다음 주는 따로", async () => {
    const response = await send("POST", {
      items: [work("coach-1", "2026-07-06"), work("coach-1", "2026-07-12"), work("coach-1", "2026-07-13"), work("coach-2", "2026-07-08")],
    });
    expect(response.status).toBe(200);
    expect(weekLocks()).toEqual([
      "scheduleMutationLocks/coachWeek-2026-07-06-coach-1",
      "scheduleMutationLocks/coachWeek-2026-07-13-coach-1",
      "scheduleMutationLocks/coachWeek-2026-07-06-coach-2",
    ]);
    expect(mocks.deletes.filter((path) => path.includes("/coachWeek-"))).toEqual(weekLocks());
  });

  it("마커만 저장하거나 지우기만 하면 주 락을 잡지 않는다 — 주 합계가 늘지 않는다", async () => {
    mocks.docs.set("houseCoachShifts/gone", { ...work("coach-1", "2026-07-08"), ...stamp });
    expect((await send("POST", { items: [marker("coach-1", "2026-07-07")], deleteIds: ["gone"] })).status).toBe(200);
    expect(weekLocks()).toEqual([]);
    expect(lockReads().flat()).toEqual(["scheduleMutationLocks/date-2026-07-07", "scheduleMutationLocks/date-2026-07-08"]);
  });
});
