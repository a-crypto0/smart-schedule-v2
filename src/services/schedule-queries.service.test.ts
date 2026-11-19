// src/services/schedule-queries.service.test.ts
// 검증 조회의 **읽기 축**과 **rules 통과 조건**을 고정한다.
//
// 두 가지가 동시에 걸려 있는 자리다.
//  ① admin·coach는 스코프가 null이라 예전에는 3일치(월 단위 작업이면 한 달치) **센터 전체**를
//     읽었다. 겹침·일일 한도는 같은 대상자 또는 같은 근무자 안에서만 성립하므로 두 축만 읽으면
//     판정이 같다 — 그 축이 빠지거나 무필터로 되돌아가면 여기서 실패한다.
//  ② staff는 `workerId` 축을 걸면 안 된다. firestore.rules는 필터가 아니라 거부기라
//     담당 밖 대상자 문서가 하나라도 섞이면 **쿼리 전체가 permission-denied**가 된다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types";
import { VACANT_WORKER_ID } from "@/domain/schedule/vacantWorker";

interface Constraint { kind: string; field?: string; op?: string; value?: unknown }

const issued = vi.hoisted(() => ({ queries: [] as Constraint[][], clientMonths: vi.fn() }));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: null } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  query: vi.fn((_ref, ...constraints: Constraint[]) => ({ constraints })),
  where: vi.fn((field: string, op: string, value: unknown) => ({ kind: "where", field, op, value })),
  orderBy: vi.fn((field: string) => ({ kind: "orderBy", field })),
  onSnapshot: vi.fn(),
  getDocs: vi.fn(async (q: { constraints: Constraint[] }) => {
    issued.queries.push(q.constraints);
    return { docs: [] };
  }),
}));

vi.mock("./client-month-schedules.service", () => ({ fetchClientMonths: issued.clientMonths }));

import {
  fetchClientMonthSchedulesOnce,
  fetchSchedulesForMutationScope,
  fetchSchedulesForRangeValidation,
} from "./schedule-queries.service";

const ADMIN = { uid: "admin-1", role: "admin", roles: ["admin"] } as AppUser;
const STAFF = { uid: "staff-1", role: "staff", roles: ["staff"] } as AppUser;

/** 각 쿼리가 건 동등/포함 필드 이름 목록 (date 범위는 제외). */
function axesOf(): string[][] {
  return issued.queries.map((constraints) =>
    constraints
      .filter((c) => c.kind === "where" && c.field !== "date")
      .map((c) => c.field!),
  );
}

describe("fetchSchedulesForMutationScope", () => {
  beforeEach(() => { issued.queries = []; });

  it("관리자는 무필터 대신 대상자·근무자 두 축만 읽는다", async () => {
    await fetchSchedulesForMutationScope(
      { date: "2026-08-10", clientId: "c1", workerIds: ["w1"] }, ADMIN, null,
    );
    const axes = axesOf();
    expect(axes).toContainEqual(["clientId"]);
    expect(axes).toContainEqual(["workerId"]);
    // 축 없는 쿼리(= 센터 전체 날짜 범위)는 하나도 없어야 한다.
    expect(axes.some((fields) => fields.length === 0)).toBe(false);
  });

  it("자정 넘김 근무 때문에 대상일 앞뒤 1일을 함께 읽는다", async () => {
    await fetchSchedulesForMutationScope(
      { date: "2026-08-10", clientId: "c1", workerIds: ["w1"] }, ADMIN, null,
    );
    for (const constraints of issued.queries) {
      const dates = constraints.filter((c) => c.kind === "where" && c.field === "date").map((c) => c.value);
      expect(dates).toEqual(["2026-08-09", "2026-08-11"]);
    }
  });

  it("공백(미배정) 근무자는 근무자 축 조회에서 뺀다", async () => {
    await fetchSchedulesForMutationScope(
      { date: "2026-08-10", clientId: "c1", workerIds: [VACANT_WORKER_ID] }, ADMIN, null,
    );
    expect(axesOf()).not.toContainEqual(["workerId"]);
  });

  it("사회복지사는 근무자 축을 걸지 않는다 (rules가 쿼리 전체를 거부한다)", async () => {
    await fetchSchedulesForMutationScope(
      { date: "2026-08-10", clientId: "c1", workerIds: ["w1"] }, STAFF, ["c1", "c2"],
    );
    const axes = axesOf();
    expect(axes.every((fields) => fields.includes("clientId"))).toBe(true);
    expect(axes.some((fields) => fields.includes("workerId"))).toBe(false);
  });

  it("로그인하지 않았으면 아무것도 읽지 않는다", async () => {
    await fetchSchedulesForMutationScope(
      { date: "2026-08-10", clientId: "c1", workerIds: ["w1"] }, null, null,
    );
    expect(issued.queries).toHaveLength(0);
  });
});

