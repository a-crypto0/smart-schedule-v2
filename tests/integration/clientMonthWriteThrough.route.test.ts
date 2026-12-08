// tests/integration/clientMonthWriteThrough.route.test.ts
// 대상자-월 캐시 write-through(3-4 3-b ② · 계획 5.5) 통합 테스트.
// Firestore 에뮬레이터 + firebase-admin으로 실제 저장·삭제 트랜잭션(POST·DELETE /api/schedules)과 실제 캐시 빌더(by-clients가 쓰는
// `getOrComputeClientMonthSchedules`)를 돌린다. 인증·레이트리밋만 스텁한다.
//  - 히트: 맞는 캐시는 저장·수정(대상자·달 이동)·삭제·형제 가산 재배분마다 고쳐 쓰이고, 그 문서 = 원본을 다시 조회한 것(Firestore 순서까지),
//    찍힌 게이트 = 커밋 뒤 게이트, 다음 빌더 호출은 다시 계산하지 않는다(`computedAt` 그대로). 커밋 전 쓰기 수 = 실제 쓰기 수.
//  - 미스: 캐시가 없으면 만들지 않는다. 다른 쓰기(마이그레이션 등)가 게이트를 올린 낡은 캐시는 고치지 않는다 — 다음 요청이 다시 계산한다.
//  - 동시: 같은 대상자-월에 저장만 겹치면 트랜잭션이 줄을 서(캐시·게이트를 읽었다) 끝난 뒤 캐시가 맞다. 그사이 게이트만 올리는 쓰기·빌더
//    강제 계산이 끼면 캐시는 맞고 원본과 같거나 낡았을 뿐이다(찍는 값이 읽은 게이트 + 1이라 놓친 고침은 늘 "낡음"으로 드러난다).
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const shared = vi.hoisted(() => ({
  db: undefined as unknown,
  /** 커밋 전 쓰기 수 검사(`assertScheduleTransactionWrites`)에 넘어간 값 — 실제 쓰기 수와 대조한다. */
  writeCounts: [] as number[],
}));

vi.mock("@/server/firebase/admin", async () => {
  const { getApps, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  // 다른 통합 테스트 파일과 같은 시각에 돌아도 서로의 데이터를 지우지 않게 프로젝트를 나눈다.
  const app = getApps().find((candidate) => candidate.name === "write-through")
    ?? initializeApp({ projectId: "write-through-integration" }, "write-through");
  shared.db = getFirestore(app);
  return {
    getAdminDb: () => shared.db,
    requireScheduleEditor: async () => ({ uid: "admin-1", name: "관리자", role: "admin" }),
  };
});
// 같은 편집자가 1분에 30번 넘게 저장한다 — 버킷은 이 테스트의 관심이 아니다.
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));
vi.mock("@/server/schedules/scheduleRequestGuards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/schedules/scheduleRequestGuards")>();
  return {
    ...actual,
    assertScheduleTransactionWrites: (count: number) => {
      shared.writeCounts.push(count);
      actual.assertScheduleTransactionWrites(count);
    },
  };
});

import { DELETE, POST } from "@/app/api/schedules/route";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import { FieldValue, type Firestore } from "@/server/firebase/firestore";
import { Transaction } from "firebase-admin/firestore";
import type { Schedule } from "@/types";

function db(): Firestore {
  return shared.db as Firestore;
}

const NOW = "2026-06-01T00:00:00.000Z";
const COLLECTIONS = [
  "schedules", "clients", "users", "holidays", "holidayIndex", "auditLogs", "scheduleMutationLocks",
  "reportSources", "reportCaches", "scheduleVersions", "houseCoachShifts",
];

function req(body: unknown): NextRequest {
  return { headers: { get: () => "Bearer test" }, json: async () => body } as unknown as NextRequest;
}

async function post(items: unknown[]) {
  const response = await POST(req({ items }));
  return { status: response.status, body: (await response.json()) as { error?: string } };
}

async function del(ids: string[]) {
  const response = await DELETE(req({ ids }));
  return { status: response.status, body: (await response.json()) as { error?: string } };
}