describe("fetchSchedulesForRangeValidation", () => {
  beforeEach(() => { issued.queries = []; });

  it("축을 주면 그 축만 읽는다", async () => {
    await fetchSchedulesForRangeValidation("2026-08-01", "2026-08-31", ADMIN, null, {
      clientIds: ["c1", "c2"], workerIds: ["w1"],
    });
    const axes = axesOf();
    expect(axes).toContainEqual(["clientId"]);
    expect(axes).toContainEqual(["workerId"]);
    expect(axes.some((fields) => fields.length === 0)).toBe(false);
  });

  it("축을 모르면 종전처럼 날짜 범위 전체를 읽는다 (판정을 좁히지 않는다)", async () => {
    await fetchSchedulesForRangeValidation("2026-08-01", "2026-08-31", ADMIN, null);
    expect(axesOf()).toEqual([[]]);
  });

  it("대상자 축이 활성 대상자의 40% 이상이면 두 축 대신 범위 1회로 읽는다 (같은 근무 이중 과금 방지)", async () => {
    await fetchSchedulesForRangeValidation("2026-08-01", "2026-08-31", ADMIN, null, {
      clientIds: ["c1", "c2", "c3", "c4"], workerIds: ["w1", "w2"], totalClients: 10,
    });
    expect(axesOf()).toEqual([[]]);
  });

  it("40% 미만이면 축 조회 그대로다", async () => {
    await fetchSchedulesForRangeValidation("2026-08-01", "2026-08-31", ADMIN, null, {
      clientIds: ["c1", "c2", "c3"], workerIds: ["w1"], totalClients: 10,
    });
    expect(axesOf()).toContainEqual(["clientId"]);
    expect(axesOf()).toContainEqual(["workerId"]);
  });

  it("사회복지사는 축과 무관하게 rules 읽기 범위(대상자 스코프)를 유지한다", async () => {
    await fetchSchedulesForRangeValidation("2026-08-01", "2026-08-31", STAFF, ["c1"], {
      clientIds: ["c1"], workerIds: ["w1"],
    });
    const axes = axesOf();
    expect(axes.every((fields) => fields.includes("clientId"))).toBe(true);
    expect(axes.some((fields) => fields.includes("workerId"))).toBe(false);
  });
});

// 지난달 복사의 원본(B4-001) — 원본 쿼리(대상자 × 그 달, 30명 ≈1,000건) 대신 대상자-월 서버 캐시(대개 대상자당 4건).
describe("fetchClientMonthSchedulesOnce — 대상자-월 서버 캐시로 한 달", () => {
  beforeEach(() => {
    issued.queries = [];
    issued.clientMonths.mockReset();
  });
  const shift = (id: string, date: string, startTime = "09:00") => ({ id, date, startTime, clientId: "c1" });

  it("by-clients로 받고(브라우저 Firestore 조회 0) 앞뒤 1일을 빼 그 달 근무만 날짜순으로", async () => {
    issued.clientMonths.mockResolvedValue([
      { schedules: [shift("next", "2026-11-01"), shift("b", "2026-10-31", "10:00")], clientIds: ["c1"] },
      { schedules: [shift("a", "2026-10-31", "08:00"), shift("prev", "2026-09-30"), shift("c", "2026-10-01")], clientIds: ["c2"] },
    ]);

    const schedules = await fetchClientMonthSchedulesOnce(2026, 10, ["c1", "c2", "c1", ""]);

    expect(issued.clientMonths).toHaveBeenCalledWith(2026, 10, ["c1", "c2"]);
    expect(schedules.map((schedule) => schedule.id)).toEqual(["c", "a", "b"]);
    expect(issued.queries).toEqual([]);
  });

  it("고른 대상자가 없으면 요청하지 않는다", async () => {
    expect(await fetchClientMonthSchedulesOnce(2026, 10, [])).toEqual([]);
    expect(issued.clientMonths).not.toHaveBeenCalled();
  });
});