/** 트랜잭션 쓰기(set·update·delete·create)를 센다 — 커밋 전 쓰기 수와 같아야 한다(A3-022). */
async function countTransactionWrites(run: () => Promise<unknown>): Promise<number> {
  let writes = 0;
  const spies = (["set", "update", "delete", "create"] as const).map((method) => {
    const original = Transaction.prototype[method] as (...args: unknown[]) => unknown;
    return vi.spyOn(Transaction.prototype, method).mockImplementation(function (this: Transaction, ...args: unknown[]) {
      writes += 1;
      return original.apply(this, args);
    } as never);
  });
  try {
    await run();
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
  return writes;
}

const pad2 = (value: number) => String(value).padStart(2, "0");
const cacheRef = (clientId: string, year: number, month: number) =>
  db().collection("reportCaches").doc(`clientMonth-${clientId}-${year}-${pad2(month)}`);

/** 원본을 빌더와 같은 조건으로 다시 조회 — 대상자의 그 달 ±1일, Firestore 순서. */
async function sourceSchedules(clientId: string, year: number, month: number): Promise<Schedule[]> {
  const first = `${year}-${pad2(month)}-01`;
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const shift = (date: string, days: number) => {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  };
  const snap = await db().collection("schedules")
    .where("clientId", "==", clientId).where("date", ">=", shift(first, -1)).where("date", "<=", shift(last, 1)).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Schedule);
}

/** 그 캐시의 게이트(전월·당월·익월) 지금 값. */
async function gateVersions(clientId: string, year: number, month: number): Promise<Record<string, number>> {
  const keys = [new Date(Date.UTC(year, month - 2, 1)), new Date(Date.UTC(year, month - 1, 1)), new Date(Date.UTC(year, month, 1))]
    .map((date) => `schedulesClient-${clientId}-${date.toISOString().slice(0, 7)}`);
  const snaps = await db().getAll(...keys.map((id) => db().collection("reportSources").doc(id)));
  return Object.fromEntries(snaps.map((snap) => [snap.id, (snap.data()?.version as number | undefined) ?? 0]));
}

/** 찍힌 게이트 값이 지금 게이트와 같은가(키 순서 무관) — 빌더가 그대로 돌려줄 캐시인가. */
function sameVersions(left: Record<string, number> | undefined, right: Record<string, number>): boolean {
  return !!left && Object.keys(left).length === Object.keys(right).length && Object.keys(right).every((key) => left[key] === right[key]);
}

async function cached(clientId: string, year: number, month: number) {
  return (await cacheRef(clientId, year, month).get()).data() as
    { schedules: Schedule[]; sourceVersions: Record<string, number>; computedAt: string } | undefined;
}

/** 캐시가 맞고(찍힌 값 = 지금 게이트) 원본과 같으며, 빌더가 다시 계산하지 않고 그대로 돌려준다(히트). */
async function expectFreshHit(clientId: string, year: number, month: number) {
  const stored = await cached(clientId, year, month);
  expect(stored, `${clientId} ${year}-${month} 캐시`).toBeDefined();
  expect(stored!.sourceVersions).toEqual(await gateVersions(clientId, year, month));
  expect(stored!.schedules).toEqual(await sourceSchedules(clientId, year, month));
  expect(await getOrComputeClientMonthSchedules(db(), clientId, year, month, false)).toEqual(stored!.schedules);
  expect((await cached(clientId, year, month))!.computedAt, "히트면 캐시를 다시 쓰지 않는다").toBe(stored!.computedAt);
}

async function seedClient(id: string, over: Record<string, unknown> = {}) {
  await db().collection("clients").doc(id).set({ name: `대상자-${id}`, assignedStaffIds: ["w1", "w2"], isActive: true, createdAt: NOW, ...over });
}

async function seedWorker(id: string) {
  await db().collection("users").doc(id).set({ name: `인력-${id}`, role: "worker", roles: ["worker"], isActive: true, createdAt: NOW });
}

const item = (over: Record<string, unknown>) => ({
  clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-06-10", startTime: "09:00", endTime: "11:00", note: "", ...over,
});

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
});

beforeEach(async () => {
  shared.writeCounts = [];
  for (const name of COLLECTIONS) await db().recursiveDelete(db().collection(name));
  await seedClient("c1");
  await seedClient("c2");
  await seedWorker("w1");
  await seedWorker("w2");
  await db().collection("holidayIndex").doc("2026").set({ year: "2026", dates: { "2026-06-06": "현충일" }, complete: true });
});

describe("맞는 캐시 — 고쳐 쓰고 다음 요청은 히트", () => {
  it("저장 → 수정(대상자·달 이동) → 삭제마다 캐시 = 원본(순서까지), 찍힌 게이트 = 커밋 뒤 게이트, 커밋 전 쓰기 수 = 실제 쓰기 수", async () => {
    // 같은 날 여러 근무 — 자동 id(대소문자 섞임)와 지은 id의 순서가 Firestore 순서와 같아야 한다.
    expect((await post([
      item({ date: "2026-06-10", startTime: "13:00", endTime: "14:00" }),
      item({ date: "2026-06-10", startTime: "15:00", endTime: "16:00", workerId: "w2" }),
      item({ date: "2026-05-31", startTime: "09:00", endTime: "10:00" }),
      item({ date: "2026-07-01", startTime: "09:00", endTime: "10:00" }),
    ])).status).toBe(200);
    await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false);
    await getOrComputeClientMonthSchedules(db(), "c2", 2026, 7, false);
    await expectFreshHit("c1", 2026, 6);

    shared.writeCounts = [];
    const createWrites = await countTransactionWrites(() => post([item({ date: "2026-06-10", startTime: "17:00", endTime: "18:00" })]));
    expect(shared.writeCounts).toEqual([createWrites]);
    await expectFreshHit("c1", 2026, 6);
    const created = (await sourceSchedules("c1", 2026, 6)).find((schedule) => schedule.startTime === "17:00")!;

    // 다른 대상자·다른 달로 — 옛 캐시(c1 6월)에서는 빠지고 새 캐시(c2 7월)에는 들어간다. 둘 다 고쳐 쓴다.
    shared.writeCounts = [];
    const moveWrites = await countTransactionWrites(() => post([{
      ...item({ clientId: "c2", date: "2026-07-01", startTime: "13:00", endTime: "14:00" }), id: created.id,
    }]));
    expect(shared.writeCounts).toEqual([moveWrites]);
    await expectFreshHit("c1", 2026, 6);
    await expectFreshHit("c2", 2026, 7);
    expect((await cached("c2", 2026, 7))!.schedules.map((schedule) => schedule.id)).toEqual([created.id]);

    shared.writeCounts = [];
    const deleteWrites = await countTransactionWrites(() => del([created.id]));
    expect(shared.writeCounts).toEqual([deleteWrites]);
    await expectFreshHit("c2", 2026, 7);
    expect((await cached("c2", 2026, 7))!.schedules).toEqual([]);
  });

  it("형제 가산 재배분 — 같은 대상자-월 형제의 바뀐 가산이 캐시에도 그대로(문서와 같은 값)", async () => {
    // 현충일 자부담이 가산을 먼저 가져간 뒤 같은 근무자의 활동지원이 들어오면 자부담 가산이 줄어든다(활동지원 우선, 일 4h 캡).
    expect((await post([item({ service: "자부담", date: "2026-06-06", startTime: "09:00", endTime: "13:00" })])).status).toBe(200);
    await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false);
    const before = (await sourceSchedules("c1", 2026, 6))[0];

    // 긴 활동지원(가산이 일 4h 캡을 채운다) → 자부담 가산이 0으로 줄어든다.
    expect((await post([item({ date: "2026-06-06", startTime: "14:00", endTime: "23:30" })])).status).toBe(200);

    const after = (await sourceSchedules("c1", 2026, 6)).find((schedule) => schedule.id === before.id)!;
    expect(after.bonusHours ?? 0).toBeLessThan(before.bonusHours ?? 0);
    await expectFreshHit("c1", 2026, 6);
  });
});

describe("미스 — 지금처럼 무효화만", () => {
  it("캐시가 없으면 만들지 않는다", async () => {
    expect((await post([item({})])).status).toBe(200);
    expect(await cached("c1", 2026, 6)).toBeUndefined();
  });

  it("다른 쓰기(마이그레이션 등)가 게이트를 올린 낡은 캐시는 고치지 않는다 — 다음 요청이 다시 계산해 원본과 같다", async () => {
    expect((await post([item({})])).status).toBe(200);
    await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false);
    const stale = await cached("c1", 2026, 6);
    // 근무를 고치고 게이트만 올리는 쓰기 — 캐시에는 이 변경이 없다.
    const [row] = await sourceSchedules("c1", 2026, 6);
    const batch = db().batch();
    batch.update(db().collection("schedules").doc(row.id), { note: "마이그레이션" });
    batch.set(db().collection("reportSources").doc("schedulesClient-c1-2026-06"), { version: FieldValue.increment(1) }, { merge: true });
    await batch.commit();

    expect((await post([item({ date: "2026-06-11" })])).status).toBe(200);

    expect((await cached("c1", 2026, 6))!.sourceVersions).toEqual(stale!.sourceVersions);
    const served = await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false);
    expect(served).toEqual(await sourceSchedules("c1", 2026, 6));
    expect(served.map((schedule) => schedule.note)).toContain("마이그레이션");
    await expectFreshHit("c1", 2026, 6);
  });
});

describe("동시 — 겹친 저장과 게이트 증가 뒤에도 캐시는 맞고 원본과 같거나 낡았을 뿐", () => {
  it("같은 대상자-월에 저장 5건만 겹치면 트랜잭션이 줄을 서 서로의 고침을 잃지 않는다 — 끝난 뒤 캐시가 맞고 원본과 같다(히트)", async () => {
    await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false);
    const days = ["2026-06-02", "2026-06-04", "2026-06-09", "2026-06-16", "2026-06-23"];
    const statuses = (await Promise.all(days.map((date, index) => post([item({ date, workerId: index % 2 === 0 ? "w1" : "w2" })]))))
      .map((result) => result.status);
    expect(statuses.every((status) => status === 200 || status === 409)).toBe(true);
    expect(statuses).toContain(200);
    expect(await sourceSchedules("c1", 2026, 6)).toHaveLength(statuses.filter((status) => status === 200).length);
    await expectFreshHit("c1", 2026, 6);
  });

  it("같은 대상자-월에 저장 6건 + 게이트만 올리는 쓰기 + 빌더 강제 계산이 겹친다", async () => {
    await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false);
    const days = ["2026-06-01", "2026-06-03", "2026-06-05", "2026-06-08", "2026-06-12", "2026-06-30"];
    const results = await Promise.all([
      ...days.map((date, index) => post([item({ date, workerId: index % 2 === 0 ? "w1" : "w2" })])),
      db().collection("reportSources").doc("schedulesClient-c1-2026-07").set({ version: FieldValue.increment(1) }, { merge: true }),
      getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, true),
    ]);
    const statuses = results.slice(0, days.length).map((result) => (result as { status: number }).status);
    // 경합을 SDK 재시도로 넘기지 못하면 409 schedule-busy(사용자가 다시 시도) — 그 밖의 결과는 없다.
    expect(statuses.every((status) => status === 200 || status === 409)).toBe(true);
    expect(statuses).toContain(200);

    const stored = await cached("c1", 2026, 6);
    const gates = await gateVersions("c1", 2026, 6);
    const source = await sourceSchedules("c1", 2026, 6);
    expect(source).toHaveLength(statuses.filter((status) => status === 200).length);
    // 맞는 캐시라면(빌더가 그대로 돌려줄 것) 원본과 같다.
    if (sameVersions(stored?.sourceVersions, gates)) expect(stored!.schedules).toEqual(source);
    expect(await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false)).toEqual(source);
  });

  it("저장 트랜잭션이 게이트를 읽은 직후 다른 쓰기가 그 게이트를 올려도 낡은 근무로 맞는 척하지 않는다", async () => {
    expect((await post([item({})])).status).toBe(200);
    await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false);
    const [row] = await sourceSchedules("c1", 2026, 6);
    // 트랜잭션이 게이트를 처음 읽고 나면 근무를 고치고 게이트를 올리는 쓰기를 띄운다(기다리지 않는다 — 트랜잭션과 겹치게).
    let interference: Promise<unknown> | undefined;
    const original = Transaction.prototype.getAll;
    const spy = vi.spyOn(Transaction.prototype, "getAll").mockImplementation(async function (this: Transaction, ...refs: unknown[]) {
      const snaps = await (original as (...args: unknown[]) => Promise<unknown>).apply(this, refs);
      const paths = refs.map((ref) => (ref as { path?: string }).path ?? "");
      if (!interference && paths.some((path) => path.startsWith("reportSources/schedulesClient-"))) {
        const batch = db().batch();
        batch.update(db().collection("schedules").doc(row.id), { note: "끼어든 쓰기" });
        batch.set(db().collection("reportSources").doc("schedulesClient-c1-2026-06"), { version: FieldValue.increment(1) }, { merge: true });
        interference = batch.commit();
      }
      return snaps as never;
    });
    try {
      expect((await post([item({ date: "2026-06-11" })])).status).toBe(200);
      await interference;
    } finally {
      spy.mockRestore();
    }

    const stored = await cached("c1", 2026, 6);
    const gates = await gateVersions("c1", 2026, 6);
    const source = await sourceSchedules("c1", 2026, 6);
    expect(source.map((schedule) => schedule.note)).toContain("끼어든 쓰기");
    if (sameVersions(stored?.sourceVersions, gates)) expect(stored!.schedules).toEqual(source);
    expect(await getOrComputeClientMonthSchedules(db(), "c1", 2026, 6, false)).toEqual(source);
  });
});
